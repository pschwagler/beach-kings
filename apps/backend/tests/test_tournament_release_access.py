"""Private release coverage: selection, deep links, writes and live revocation."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.api.main import app
from backend.api.routes import tournament_operations
from backend.api.routes.team_tournaments import get_tournament_viewer
from backend.database.db import get_db_session
from backend.services.tournaments import access, service


@pytest.fixture
def release(monkeypatch):
    flag = SimpleNamespace(
        key="tournaments",
        enabled=True,
        rollout_percent=0,
        user_ids=[101],
        platforms=["web", "ios", "android"],
    )
    db = AsyncMock()
    db.get.return_value = flag

    async def database():
        yield db

    async def authenticate(_db, credentials):
        if credentials.credentials not in ("owner-test", "other-test"):
            raise HTTPException(401, "Invalid authentication token")
        return {"id": 101 if credentials.credentials == "owner-test" else 202}

    async def current(_request, user):
        return user

    async def viewer():
        return None

    load = AsyncMock(return_value=SimpleNamespace(id=55, updated_at=datetime.now(timezone.utc)))
    monkeypatch.setattr(access, "get_authenticated_user", authenticate)
    monkeypatch.setattr(access, "get_current_user", current)
    monkeypatch.setattr(service, "load_tournament", load)
    monkeypatch.setattr(service, "serialize_tournament", lambda *_: {"id": 55})
    monkeypatch.setattr(tournament_operations, "get_redis_client", AsyncMock(return_value=None))
    app.dependency_overrides[get_db_session] = database
    app.dependency_overrides[get_tournament_viewer] = viewer
    try:
        with TestClient(app, raise_server_exceptions=True) as client:
            yield client, flag, db, load
    finally:
        app.dependency_overrides.clear()


@pytest.mark.parametrize(
    "token,status", [(None, 403), ("other-test", 403), ("owner-test", 200), ("invalid-test", 401)]
)
def test_only_selected_account_can_open_detail(release, token, status):
    client, _, _, load = release
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    response = client.get("/api/tournaments/55", headers=headers)
    assert response.status_code == status
    if status != 200:
        load.assert_not_awaited()


@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", ""),
        ("POST", "/preview"),
        ("POST", "/55/start"),
        ("PUT", "/55/seeds"),
        ("PATCH", "/55/notes"),
        ("PUT", "/55/fixtures/1/score"),
        ("POST", "/55/fixtures/1/live/points"),
    ],
)
def test_disabled_access_covers_all_operation_groups(release, method, path):
    client, _, _, _ = release
    response = client.request(method, "/api/tournaments" + path, json={})
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "FEATURE_DISABLED"


def test_disabled_and_unknown_flags_fail_closed_even_for_selected_account(release):
    client, flag, db, _ = release
    flag.enabled = False
    assert (
        client.get(
            "/api/tournaments/55", headers={"Authorization": "Bearer owner-test"}
        ).status_code
        == 403
    )
    db.get.return_value = None
    assert (
        client.get(
            "/api/tournaments/55", headers={"Authorization": "Bearer owner-test"}
        ).status_code
        == 403
    )


@pytest.mark.parametrize("token", [None, "other-test", "invalid-test"])
def test_live_stream_does_not_leak_a_snapshot_to_unselected_viewers(release, token):
    client, _, _, load = release
    with client.websocket_connect("/api/tournaments/55/live") as socket:
        socket.send_json({"type": "auth", "token": token})
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_json()
        assert exc.value.code == 1008
    load.assert_not_awaited()


def test_live_owner_access_is_rechecked_and_revoked_without_a_score_change(release):
    client, flag, _, _ = release
    with client.websocket_connect("/api/tournaments/55/live") as socket:
        socket.send_json({"type": "auth", "token": "owner-test"})
        assert socket.receive_json() == {"type": "tournament_live", "tournament": {"id": 55}}
        flag.enabled = False
        socket.send_text("ping")
        assert socket.receive_text() == "pong"
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_json()
        assert exc.value.code == 1008


def test_public_stream_can_be_enabled_explicitly_at_full_rollout(release):
    client, flag, _, _ = release
    flag.rollout_percent = 100
    with client.websocket_connect("/api/tournaments/55/live") as socket:
        socket.send_json({"type": "auth", "token": None})
        assert socket.receive_json()["tournament"]["id"] == 55


def test_native_stream_uses_its_platform_hint(release):
    client, flag, _, _ = release
    flag.platforms = ["ios"]
    with client.websocket_connect("/api/tournaments/55/live") as socket:
        socket.send_json({"type": "auth", "token": "owner-test", "platform": "ios"})
        assert socket.receive_json()["tournament"]["id"] == 55


@pytest.mark.asyncio
@pytest.mark.parametrize("profile", ["linked", "missing", "guest", "placeholder", "deleted_user"])
async def test_release_seed_targets_only_the_linked_pilot_account(
    db_session, monkeypatch, profile
):
    import importlib

    from sqlalchemy import text

    from backend.database.models import FeatureFlag, Player, User
    from backend.services.platform.feature_flag_service import evaluate

    user = User(id=37, phone_number="+15558001137", is_verified=True)
    if profile == "deleted_user":
        user.deleted_at = datetime.now(timezone.utc)
    db_session.add(user)
    await db_session.flush()
    if profile != "missing":
        db_session.add(
            Player(
                id=1,
                user_id=None if profile == "guest" else user.id,
                is_placeholder=profile == "placeholder",
                full_name="Test pilot",
            )
        )
        await db_session.flush()

    migration = importlib.import_module("backend.alembic.versions.091_add_tournament_hub_flag")

    def apply_seed(session):
        monkeypatch.setattr(migration.op, "execute", lambda sql: session.execute(text(sql)))
        migration.upgrade()

    await db_session.run_sync(apply_seed)
    flag = await db_session.get(FeatureFlag, "tournaments")
    assert flag.enabled is (profile == "linked")
    assert flag.user_ids == ([37] if profile == "linked" else [])
    assert flag.rollout_percent == 0
    assert not evaluate(flag, 1, "ios")
    assert not evaluate(flag, None, "web")
    assert evaluate(flag, user.id, "android") is (profile == "linked")

    # Preserve a deliberate admin change when a release migration is retried.
    flag.enabled = False
    flag.revision = 2
    await db_session.flush()
    await db_session.run_sync(apply_seed)
    await db_session.refresh(flag)
    assert not flag.enabled and flag.revision == 2
