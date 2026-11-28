"""HTTP journey from organizer, player and read-only spectator viewpoints."""

from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.api.auth_dependencies import (
    get_current_user,
    require_verified_player,
)
from backend.api.main import app
from backend.database.db import get_db_session
from backend.database.models import FeatureFlag, Player, User, TeamTournament
from backend.api.routes.team_tournaments import get_tournament_viewer
from backend.models.schemas.team_tournaments import TeamTournamentCreate
from backend.services import auth_service
from backend.services.tournaments import service
from backend.services.tournaments.access import require_http_access


@pytest.fixture(autouse=True)
def enabled_release_for_existing_persona_journeys():
    # Release-denial cases are exercised separately in test_tournament_release_access.
    app.dependency_overrides[require_http_access] = lambda: None
    yield
    app.dependency_overrides.pop(require_http_access, None)


async def _player(db_session, number: int) -> tuple[int, int]:
    user = User(phone_number=f"+1555800{number:04d}", password_hash="test", is_verified=True)
    db_session.add(user)
    await db_session.flush()
    player = Player(full_name=f"Route Player {number}", user_id=user.id)
    db_session.add(player)
    await db_session.flush()
    return user.id, player.id


@pytest.mark.asyncio
async def test_create_play_advance_and_complete_through_http_for_each_persona(db_session):
    identities = [await _player(db_session, index) for index in range(10)]
    db_session.add(
        FeatureFlag(
            key="tournaments",
            description="Test release",
            enabled=True,
            rollout_percent=100,
            user_ids=[],
            platforms=["web"],
            revision=1,
        )
    )
    await db_session.commit()
    actor: dict | None = {"id": identities[0][0], "player_id": identities[0][1]}

    async def _verified_player():
        if actor is None:
            raise HTTPException(status_code=401, detail="Sign in required")
        return {**actor, "is_verified": True}

    async def _optional_user():
        return actor

    async def _database():
        yield db_session

    app.dependency_overrides[require_verified_player] = _verified_player
    app.dependency_overrides[get_current_user] = _verified_player
    app.dependency_overrides[get_tournament_viewer] = _optional_user
    app.dependency_overrides[get_db_session] = _database
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.post(
                "/api/tournaments",
                json={
                    "name": "Ready roster event",
                    "starts_at": datetime.fromisoformat("2026-10-24T09:00:00-04:00").isoformat(),
                    "location_name": "Test Beach",
                    "court_names": ["Near net", "Far net"],
                    "teams": [
                        {
                            "player1": {"id": identities[index][1]},
                            "player2": {"id": identities[index + 1][1]},
                        }
                        for index in (1, 3, 5, 7)
                    ],
                    "pool_score_cap": 23,
                },
            )
            assert response.status_code == 200, response.text
            event = response.json()
            event_id = event["id"]
            assert event["state"] == "READY"
            assert len(event["fixtures"]) == 6
            assert event["viewer_is_director"] is True
            backing_id = await db_session.scalar(
                select(TeamTournament.session_id).where(TeamTournament.id == event_id)
            )
            assert (await client.get("/api/sessions/open")).json() == []
            history_target = await client.get(f"/api/sessions/{backing_id}")
            assert history_target.status_code == 200, history_target.text
            assert history_target.json()["tournament_id"] == event_id
            for method, path, body in (
                ("POST", f"/api/sessions/{backing_id}/invite", {"player_id": identities[9][1]}),
                (
                    "POST",
                    f"/api/sessions/{backing_id}/invite_batch",
                    {"player_ids": [identities[9][1]]},
                ),
                ("PATCH", f"/api/sessions/{backing_id}", {"submit": True}),
                ("PATCH", f"/api/sessions/{backing_id}", {"name": "Incorrect session edit"}),
                ("DELETE", f"/api/sessions/{backing_id}", None),
                ("DELETE", f"/api/sessions/{backing_id}/participants/{identities[1][1]}", None),
            ):
                protected = await client.request(method, path, json=body)
                assert protected.status_code == 409, (path, protected.text)
            direct_game = {
                "session_id": backing_id,
                "team1_player1_id": identities[1][1],
                "team1_player2_id": identities[2][1],
                "team2_player1_id": identities[3][1],
                "team2_player2_id": identities[4][1],
                "team1_score": 21,
                "team2_score": 19,
            }
            assert (await client.post("/api/matches", json=direct_game)).status_code == 409

            actor = {"id": identities[1][0], "player_id": identities[1][1]}
            player_detail = await client.get(f"/api/tournaments/{event_id}")
            assert player_detail.status_code == 200
            assert player_detail.json()["viewer_team_id"] is not None
            assert player_detail.json()["viewer_is_director"] is False
            assert (await client.get("/api/tournaments/mine")).json()[0]["id"] == event_id
            assert (await client.post(f"/api/tournaments/{event_id}/start")).status_code == 403

            actor = None
            spectator = await client.get(f"/api/tournaments/{event_id}")
            assert spectator.status_code == 200
            assert spectator.json()["viewer_team_id"] is None
            assert spectator.json()["viewer_is_director"] is False
            assert (await client.post(f"/api/tournaments/{event_id}/start")).status_code == 401

            actor = {"id": identities[0][0], "player_id": identities[0][1]}
            started = await client.post(f"/api/tournaments/{event_id}/start")
            assert started.status_code == 200
            event = started.json()
            assert event["state"] == "POOL_PLAY"
            assert (await client.post(f"/api/tournaments/{event_id}/advance")).status_code == 409

            first_fixture = event["fixtures"][0]
            team = next(team for team in event["teams"] if team["id"] == first_fixture["team1_id"])
            actor = {
                "id": identities[team["seed"] * 2 - 1][0],
                "player_id": team["players"][0]["id"],
            }
            scored = await client.put(
                f"/api/tournaments/{event_id}/fixtures/{first_fixture['id']}/score",
                json={"team1_score": 21, "team2_score": 19},
            )
            assert scored.status_code == 200, scored.text
            assert scored.json()["fixtures"][0]["status"] == "PLAYED"
            recorded_id = scored.json()["fixtures"][0]["result_match_id"]
            assert (await client.delete(f"/api/matches/{recorded_id}")).status_code == 409

            actor = {"id": identities[0][0], "player_id": identities[0][1]}
            for fixture in event["fixtures"][1:]:
                response = await client.put(
                    f"/api/tournaments/{event_id}/fixtures/{fixture['id']}/score",
                    json={"team1_score": 21, "team2_score": 19},
                )
                assert response.status_code == 200, response.text
            assert response.json()["state"] == "POOL_REVIEW"
            for pool in response.json()["unresolved_pool_ties"]:
                draw = await client.post(f"/api/tournaments/{event_id}/pools/{pool}/draw")
                assert draw.status_code == 200, draw.text
            reviewed = (await client.get(f"/api/tournaments/{event_id}")).json()
            finalists = [team["team_id"] for team in reviewed["standings"]["1"][:2]]
            stale = await client.post(
                f"/api/tournaments/{event_id}/advance",
                json={"expected_matchups": [finalists[::-1]]},
            )
            assert stale.status_code == 409
            playoffs = await client.post(
                f"/api/tournaments/{event_id}/advance", json={"expected_matchups": [finalists]}
            )
            assert playoffs.status_code == 200, playoffs.text
            final = next(
                fixture for fixture in playoffs.json()["fixtures"] if fixture["phase"] == "FINAL"
            )
            assert (await client.post(f"/api/tournaments/{event_id}/complete")).status_code == 409
            scored_final = await client.put(
                f"/api/tournaments/{event_id}/fixtures/{final['id']}/score",
                json={"team1_score": 21, "team2_score": 17},
            )
            assert scored_final.status_code == 200, scored_final.text
            completed = await client.post(f"/api/tournaments/{event_id}/complete")
            assert completed.status_code == 200, completed.text
            assert completed.json()["state"] == "COMPLETE"
            assert sorted(team["placement"] for team in completed.json()["teams"]) == [1, 2, 3, 3]
    finally:
        app.dependency_overrides.pop(require_verified_player, None)
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_tournament_viewer, None)
        app.dependency_overrides.pop(get_db_session, None)


@pytest.mark.asyncio
async def test_supplied_expired_credentials_never_silently_become_a_spectator(db_session):
    identities = [await _player(db_session, index) for index in range(9)]
    await db_session.commit()
    event = await service.create_tournament(
        db_session,
        identities[0][1],
        TeamTournamentCreate.model_validate(
            {
                "name": "Long tournament day",
                "starts_at": "2026-10-24T09:00:00-04:00",
                "location_name": "Test Beach",
                "court_names": ["Net 1"],
                "teams": [
                    {
                        "player1": {"id": identities[index][1]},
                        "player2": {"id": identities[index + 1][1]},
                    }
                    for index in (1, 3, 5, 7)
                ],
            }
        ),
    )

    async def _database():
        yield db_session

    app.dependency_overrides[get_db_session] = _database
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            path = f"/api/tournaments/{event.id}"
            anonymous = await client.get(path)
            assert anonymous.status_code == 200
            assert anonymous.json()["viewer_is_director"] is False
            payload = {"user_id": identities[0][0]}
            expired = auth_service.create_access_token(payload, timedelta(seconds=-60))
            invalid = await client.get(path, headers={"Authorization": f"Bearer {expired}"})
            assert invalid.status_code == 401
            assert invalid.headers["www-authenticate"] == "Bearer"
            assert (
                await client.get(path, headers={"Authorization": "Basic invalid"})
            ).status_code == 401
            valid = auth_service.create_access_token(payload)
            authenticated = await client.get(path, headers={"Authorization": f"Bearer {valid}"})
            assert authenticated.status_code == 200
            assert authenticated.json()["viewer_is_director"] is True
    finally:
        app.dependency_overrides.pop(get_db_session, None)


@pytest.mark.asyncio
async def test_resolve_tie_http_rejects_stale_draw_and_publishes_manual_choice(
    db_session, monkeypatch
):
    from backend.tests.test_tournament_planning_live import _start_grouped_pool

    director, event = await _start_grouped_pool(db_session)
    for fixture in event.fixtures:
        await service.score_fixture(db_session, event.id, fixture.id, director, 15, 12)
        event = await service.score_fixture(
            db_session, event.id, fixture.id, director, 18, 21, game_number=2
        )
    (tie,) = service.serialize_tournament(event)["playoff_ties"]["1"]
    monkeypatch.setitem(app.dependency_overrides, get_db_session, lambda: db_session)
    monkeypatch.setitem(
        app.dependency_overrides, require_verified_player, lambda: {"player_id": director}
    )
    path = f"/api/tournaments/{event.id}/pools/1/resolve-tie"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        stale = await client.post(
            path, json={**tie, "team_ids": tie["team_ids"][::-1], "method": "random"}
        )
        assert stale.status_code == 409
        selected = tie["team_ids"][-2:]
        result = await client.post(
            path, json={**tie, "method": "manual", "selected_team_ids": selected}
        )
        assert result.status_code == 200, result.text
        assert result.json()["tie_resolutions"]["1"][0]["selected_team_ids"] == selected
        assert result.json()["unresolved_pool_ties"]["1"] == [tie["team_ids"][:2]]
        assert result.json()["playoff_ties"] == {}
        repeated = await client.post(path, json={**tie, "method": "random"})
        assert repeated.status_code == 409
