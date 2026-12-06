"""Private release coverage: selection, deep links, writes and live revocation."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from starlette.websockets import WebSocketDisconnect

from backend.api.main import app
from backend.api.routes import tournament_operations
from backend.api.routes.team_tournaments import get_tournament_viewer
from backend.database.db import get_db_session
from backend.database.models import (
    FeatureFlag,
    Match,
    Player,
    Session,
    SessionStatus,
    TeamTournament,
    User,
)
from backend.services import auth_service
from backend.services.stats.stats_calc_data import calculate_global_stats_async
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
        if db.expired or credentials.credentials not in ("owner-test", "other-test"):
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
    db.expired = False
    app.dependency_overrides[get_db_session] = database
    app.dependency_overrides[get_tournament_viewer] = viewer
    # Route-level tests supply their own database. App lifespan would start
    # unrelated production workers on a separate event loop and connection pool.
    client = TestClient(app, raise_server_exceptions=True)
    try:
        yield client, flag, db, load
    finally:
        client.close()
        app.dependency_overrides.pop(get_db_session, None)
        app.dependency_overrides.pop(get_tournament_viewer, None)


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


@pytest.mark.parametrize(
    "token,code", [(None, 1008), ("other-test", 1008), ("invalid-test", 4401)]
)
def test_live_stream_does_not_leak_a_snapshot_to_unselected_viewers(release, token, code):
    client, _, _, load = release
    with client.websocket_connect("/api/ws/tournaments/55") as socket:
        socket.send_json({"type": "auth", "token": token})
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_json()
        assert exc.value.code == code
    load.assert_not_awaited()


@pytest.mark.parametrize("expire_token,code", [(False, 1008), (True, 4401)])
def test_live_owner_access_is_rechecked_and_revoked_without_a_score_change(
    release, expire_token, code
):
    client, flag, db, load = release
    with client.websocket_connect("/api/ws/tournaments/55") as socket:
        socket.send_json({"type": "auth", "token": "owner-test"})
        assert socket.receive_json() == {"type": "tournament_live", "tournament": {"id": 55}}
        if expire_token:
            db.expired = True
        else:
            flag.enabled = False
        socket.send_text("ping")
        assert socket.receive_text() == "pong"
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_json()
        assert exc.value.code == code
    load.assert_awaited_once()


def test_public_stream_can_be_enabled_explicitly_at_full_rollout(release):
    client, flag, _, _ = release
    flag.rollout_percent = 100
    with client.websocket_connect("/api/ws/tournaments/55") as socket:
        socket.send_json({"type": "auth", "token": None})
        assert socket.receive_json()["tournament"]["id"] == 55


def test_native_stream_uses_its_platform_hint(release):
    client, flag, _, _ = release
    flag.platforms = ["ios"]
    with client.websocket_connect("/api/ws/tournaments/55") as socket:
        socket.send_json({"type": "auth", "token": "owner-test", "platform": "ios"})
        assert socket.receive_json()["tournament"]["id"] == 55


@pytest.mark.asyncio
async def test_ordinary_history_and_session_reads_enforce_pilot_access(db_session, monkeypatch):
    users = [User(phone_number=f"+1555800220{index}", is_verified=True) for index in range(4)]
    db_session.add_all(users)
    await db_session.flush()
    players = [
        Player(full_name=f"Player {index}", user_id=user.id) for index, user in enumerate(users)
    ]
    db_session.add_all(players)
    await db_session.flush()
    organizer, pilot_player, opponent, other_opponent = players
    ordinary = Session(
        date="11/28/2026",
        name="Pickup",
        code="PICKUP",
        status=SessionStatus.SUBMITTED,
        created_by=organizer.id,
    )
    backing = Session(
        date=ordinary.date,
        name="Pilot event",
        code="PILOT",
        status=SessionStatus.SUBMITTED,
        created_by=organizer.id,
    )
    db_session.add_all([ordinary, backing])
    await db_session.flush()
    event = TeamTournament(
        name=backing.name,
        state="COMPLETE",
        director_player_id=organizer.id,
        session_id=backing.id,
        starts_at=datetime.now(timezone.utc),
        expected_ends_at=datetime.now(timezone.utc),
        location_name="Test Beach",
        court_names=["1"],
    )
    matches = [
        Match(
            session_id=game_session.id,
            team1_player1_id=organizer.id,
            team1_player2_id=pilot_player.id,
            team2_player1_id=opponent.id,
            team2_player2_id=other_opponent.id,
            team1_score=21,
            team2_score=18,
            winner=1,
        )
        for game_session in (ordinary, backing)
    ]
    flag = FeatureFlag(
        key="tournaments",
        description="Test private pilot",
        enabled=True,
        rollout_percent=0,
        user_ids=[users[0].id],
        platforms=["web"],
        revision=1,
    )
    db_session.add_all([event, *matches, flag])
    await db_session.commit()
    await calculate_global_stats_async(db_session)

    async def database():
        yield db_session

    monkeypatch.setitem(app.dependency_overrides, get_db_session, database)
    ordinary_id, private_id = [match.id for match in matches]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for user, player, partner, opponent_id, allowed in (
            (users[0], organizer, pilot_player, opponent.id, True),
            (users[1], pilot_player, organizer, opponent.id, False),
        ):
            token = auth_service.create_access_token({"user_id": user.id})
            headers = {"Authorization": f"Bearer {token}"}
            expected = {ordinary_id, private_id} if allowed else {ordinary_id}
            snapshot = await client.get(f"/api/tournaments/{event.id}", headers=headers)
            assert snapshot.status_code == (200 if allowed else 403), snapshot.text
            if allowed:
                assert snapshot.headers["Cache-Control"] == "private, no-store"
            history = await client.get(f"/api/players/{player.id}/matches", headers=headers)
            assert history.status_code == 200, history.text
            assert {row["session_id"] for row in history.json()} == (
                {ordinary.id, backing.id} if allowed else {ordinary.id}
            )
            for path in (
                "/api/users/me/games",
                f"/api/users/me/stats/partners/{partner.id}/games?opponent_id={opponent_id}",
            ):
                response = await client.get(path, headers=headers)
                assert response.status_code == 200, (path, response.text)
                payload = response.json()
                assert {row["id"] for row in payload["games"]} == expected
                if path == "/api/users/me/games":
                    assert payload["total"] == len(expected)
            for filters in ({}, {"days": 3650}):
                stats = await client.get("/api/users/me/stats", params=filters, headers=headers)
                matchups = await client.get(
                    f"/api/users/me/stats/partners/{partner.id}", params=filters, headers=headers
                )
                assert stats.status_code == 200, stats.text
                assert matchups.status_code == 200, matchups.text
                assert stats.json()["overall"]["games_played"] == len(matches)
                partner_row = next(
                    row for row in stats.json()["partners"] if row["player_id"] == partner.id
                )
                record = matchups.json()["record"]
                assert record["games_played"] == len(expected)
                for field in ("games_played", "wins", "losses", "ties", "win_rate"):
                    assert partner_row[field] == record[field]
                for relationship, peer_id, total in (
                    ("partner", partner.id, len(expected)),
                    ("opponent", opponent_id, len(matches)),
                ):
                    shared = await client.get(
                        f"/api/users/me/stats/relationships/{relationship}/{peer_id}",
                        params=filters,
                        headers=headers,
                    )
                    assert shared.status_code == 200, shared.text
                    assert shared.headers["Cache-Control"] == "private, no-store"
                    payload = shared.json()
                    row = next(
                        row
                        for row in stats.json()[f"{relationship}s"]
                        if row["player_id"] == peer_id
                    )
                    assert payload["record"]["games_played"] == total
                    assert payload["record"] == {field: row[field] for field in payload["record"]}
                    assert "avg_point_diff" not in payload["record"]
                    assert {game["id"] for game in payload["games"]} == expected
                    assert payload["has_hidden_games"] is (
                        relationship == "opponent" and not allowed
                    )
            for path in (
                f"/api/sessions/{backing.id}",
                f"/api/sessions/{backing.id}/matches",
                f"/api/sessions/{backing.id}/participants",
                "/api/sessions/by-code/PILOT",
                "/api/sessions/by-code/PILOT/preview",
                f"/api/players/search?session_id={backing.id}",
            ):
                response = await client.get(path, headers=headers)
                assert response.status_code == (200 if allowed else 404), (path, response.text)
            if allowed:
                detail = await client.get(f"/api/sessions/{backing.id}", headers=headers)
                assert detail.json()["tournament_id"] == event.id
                assert detail.json()["can_edit_metadata"] is False
        assert (await client.get("/api/sessions/by-code/PILOT/preview")).status_code == 404
        assert (await client.get("/api/sessions/by-code/PICKUP/preview")).status_code == 200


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
