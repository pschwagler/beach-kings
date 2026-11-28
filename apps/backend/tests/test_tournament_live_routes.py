"""HTTP contracts and the anonymous live stream share authoritative fixture state."""

import json
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.auth_dependencies import require_verified_player
from backend.api.main import app
from backend.api.routes import tournament_operations
from backend.api.routes.team_tournaments import get_tournament_viewer
from backend.database.db import get_db_session
from backend.models.schemas.team_tournaments import TournamentLiveWrite
from backend.services.tournaments import live, service
from backend.services.tournaments.access import require_http_access
from backend.tests.test_team_tournament_service import _payload, _players


@pytest.fixture(autouse=True)
def enabled_release_for_existing_score_contracts(monkeypatch):
    app.dependency_overrides[require_http_access] = lambda: None
    monkeypatch.setattr(tournament_operations, "stream_allowed", AsyncMock(return_value=True))
    yield
    app.dependency_overrides.pop(require_http_access, None)


@pytest.mark.asyncio
async def test_live_http_contract_and_anonymous_read_permissions(db_session, monkeypatch):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    actor = {"id": 1, "player_id": players[0]}

    async def verified():
        if actor is None:
            raise HTTPException(status_code=401, detail="Sign in required")
        return actor

    async def optional():
        return actor

    async def database():
        yield db_session

    async def publish(_):
        pass

    monkeypatch.setattr(tournament_operations, "publish_live", publish)
    app.dependency_overrides[require_verified_player] = verified
    app.dependency_overrides[get_tournament_viewer] = optional
    app.dependency_overrides[get_db_session] = database
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            prefix = f"/api/tournaments/{event.id}"
            preview = await client.post(
                "/api/tournaments/preview",
                json={
                    "team_count": 4,
                    "court_count": 3,
                    "starts_at": event.starts_at.isoformat(),
                    "team_refereeing_enabled": True,
                },
            )
            assert preview.status_code == 200, preview.text
            assert preview.json()["pool_wave_count"] == 6
            notes = await client.patch(f"{prefix}/notes", json={"arrival_notes": "Arrive early"})
            assert notes.status_code == 200
            seeds = await client.put(
                f"{prefix}/seeds", json={"team_ids": [team.id for team in reversed(event.teams)]}
            )
            assert seeds.status_code == 200
            assert (await client.post(f"{prefix}/start")).status_code == 200
            fixture = seeds.json()["fixtures"][0]
            path = f"{prefix}/fixtures/{fixture['id']}/live"
            claim = await client.post(f"{path}/claim", json={"device_id": "route-test-device"})
            assert claim.status_code == 200, claim.text
            control = claim.json()
            body = {
                "controller_token": control["controller_token"],
                "generation": control["generation"],
                "revision": control["revision"],
                "command_id": str(uuid4()),
                "team1_score": 8,
                "team2_score": 6,
            }
            points = await client.post(f"{path}/points", json=body)
            assert points.status_code == 200, points.text
            live_fixture = next(
                row for row in points.json()["fixtures"] if row["id"] == fixture["id"]
            )
            assert live_fixture["live_score"]["team1_score"] == 8
            assert live_fixture["scoring_rules"]["kind"] == "single_set"
            assert live_fixture["scheduled_end_at"]
            assert points.json()["updated_at"] >= control["tournament"]["updated_at"]
            outsider = next(
                team
                for team in points.json()["teams"]
                if team["id"]
                not in (fixture["team1_id"], fixture["team2_id"], fixture["referee_team_id"])
            )["players"][0]
            actor = {"id": 2, "player_id": outsider["id"]}
            denied = await client.post(f"{path}/takeover", json={"device_id": "outside-device"})
            assert denied.status_code == 403, denied.text
            actor = {"id": 1, "player_id": players[0]}
            for stale_version in (
                {"generation": control["generation"], "revision": control["revision"]},
                {"generation": 0, "revision": live_fixture["live_score"]["revision"]},
            ):
                stale = await client.post(
                    f"{path}/takeover",
                    json={"device_id": "review-device", "expected_score_version": stale_version},
                )
                assert stale.status_code == 409, stale.text
            reviewed = await client.post(
                f"{path}/takeover",
                json={
                    "device_id": "review-device",
                    "expected_score_version": {
                        "generation": control["generation"],
                        "revision": live_fixture["live_score"]["revision"],
                    },
                },
            )
            assert reviewed.status_code == 200, reviewed.text
            assert reviewed.json()["generation"] == control["generation"] + 1
            taken_over = next(
                row
                for row in reviewed.json()["tournament"]["fixtures"]
                if row["id"] == fixture["id"]
            )["live_score"]
            assert (taken_over["team1_score"], taken_over["team2_score"]) == (8, 6)
            actor = None
            public = await client.get(prefix)
            assert public.status_code == 200
            assert control["controller_token"] not in public.text
            assert reviewed.json()["controller_token"] not in public.text
            assert "controller_hash" not in public.text
            assert (
                await client.post(f"{path}/takeover", json={"device_id": "anonymous-device"})
            ).status_code == 401
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_anonymous_websocket_receives_points_without_redis_or_private_control(
    db_session, monkeypatch
):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event = await service.start_tournament(db_session, event.id, players[0])
    fixture = event.fixtures[0]
    control = await live.claim(db_session, event.id, fixture.id, players[0], "websocket-device")

    async def database():
        async with AsyncSession(bind=db_session.bind, expire_on_commit=False) as isolated:
            yield isolated

    async def no_redis():
        return None

    monkeypatch.setattr(tournament_operations, "get_redis_client", no_redis)
    app.dependency_overrides[get_db_session] = database
    try:
        with TestClient(app).websocket_connect(f"/api/ws/tournaments/{event.id}") as socket:
            socket.send_json({"type": "auth", "token": None})
            initial = socket.receive_json()
            assert initial["type"] == "tournament_live"
            assert control["controller_token"] not in json.dumps(initial)
            payload = TournamentLiveWrite(
                controller_token=control["controller_token"],
                generation=control["generation"],
                revision=control["revision"],
                command_id=str(uuid4()),
                team1_score=13,
                team2_score=12,
            )
            await live.write(db_session, event.id, fixture.id, players[0], payload, "points")
            changed = socket.receive_json()
            score = next(
                row for row in changed["tournament"]["fixtures"] if row["id"] == fixture.id
            )["live_score"]
            assert (score["team1_score"], score["team2_score"]) == (13, 12)
            assert "controller_hash" not in json.dumps(changed)
            socket.send_text("ping")
            assert socket.receive_text() == "pong"
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_spectator_follows_second_game_without_changing_first_game(db_session, monkeypatch):
    from backend.tests.test_tournament_planning_live import _start_grouped_pool

    director, event = await _start_grouped_pool(db_session)
    fixture_id = event.fixtures[0].id
    await service.score_fixture(db_session, event.id, fixture_id, director, 15, 11, game_number=1)
    prefix = f"/api/tournaments/{event.id}"

    async def database():
        async with AsyncSession(bind=db_session.bind, expire_on_commit=False) as session:
            yield session

    monkeypatch.setattr(tournament_operations, "get_redis_client", AsyncMock(return_value=None))
    app.dependency_overrides[get_db_session] = database
    app.dependency_overrides[require_verified_player] = lambda: {"player_id": director}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as scorer:
            path = f"{prefix}/fixtures/{fixture_id}/live"
            with TestClient(app).websocket_connect(f"/api/ws/tournaments/{event.id}") as spectator:
                spectator.send_json({"type": "auth", "token": None})

                def read_fixture():
                    snapshot = spectator.receive_json()
                    assert snapshot["type"] == "tournament_live"
                    return next(
                        f for f in snapshot["tournament"]["fixtures"] if f["id"] == fixture_id
                    )

                baseline, pending = read_fixture()["games"]
                assert (
                    baseline["status"],
                    baseline["team1_score"],
                    baseline["team2_score"],
                ) == (
                    "PLAYED",
                    15,
                    11,
                )
                assert pending["status"] == "SCHEDULED" and pending["live_score"] is None

                claim = await scorer.post(
                    f"{path}/claim", json={"device_id": "second-game", "game_number": 2}
                )
                assert claim.status_code == 200
                control = claim.json()
                claimed = read_fixture()
                assert claimed["games"][0] == baseline
                assert claimed["games"][1]["live_score"]["active"]
                revision = control["revision"]
                for operation, points in (
                    ("points", (1, 0)),
                    ("points", (1, 1)),
                    ("finish", (17, 21)),
                ):
                    response = await scorer.post(
                        f"{path}/{operation}",
                        json={
                            "controller_token": control["controller_token"],
                            "generation": control["generation"],
                            "revision": revision,
                            "command_id": str(uuid4()),
                            "game_number": 2,
                            "team1_score": points[0],
                            "team2_score": points[1],
                        },
                    )
                    assert response.status_code == 200
                    observed = read_fixture()
                    first, second = observed["games"]
                    assert first == baseline
                    if operation == "finish":
                        assert observed["status"] == second["status"] == "PLAYED"
                        assert (second["team1_score"], second["team2_score"]) == points
                        assert second["result_match_id"] != baseline["result_match_id"]
                    else:
                        assert second["status"] == "SCHEDULED"
                        live_score = second["live_score"]
                        assert (
                            live_score["team1_score"],
                            live_score["team2_score"],
                        ) == points
                        revision = live_score["revision"]
    finally:
        app.dependency_overrides.pop(get_db_session, None)
        app.dependency_overrides.pop(require_verified_player, None)
