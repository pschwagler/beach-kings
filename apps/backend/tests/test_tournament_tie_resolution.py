"""Qualifying slots, score corrections, and concurrent organizer tie decisions."""

import asyncio

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker

from backend.database.models import Match
from backend.models.schemas.team_tournaments import TournamentTieResolutionInput
from backend.services.tournaments import ranking, service
from backend.tests.test_tournament_planning_live import _start_grouped_pool
from backend.tests.test_team_tournament_service import _players, _payload


@pytest.mark.asyncio
async def test_manual_seed_order_only_separates_qualifiers_and_invalidates_on_correction(
    db_session,
):
    director, event = await _start_grouped_pool(db_session)
    event_id = event.id
    team_ids = [team.id for team in sorted(event.teams, key=lambda team: team.seed)]
    a, b, c, d = team_ids
    payload = TournamentTieResolutionInput(
        team_ids=team_ids, method="manual", selected_team_ids=[d, b]
    )
    with pytest.raises(service.TournamentConflict, match="Finish this pool"):
        await ranking.resolve_pool_tie(db_session, event_id, 1, director, payload)
    assert service.serialize_tournament(event)["standing_ties"] == {}
    for index, fixture in enumerate(event.fixtures):
        event = await service.score_fixture(db_session, event_id, fixture.id, director, 15, 12)
        if index == 0:
            partial = service.serialize_tournament(event)
            idle = [team for team in team_ids if team not in (fixture.team1_id, fixture.team2_id)]
            assert partial["standing_ties"] == {"1": [idle]}
            assert partial["unresolved_pool_ties"] == {}
            assert partial["playoff_ties"] == {}

        event = await service.score_fixture(
            db_session, event_id, fixture.id, director, 18, 21, game_number=2
        )
    snapshot = service.serialize_tournament(event)
    assert snapshot["playoff_ties"] == {
        "1": [{"team_ids": team_ids, "first_place": 1, "spots": 2}]
    }
    for changed in ({"team_ids": team_ids[::-1]}, {"first_place": 2}, {"spots": 1}):
        with pytest.raises(service.TournamentConflict, match="changed"):
            await ranking.resolve_pool_tie(
                db_session, event_id, 1, director, payload.model_copy(update=changed)
            )
    for invalid in (
        {"selected_team_ids": [a, a]},
        {"selected_team_ids": [a]},
        {"selected_team_ids": [a, 0]},
        {"method": "random", "selected_team_ids": [a, b]},
    ):
        with pytest.raises(ValueError):
            await ranking.resolve_pool_tie(
                db_session, event_id, 1, director, payload.model_copy(update=invalid)
            )
    with pytest.raises(PermissionError):
        await ranking.resolve_pool_tie(db_session, event_id, 1, event.teams[0].player1_id, payload)
    version = event.updated_at
    event = await ranking.resolve_pool_tie(db_session, event_id, 1, director, payload)
    snapshot = service.serialize_tournament(event)
    assert event.updated_at > version
    assert snapshot["tie_resolutions"] == {
        "1": [
            {
                "team_ids": team_ids,
                "first_place": 1,
                "selected_team_ids": [d, b],
                "method": "manual",
            }
        ]
    }
    assert snapshot["playoff_ties"] == {}
    assert snapshot["standing_ties"] == snapshot["unresolved_pool_ties"] == {"1": [[a, c]]}
    assert [row["team_id"] for row in snapshot["standings"]["1"]] == [d, b, a, c]
    with pytest.raises(service.TournamentConflict, match="no unresolved playoff"):
        await ranking.resolve_pool_tie(db_session, event_id, 1, director, payload)
    # Captured order and attribution survive in the audit, while a changed score reopens the decision.
    fixture_id = event.fixtures[0].id
    event = await service.score_fixture(
        db_session, event_id, fixture_id, director, 15, 11, "Scoresheet"
    )
    assert service.serialize_tournament(event)["tie_resolutions"] == {}
    event = await service.score_fixture(
        db_session, event_id, fixture_id, director, 15, 12, "Scoresheet"
    )
    assert service.serialize_tournament(event)["playoff_ties"]["1"][0]["team_ids"] == team_ids
    audit = next(action for action in event.actions if action.action == "POOL_TIE_RESOLVED")
    assert audit.actor_player_id == director
    assert audit.details["selected_team_ids"] == [d, b]
    assert audit.details["team_ids"] == team_ids


@pytest.mark.asyncio
async def test_only_one_of_two_concurrent_random_draws_fills_last_qualifying_slot(db_session):
    director, event = await _start_grouped_pool(db_session)
    event_id = event.id
    teams = sorted(event.teams, key=lambda team: team.seed)
    top, first, second, bottom = [team.id for team in teams]
    for fixture in event.fixtures:
        # Top wins every game, bottom loses every game; the two in the middle split evenly.
        first_wins = fixture.team1_id == top or fixture.team2_id == bottom
        tied_pair = {fixture.team1_id, fixture.team2_id} == {first, second}
        game1 = (15, 12) if first_wins or tied_pair else (12, 15)
        game2 = (21, 18) if first_wins else (18, 21)
        await service.score_fixture(db_session, event_id, fixture.id, director, *game1)
        event = await service.score_fixture(
            db_session, event_id, fixture.id, director, *game2, game_number=2
        )
    (tie,) = service.serialize_tournament(event)["playoff_ties"]["1"]
    assert tie == {"team_ids": [first, second], "first_place": 2, "spots": 1}
    await db_session.commit()
    sessions = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async def draw():
        async with sessions() as session:
            return await ranking.resolve_pool_tie(
                session,
                event_id,
                1,
                director,
                TournamentTieResolutionInput(**tie, method="random"),
            )

    responses = await asyncio.gather(draw(), draw(), return_exceptions=True)
    assert sum(isinstance(response, service.TournamentConflict) for response in responses) == 1
    event = await service.load_tournament(db_session, event_id)
    snapshot = service.serialize_tournament(event)
    assert snapshot["playoff_ties"] == {}
    (decision,) = snapshot["tie_resolutions"]["1"]
    assert decision["team_ids"] == [first, second]
    assert decision["first_place"] == 2 and decision["method"] == "random"
    (winner,) = decision["selected_team_ids"]
    assert winner in (first, second)
    assert len([row for row in event.actions if row.action == "POOL_TIE_DRAWN"]) == 1
    head_to_head = next(
        row for row in event.fixtures if {row.team1_id, row.team2_id} == {first, second}
    )
    original = head_to_head.games[0]
    match_id = original.result_match_id
    history_length = len(event.actions)
    with pytest.raises(service.TournamentConflict, match="locked by a coin toss"):
        await service.score_fixture(
            db_session, event_id, head_to_head.id, director, 12, 15, "Reverse result"
        )
    # Even a caller that commits after the conflict cannot save a partial correction.
    await db_session.commit()
    event = await service.load_tournament(db_session, event_id)
    assert service.serialize_tournament(event) == snapshot
    assert len(event.actions) == history_length
    recorded = await db_session.get(Match, match_id, populate_existing=True)
    assert (recorded.team1_score, recorded.team2_score) == (15, 12)
    unrelated = next(
        row for row in event.fixtures if {row.team1_id, row.team2_id} == {top, bottom}
    )
    correction = (15, 11) if unrelated.team1_id == top else (11, 15)
    event = await service.score_fixture(
        db_session, event_id, unrelated.id, director, *correction, "Verified scoresheet"
    )
    unchanged = service.serialize_tournament(event)
    assert unchanged["tie_resolutions"] == snapshot["tie_resolutions"]
    assert unchanged["playoff_ties"] == {}
    with pytest.raises(service.TournamentConflict, match="no unresolved playoff"):
        await ranking.draw_pool_tie(db_session, event_id, 1, director)
    event = await service.advance_tournament(
        db_session, event_id, director, expected_matchups=[(top, winner)]
    )
    assert (service.serialize_tournament(event)["tie_resolutions"]["1"]) == [decision]


@pytest.mark.asyncio
async def test_completed_pool_can_resolve_and_read_legacy_order_while_other_pool_plays(db_session):
    players = await _players(db_session, 13)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event = await service.start_tournament(db_session, event.id, players[0])
    teams = sorted(team.id for team in event.teams if team.pool_number == 1)
    for fixture in [f for f in event.fixtures if f.pool_number == 1]:
        winner = {
            (teams[0], teams[1]): teams[0],
            (teams[1], teams[2]): teams[1],
            (teams[0], teams[2]): teams[2],
        }[tuple(sorted((fixture.team1_id, fixture.team2_id)))]
        scores = (21, 19) if winner == fixture.team1_id else (19, 21)
        event = await service.score_fixture(db_session, event.id, fixture.id, players[0], *scores)
    assert event.state == "POOL_PLAY"
    (tie,) = service.serialize_tournament(event)["playoff_ties"]["1"]
    event = await ranking.resolve_pool_tie(
        db_session, event.id, 1, players[0], TournamentTieResolutionInput(**tie, method="random")
    )
    assert not service.serialize_tournament(event)["playoff_ties"]
    # Previously saved full permutation, without an audit entry using the new shape.
    active_order = event.pool_tiebreaks
    event.pool_tiebreaks = {"1": teams[::-1]}
    snapshot = service.serialize_tournament(event)
    assert [r["team_id"] for r in snapshot["standings"]["1"]] == teams[::-1]
    assert snapshot["tie_resolutions"]["1"][0]["selected_team_ids"] == teams[::-1][:2]
    assert snapshot["tie_resolutions"]["1"][0]["method"] == "random"
    event.pool_tiebreaks = active_order

    # Draws for three or more candidates retain the ordinary correction rules.
    affected = next(row for row in event.fixtures if row.pool_number == 1)
    revised = (21, 18) if affected.team1_score == 21 else (18, 21)
    event = await service.score_fixture(
        db_session, event.id, affected.id, players[0], *revised, "Verified score"
    )
    assert service.serialize_tournament(event)["tie_resolutions"] == {}
