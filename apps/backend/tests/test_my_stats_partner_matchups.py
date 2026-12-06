"""Partner matchups use the viewer's own games and the My Stats filter scope."""

from datetime import date, datetime, timedelta, timezone

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from backend.api.auth_dependencies import require_verified_player
from backend.api.routes.users import router
from backend.database.db import get_db_session
from backend.database.models import League, Match, Player, Session, SessionStatus, TeamTournament
from backend.services.stats import my_stats_service
from backend.services.stats.my_stats_matchups_service import (
    get_partner_matchups,
    get_shared_history,
)
from backend.services.stats.stats_calc_data import (
    calculate_global_stats_async,
    calculate_league_stats_async,
)


async def test_empty_ranked_range_keeps_only_an_active_shared_identity(db_session):
    viewer, partner, first, second = [
        Player(full_name=name) for name in ("River Test", "Cove Test", "Shore Test", "Tide Test")
    ]
    pickup = Session(
        name="Unranked pickup", date=date.today().isoformat(), status=SessionStatus.SUBMITTED
    )
    db_session.add_all([viewer, partner, first, second, pickup])
    await db_session.flush()
    db_session.add(
        Match(
            session_id=pickup.id,
            team1_player1_id=viewer.id,
            team1_player2_id=partner.id,
            team2_player1_id=first.id,
            team2_player2_id=second.id,
            team1_score=21,
            team2_score=16,
            winner=1,
            is_ranked=False,
            ranked_intent=False,
        )
    )
    await db_session.flush()

    empty = await get_shared_history(db_session, viewer.id, partner.id, against=False)
    assert empty is not None
    assert empty.player.name == "Cove Test"
    assert empty.record.games_played == 0 and empty.games == []
    assert await get_shared_history(db_session, viewer.id, partner.id, against=True) is None

    partner.deleted_at = datetime.now(timezone.utc)
    await db_session.flush()
    assert await get_shared_history(db_session, viewer.id, partner.id, against=False) is None


async def test_empty_range_keeps_opponent_identity_from_scoped_aggregate(db_session):
    viewer, partner, opponent, other, stranger = [
        Player(full_name=name) for name in ("River", "Cove", "Shore", "Tide", "Dune")
    ]
    league, other_league = League(name="Demo"), League(name="Other")
    db_session.add_all([viewer, partner, opponent, other, stranger, league, other_league])
    await db_session.flush()
    game_session = Session(
        name="Private tournament backing session",
        date=(date.today() - timedelta(days=60)).isoformat(),
        league_id=league.id,
        status=SessionStatus.SUBMITTED,
        created_by=opponent.id,
    )
    db_session.add(game_session)
    await db_session.flush()
    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            TeamTournament(
                name="Private tournament",
                director_player_id=opponent.id,
                session_id=game_session.id,
                state="COMPLETE",
                starts_at=now,
                expected_ends_at=now,
                location_name="Demo Beach",
                court_names=["Demo Court"],
            ),
            Match(
                session_id=game_session.id,
                team1_player1_id=viewer.id,
                team1_player2_id=partner.id,
                team2_player1_id=opponent.id,
                team2_player2_id=other.id,
                team1_score=21,
                team2_score=2,
                winner=1,
                is_ranked=True,
                ranked_intent=True,
            ),
        ]
    )
    await db_session.flush()
    await calculate_global_stats_async(db_session)
    await calculate_league_stats_async(db_session, league.id)

    for league_id in (None, league.id):
        full = await get_shared_history(
            db_session, viewer.id, opponent.id, against=True, league_id=league_id
        )
        assert full is not None and full.record.games_played == 1
        assert full.has_hidden_games and full.games == []
        empty = await get_shared_history(
            db_session, viewer.id, opponent.id, against=True, league_id=league_id, days=30
        )
        assert empty is not None and empty.player.player_id == opponent.id
        assert empty.record.games_played == 0 and empty.games == []
        assert not empty.has_hidden_games and empty.next_cursor is None

    assert (
        await get_shared_history(db_session, stranger.id, opponent.id, against=True, days=30)
        is None
    )
    assert (
        await get_shared_history(
            db_session, viewer.id, opponent.id, against=True, league_id=other_league.id, days=30
        )
        is None
    )
    assert (
        await get_shared_history(db_session, viewer.id, partner.id, against=False, days=30) is None
    )
    opponent.deleted_at = now
    await db_session.flush()
    assert (
        await get_shared_history(db_session, viewer.id, opponent.id, against=True, days=30) is None
    )


async def test_partner_matchups_include_both_sides_and_respect_stats_filters(
    db_session, monkeypatch
):
    class FixedDate(date):
        @classmethod
        def today(cls):
            return cls(2026, 2, 20)

    monkeypatch.setattr(my_stats_service, "date", FixedDate)
    viewer, partner, first, second, deleted = [
        Player(full_name=name)
        for name in ("Avery East", "Casey Lane", "Taylor North", "Robin West", "Old Name")
    ]
    deleted.deleted_at = datetime.now(timezone.utc)
    league = League(name="Beach Test League")
    db_session.add_all((viewer, partner, first, second, deleted, league))
    await db_session.flush()

    today = FixedDate.today()
    recent = Session(
        name="Recent league games",
        date=f" {today.month}/{today.day}/{today.year} ",
        league_id=league.id,
        status=SessionStatus.SUBMITTED,
    )
    old = Session(
        name="Earlier games",
        date=f"{(today - timedelta(days=120)).isoformat()}T17:00:00Z",
        status=SessionStatus.EDITED,
    )
    active = Session(name="Ongoing games", date=today.isoformat(), status=SessionStatus.ACTIVE)
    undated = Session(name="Undated legacy games", date="2/30/2026", status=SessionStatus.EDITED)
    db_session.add_all((recent, old, active, undated))
    await db_session.flush()

    def game(session, team1, team2, scores, *, ranked=True):
        left, right = scores
        return Match(
            session_id=session.id if session is not None else None,
            team1_player1_id=team1[0].id,
            team1_player2_id=team1[1].id,
            team2_player1_id=team2[0].id,
            team2_player2_id=team2[1].id,
            team1_score=left,
            team2_score=right,
            winner=1 if left > right else 2 if left < right else -1,
            is_ranked=ranked,
            ranked_intent=ranked,
        )

    db_session.add_all(
        (
            game(recent, (viewer, partner), (first, second), (21, 13)),
            game(recent, (second, first), (partner, viewer), (21, 17)),
            game(recent, (viewer, partner), (first, deleted), (15, 15)),
            game(recent, (partner, viewer), (first, second), (21, 19), ranked=False),
            game(recent, (first, viewer), (partner, second), (21, 18)),
            game(old, (viewer, partner), (first, second), (21, 15)),
            game(active, (viewer, partner), (first, second), (21, 16)),
            game(None, (viewer, partner), (first, second), (21, 18)),
            game(undated, (viewer, partner), (first, second), (18, 21)),
        )
    )
    await db_session.flush()

    lifetime = await get_partner_matchups(db_session, viewer.id, partner.id)
    assert lifetime is not None
    assert (lifetime.record.games_played, lifetime.record.wins, lifetime.record.losses) == (
        6,
        3,
        2,
    )
    assert lifetime.record.avg_point_diff == 1.7

    recent_only = await get_partner_matchups(
        db_session, viewer.id, partner.id, days=30, league_id=league.id
    )
    assert recent_only is not None
    assert recent_only.record.model_dump() == {
        "games_played": 4,
        "wins": 2,
        "losses": 1,
        "ties": 1,
        "win_rate": 50.0,
        "avg_point_diff": 1.5,
    }
    assert [row.games_played for row in recent_only.teams] == [3, 1]
    assert [row.avg_point_diff for row in recent_only.teams] == [2.0, 0.0]
    assert [player.player_id for player in recent_only.teams[0].players] == [second.id, first.id]
    assert {
        (row.players[0].name, row.players[0].player_id): row.games_played
        for row in recent_only.opponents
    } == {
        ("Taylor North", first.id): 4,
        ("Robin West", second.id): 3,
        ("Deleted Player", None): 1,
    }
    assert await get_partner_matchups(db_session, viewer.id, deleted.id) is None
    await calculate_global_stats_async(db_session)

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db_session] = lambda: db_session
    viewer_id = viewer.id
    app.dependency_overrides[require_verified_player] = lambda: {"id": 1, "player_id": viewer_id}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(
            f"/api/users/me/stats/partners/{partner.id}?days=30&league_id={league.id}"
        )
        assert response.status_code == 200
        assert response.json() == recent_only.model_dump()
        for filters, expected in (
            ({"days": 30, "league_id": league.id}, (4, 2, 1, 1)),
            ({}, (6, 3, 2, 1)),
        ):
            response = await client.get("/api/users/me/stats", params=filters)
            assert response.status_code == 200
            player_stats = next(
                row for row in response.json()["partners"] if row["player_id"] == partner.id
            )
            assert (
                tuple(player_stats[field] for field in ("games_played", "wins", "losses", "ties"))
                == expected
            )

        games_url = f"/api/users/me/stats/partners/{partner.id}/games"
        team_filter = {
            "opponent_id": second.id,
            "second_opponent_id": first.id,
            "league_id": league.id,
            "days": 30,
            "limit": 2,
        }
        response = await client.get(games_url, params=team_filter)
        assert response.status_code == 200
        page = response.json()
        assert page["opponents"] == [
            {"player_id": second.id, "name": "Robin West"},
            {"player_id": first.id, "name": "Taylor North"},
        ]
        assert [
            (game["my_score"], game["opponent_score"], game["result"]) for game in page["games"]
        ] == [(21, 19, "W"), (17, 21, "L")]
        cursor = page["next_cursor"]
        assert cursor["session_date"] == today.isoformat()
        response = await client.get(
            games_url,
            params={
                **team_filter,
                "before_date": cursor["session_date"],
                "before_id": cursor["id"],
            },
        )
        next_page = response.json()
        assert [game["my_score"] - game["opponent_score"] for game in next_page["games"]] == [8]
        assert next_page["next_cursor"] is None

        response = await client.get(games_url, params={"opponent_id": first.id})
        assert response.status_code == 200
        history = response.json()
        assert [game["session_date"] for game in history["games"]] == [
            today.isoformat(),
            today.isoformat(),
            today.isoformat(),
            (today - timedelta(days=120)).isoformat(),
            None,
            None,
        ]
        assert history["games"][0]["result"] == "D"
        response = await client.get(games_url, params={"opponent_id": 0})
        assert response.status_code == 200
        assert response.json()["opponents"] == [{"player_id": None, "name": "Deleted Player"}]
        response = await client.get(games_url, params={"opponent_id": deleted.id})
        assert response.status_code == 200
        assert response.json() is None

        shared_base = "/api/users/me/stats/relationships"
        partner_url = f"{shared_base}/partner/{partner.id}"
        opponent_url = f"{shared_base}/opponent/{partner.id}"
        filters = {"days": 30, "league_id": league.id, "limit": 2}
        response = await client.get(partner_url, params=filters)
        assert response.headers["Cache-Control"] == "private, no-store"
        shared = response.json()
        assert shared["record"]["games_played"] == 4
        assert [(game["my_score"], game["opponent_score"]) for game in shared["games"]] == [
            (21, 19),
            (15, 15),
        ]
        assert {
            (player["player_id"], player["name"]) for player in shared["games"][1]["opponents"]
        } == {(first.id, "Taylor North"), (None, "Deleted Player")}
        cursor = shared["next_cursor"]
        response = await client.get(
            partner_url,
            params={
                **filters,
                "before_date": cursor["session_date"],
                "before_id": cursor["id"],
            },
        )
        assert [game["result"] for game in response.json()["games"]] == ["L", "W"]
        assert response.json()["next_cursor"] is None

        response = await client.get(opponent_url, params=filters)
        opposing = response.json()
        assert opposing["record"] == {
            "games_played": 1,
            "wins": 1,
            "losses": 0,
            "ties": 0,
            "win_rate": 100.0,
        }
        assert len(opposing["games"]) == 1
        game = opposing["games"][0]
        assert (game["my_score"], game["opponent_score"], game["result"]) == (21, 18, "W")
        assert game["teammate"] == {"player_id": first.id, "name": "Taylor North"}
        assert (await client.get(f"{shared_base}/opponent/{deleted.id}")).json() is None
        assert (await client.get(f"{shared_base}/opponent/{viewer_id}")).json() is None
        assert (
            await client.get(opponent_url, params={"before_date": today.isoformat()})
        ).status_code == 422

        viewer_id = partner.id
        response = await client.get(f"{shared_base}/opponent/{viewer.id}", params=filters)
        reverse = response.json()
        assert (reverse["record"]["wins"], reverse["record"]["losses"]) == (0, 1)
        assert [
            (game["my_score"], game["opponent_score"], game["result"]) for game in reverse["games"]
        ] == [(18, 21, "L")]

        viewer_id = second.id
        response = await client.get(f"/api/users/me/stats/partners/{partner.id}?days=30")
        # They played together once, so the other viewer must get their own result.
        assert response.json()["record"]["games_played"] == 1
        response = await client.get(games_url, params={"opponent_id": first.id})
        assert response.status_code == 200
        assert [game["my_score"] for game in response.json()["games"]] == [18]
        viewer_id = deleted.id
        response = await client.get(f"/api/users/me/stats/partners/{partner.id}?days=30")
        assert response.status_code == 200
        assert response.json() is None
