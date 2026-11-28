"""Referee-aware plans and transactional provisional scoring across devices."""

from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, inspect, select

from backend.database.models import Match, Session
from backend.models.schemas.team_tournaments import TournamentLiveWrite, TournamentStageFormats
from backend.services.tournaments import live, operations, planning, ranking, service
from backend.tests.test_team_tournament_service import _payload, _players
from backend.utils.datetime_utils import utcnow


@pytest.mark.parametrize("team_count", range(4, 11))
@pytest.mark.parametrize("courts", (1, 2, 3))
@pytest.mark.parametrize("refs", (False, True))
def test_schedule_assigns_every_match_without_playing_or_refereeing_conflicts(
    team_count, courts, refs
):
    from types import SimpleNamespace

    schedule = planning.pool_schedule(list(range(1, team_count + 1)), courts, refs)
    rows = [SimpleNamespace(**row.__dict__, referee_team_id=None) for row in schedule]
    if refs:
        planning.assign_referees(rows, list(range(1, team_count + 1)))
    for wave in {row.wave_number for row in rows}:
        busy = []
        for row in rows:
            if row.wave_number == wave:
                busy.extend((row.team1_id, row.team2_id))
                if refs:
                    assert row.referee_team_id is not None
                    busy.append(row.referee_team_id)
        assert len(busy) == len(set(busy))


def test_preview_uses_stage_rules_and_referee_capacity():
    rules = TournamentStageFormats().model_dump()
    start = datetime.fromisoformat("2026-10-24T09:00:00-04:00")
    on = planning.preview(4, 3, start, rules, True)
    off = planning.preview(4, 3, start, rules, False)
    assert (on["pool_wave_count"], off["pool_wave_count"]) == (6, 3)
    assert on["pool_duration_minutes"] == 180
    rules["pool"] = {"kind": "two_sets", "targets": [21, 21], "win_by": 2, "cap": None}
    rules["playoff"] = {"kind": "best_of_three", "targets": [21, 21, 15], "win_by": 2, "cap": None}
    estimate = planning.preview(4, 3, start, rules, True)
    assert estimate["pool_duration_minutes"] == 300
    assert estimate["playoff_duration_minutes"] == 65
    assert len(estimate["start_blockers"]) == 1


@pytest.mark.asyncio
async def test_seed_order_preserves_team_identity_and_notes_are_editable_after_start(db_session):
    players = await _players(db_session, 13)
    event = await service.create_tournament(db_session, players[0], _payload(players, 3))
    original = {team.id: (team.player1_id, team.player2_id) for team in event.teams}
    order = sorted(original, reverse=True)
    event = await operations.seed_teams(db_session, event.id, players[0], order)
    assert [team.id for team in sorted(event.teams, key=lambda team: team.seed)] == order
    assert {team.id: (team.player1_id, team.player2_id) for team in event.teams} == original
    assert all(fixture.referee_team_id for fixture in event.fixtures)
    event = await service.start_tournament(db_session, event.id, players[0])
    with pytest.raises(service.TournamentConflict):
        await operations.seed_teams(db_session, event.id, players[0], list(reversed(order)))
    event = await operations.update_notes(db_session, event.id, players[0], "Meet by Court 1")
    assert event.arrival_notes == "Meet by Court 1"
    assert (await db_session.get(Session, event.session_id)).notes == "Meet by Court 1"


@pytest.mark.asyncio
async def test_unsupported_playoff_format_blocks_start_and_ref_toggle_cannot_change_after_start(
    db_session,
):
    players = await _players(db_session, 9)
    payload = _payload(players)
    payload.stage_formats = TournamentStageFormats.model_validate(
        {"playoff": {"kind": "best_of_three", "targets": [21, 21, 15], "cap": None}}
    )
    event = await service.create_tournament(db_session, players[0], payload)
    with pytest.raises(service.TournamentConflict, match="Playoffs"):
        await service.start_tournament(db_session, event.id, players[0])
    payload.stage_formats = TournamentStageFormats()
    event = await service.update_tournament(db_session, event.id, players[0], payload)
    await service.start_tournament(db_session, event.id, players[0])
    payload.team_refereeing_enabled = False
    with pytest.raises(service.TournamentConflict, match="before"):
        await service.update_tournament(db_session, event.id, players[0], payload)


def _write(control, revision=None, scores=(5, 4), **kwargs):
    return TournamentLiveWrite(
        controller_token=control["controller_token"],
        generation=control["generation"],
        revision=control["revision"] if revision is None else revision,
        command_id=str(uuid4()),
        team1_score=scores[0],
        team2_score=scores[1],
        **kwargs,
    )


@pytest.mark.asyncio
async def test_live_points_are_provisional_takeover_fences_offline_device_and_finish_is_idempotent(
    db_session,
):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event = await service.start_tournament(db_session, event.id, players[0])
    fixture = event.fixtures[0]
    control = await live.claim(db_session, event.id, fixture.id, players[0], "first-device")
    points = _write(control)
    event = await live.write(db_session, event.id, fixture.id, players[0], points, "points")
    snapshot = next(
        row for row in service.serialize_tournament(event)["fixtures"] if row["id"] == fixture.id
    )
    assert snapshot["live_score"]["team1_score"] == 5
    assert snapshot["team1_score"] is None
    assert "controller_hash" not in snapshot["live_score"]
    assert "device_hash" not in snapshot["live_score"]
    assert await db_session.scalar(select(func.count(Match.id))) == 0
    repeated = await live.write(db_session, event.id, fixture.id, players[0], points, "points")
    assert (
        next(row for row in repeated.fixtures if row.id == fixture.id).live_score["revision"]
        == points.revision + 1
    )
    with pytest.raises(service.TournamentConflict, match="Take over"):
        await service.score_fixture(db_session, event.id, fixture.id, players[0], 21, 19)
    referee = next(team for team in event.teams if team.id == fixture.referee_team_id)
    second = await live.claim(
        db_session, event.id, fixture.id, referee.player1_id, "second-device", takeover=True
    )
    with pytest.raises(service.TournamentConflict, match="changed devices"):
        await live.write(
            db_session,
            event.id,
            fixture.id,
            players[0],
            _write(control, revision=points.revision + 1),
            "points",
        )
    final = _write(second, scores=(21, 19))
    event = await live.write(db_session, event.id, fixture.id, referee.player1_id, final, "finish")
    await live.write(db_session, event.id, fixture.id, referee.player1_id, final, "finish")
    saved = next(row for row in event.fixtures if row.id == fixture.id)
    assert saved.status == "PLAYED"
    assert saved.live_score["active"] is False
    assert await db_session.scalar(select(func.count(Match.id))) == 1


@pytest.mark.asyncio
async def test_reassigning_referee_revokes_old_control_and_forfeit_closes_draft(db_session):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event = await service.start_tournament(db_session, event.id, players[0])
    fixture = event.fixtures[0]
    referee = next(team for team in event.teams if team.id == fixture.referee_team_id)
    await live.claim(db_session, event.id, fixture.id, referee.player1_id, "ref-device")
    other = next(
        team
        for team in event.teams
        if team.id not in (fixture.team1_id, fixture.team2_id, fixture.referee_team_id)
    )
    event = await operations.reassign_referee(
        db_session, event.id, fixture.id, players[0], other.id
    )
    assert (
        next(row for row in event.fixtures if row.id == fixture.id).live_score["active"] is False
    )
    with pytest.raises(service.TournamentConflict, match="playing"):
        await operations.reassign_referee(
            db_session, event.id, fixture.id, players[0], fixture.team1_id
        )
    control = await live.claim(db_session, event.id, fixture.id, players[0], "director-device")
    event = await service.forfeit_fixture(
        db_session, event.id, fixture.id, players[0], fixture.team1_id, "Opponent absent"
    )
    saved = next(row for row in event.fixtures if row.id == fixture.id)
    assert saved.referee_team_id is None
    assert saved.live_score["active"] is False
    with pytest.raises(service.TournamentConflict):
        await live.write(db_session, event.id, fixture.id, players[0], _write(control), "points")
    assert await db_session.scalar(select(func.count(Match.id))) == 0


@pytest.mark.asyncio
async def test_snapshot_touch_survives_server_timestamp_expiry_and_clock_skew(db_session):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event.updated_at = utcnow() + timedelta(minutes=1)
    await db_session.commit()
    event = await service.load_tournament(db_session, event.id, lock=True)
    previous = event.updated_at
    event.state = "POOL_PLAY"
    await db_session.flush()  # Same server-onupdate expiry as real stats-job staging.
    assert "updated_at" in inspect(event).expired_attributes
    service._touch(event)
    assert event.updated_at > previous
    await db_session.commit()


def test_pool_size_overrides_estimate_each_wave_and_ignore_unused_planning_rules():
    rules = TournamentStageFormats.model_validate(
        {
            "pool_by_size": {
                "3": {"targets": [15], "cap": None},
                "4": {"targets": [28], "cap": None},
                "5": {"kind": "two_sets", "targets": [21, 21], "cap": None},
            },
        }
    ).model_dump()
    start = datetime.fromisoformat("2026-10-24T09:00:00-04:00")
    estimate = planning.preview(7, 2, start, rules, False)
    schedule = planning.pool_schedule(list(range(1, 8)), 2, False)
    from backend.services.tournaments.competition import assign_pools

    sizes = {index: len(pool) for index, pool in enumerate(assign_pools(range(1, 8)), 1)}
    expected = sum(
        max(
            planning.wave_minutes(planning.pool_rule(rules, sizes[row.pool]))
            for row in schedule
            if row.wave_number == wave
        )
        for wave in range(1, estimate["pool_wave_count"] + 1)
    )
    assert estimate["pool_duration_minutes"] == expected
    assert estimate["start_blockers"] == []  # unused five-team rule cannot block this field
    assert planning.preview(5, 2, start, rules, False)["start_blockers"] == []
    rules["pool_by_size"]["5"] = {
        "kind": "best_of_three",
        "targets": [21, 21, 15],
        "win_by": 2,
        "cap": None,
    }
    assert len(planning.preview(5, 2, start, rules, False)["start_blockers"]) == 1


@pytest.mark.asyncio
async def test_mixed_pool_rules_persist_serialize_and_validate_the_actual_fixture(db_session):
    from backend.models.schemas.team_tournaments import TeamTournamentCreate

    players = await _players(db_session, 15)
    data = _payload(players).model_dump()
    data["teams"] = [
        {"player1": {"id": players[index * 2 + 1]}, "player2": {"id": players[index * 2 + 2]}}
        for index in range(7)
    ]
    data["stage_formats"] = {
        "pool_by_size": {"3": {"targets": [15], "cap": None}, "4": {"targets": [28], "cap": None}},
    }
    event = await service.create_tournament(
        db_session, players[0], TeamTournamentCreate.model_validate(data)
    )
    snapshot = service.serialize_tournament(event)
    for fixture in snapshot["fixtures"]:
        size = sum(team.pool_number == fixture["pool_number"] for team in event.teams)
        assert fixture["scoring_rules"]["targets"] == ([28] if size == 4 else [15])
        assert fixture["scoring_rules"]["cap"] is None
    estimate = planning.preview(
        7,
        len(event.court_names),
        event.starts_at,
        event.stage_formats,
        event.team_refereeing_enabled,
    )
    assert event.expected_ends_at.isoformat() == estimate["expected_ends_at"]
    pool_end = max(datetime.fromisoformat(row["scheduled_end_at"]) for row in snapshot["fixtures"])
    assert pool_end == event.starts_at + timedelta(minutes=estimate["pool_duration_minutes"])
    waves = sorted({row["wave_number"] for row in snapshot["fixtures"]})
    for previous, current in zip(waves, waves[1:]):
        assert max(
            row["scheduled_end_at"]
            for row in snapshot["fixtures"]
            if row["wave_number"] == previous
        ) <= min(
            row["scheduled_at"] for row in snapshot["fixtures"] if row["wave_number"] == current
        )
    event = await service.start_tournament(db_session, event.id, players[0])
    long_fixture = next(
        row
        for row in event.fixtures
        if planning.stage_rule(event, row.phase, row.pool_number)["targets"] == [28]
    )
    with pytest.raises(ValueError):
        await service.score_fixture(db_session, event.id, long_fixture.id, players[0], 21, 19)
    event = await service.score_fixture(db_session, event.id, long_fixture.id, players[0], 30, 28)
    assert next(row for row in event.fixtures if row.id == long_fixture.id).team1_score == 30


async def _start_grouped_pool(db):
    players = await _players(db, 9)
    payload = _payload(players)
    payload.stage_formats = TournamentStageFormats.model_validate(
        {"pool_by_size": {"4": {"kind": "two_sets", "targets": [15, 21], "cap": 23}}}
    )
    event = await service.create_tournament(db, players[0], payload)
    return players[0], await service.start_tournament(db, event.id, players[0])


@pytest.mark.asyncio
async def test_grouped_games_keep_independent_live_controls_scores_and_match_history(db_session):
    director, event = await _start_grouped_pool(db_session)
    fixture = event.fixtures[0]
    fixture_id = fixture.id
    referee = next(team for team in event.teams if team.id == fixture.referee_team_id)

    control1 = await live.claim(db_session, event.id, fixture_id, director, "first-game")
    control2 = await live.claim(
        db_session, event.id, fixture_id, referee.player1_id, "second-game", game_number=2
    )
    with pytest.raises(service.TournamentConflict, match="changed devices"):
        await live.write(
            db_session, event.id, fixture_id, director, _write(control1, game_number=2), "points"
        )

    finish2 = _write(control2, scores=(12, 21), game_number=2)
    event = await live.write(
        db_session, event.id, fixture_id, referee.player1_id, finish2, "finish"
    )
    event = await live.write(
        db_session, event.id, fixture_id, referee.player1_id, finish2, "finish"
    )
    snapshot = service.serialize_tournament(event)
    row = next(row for row in snapshot["fixtures"] if row["id"] == fixture_id)
    assert row["status"] == "SCHEDULED"
    assert not snapshot["pool_complete"]["1"]
    first, second = row["games"]
    assert [first["scoring_rules"]["targets"], second["scoring_rules"]["targets"]] == [[15], [21]]
    assert first["live_score"]["active"] is True
    assert second["live_score"]["active"] is False
    assert "controller_hash" not in second["live_score"]
    assert second["scorer_player_id"] == referee.player1_id
    assert sorted(row["played"] for row in snapshot["standings"]["1"]) == [0, 0, 1, 1]
    assert await db_session.scalar(select(func.count(Match.id))) == 1

    finish1 = _write(control1, scores=(15, 10))
    event = await live.write(db_session, event.id, fixture_id, director, finish1, "finish")
    snapshot = service.serialize_tournament(event)
    row = next(row for row in snapshot["fixtures"] if row["id"] == fixture_id)
    assert row["status"] == "PLAYED"
    assert row["winner_team_id"] is None
    assert row["games"][0]["scorer_player_id"] == director
    assert len({game["result_match_id"] for game in row["games"]}) == 2
    participants = [item for item in snapshot["standings"]["1"] if item["played"]]
    assert [(item["wins"], item["losses"]) for item in participants] == [(1, 1), (1, 1)]
    assert [item["team_id"] for item in participants] == [row["team2_id"], row["team1_id"]]
    assert await db_session.scalar(select(func.count(Match.id))) == 2


@pytest.mark.asyncio
async def test_forfeit_resolves_remaining_grouped_game_preserving_played_result(db_session):
    director, event = await _start_grouped_pool(db_session)
    fixture = event.fixtures[0]
    fixture_id, team2_id = fixture.id, fixture.team2_id
    original_ref = fixture.referee_team_id
    replacement = next(
        team.id
        for team in event.teams
        if team.id not in (fixture.team1_id, team2_id, original_ref)
    )
    with pytest.raises(ValueError):
        await service.score_fixture(
            db_session, event.id, fixture_id, director, 15, 13, game_number=2
        )
    event = await service.score_fixture(db_session, event.id, fixture_id, director, 15, 13)
    await operations.reassign_referee(db_session, event.id, fixture_id, director, replacement)
    event = await service.forfeit_fixture(
        db_session, event.id, fixture_id, director, team2_id, "Opponent withdrew"
    )
    saved = next(row for row in event.fixtures if row.id == fixture_id)
    assert saved.status == "FORFEIT"
    assert saved.winner_team_id is None
    assert [game.status for game in saved.games] == ["PLAYED", "FORFEIT"]
    assert saved.referee_team_id == original_ref
    assert saved.games[0].scorer_player_id == director
    assert saved.games[1].result_match_id is None
    event = await service.score_fixture(
        db_session, event.id, fixture_id, director, 12, 15, "Verified scoresheet"
    )
    saved = next(row for row in event.fixtures if row.id == fixture_id)
    assert saved.winner_team_id == team2_id
    assert await db_session.scalar(select(func.count(Match.id))) == 1
    snapshot = service.serialize_tournament(event)
    top = snapshot["standings"]["1"][0]
    assert (top["team_id"], top["wins"], top["points_for"]) == (team2_id, 2, 15)


@pytest.mark.asyncio
async def test_grouped_fixture_keeps_pool_open_until_second_game_resolves(db_session):
    director, event = await _start_grouped_pool(db_session)
    tournament_id = event.id
    fixture_ids = [fixture.id for fixture in event.fixtures]
    for fixture_id in fixture_ids:
        event = await service.score_fixture(
            db_session, tournament_id, fixture_id, director, 15, 10
        )
    assert event.state == "POOL_PLAY"
    for fixture_id in fixture_ids:
        event = await service.score_fixture(
            db_session, tournament_id, fixture_id, director, 21, 17, game_number=2
        )
    assert event.state == "POOL_REVIEW"
    assert service.serialize_tournament(event)["pool_complete"] == {"1": True}
    assert await db_session.scalar(select(func.count(Match.id))) == len(fixture_ids) * 2


@pytest.mark.asyncio
async def test_grouped_pool_keeps_nonqualifying_tie_before_publishing_a_single_game_final(
    db_session,
):
    director, event = await _start_grouped_pool(db_session)
    tournament_id = event.id
    higher_seeds = {team.id for team in event.teams if team.seed <= 2}
    rows = [(fixture.id, fixture.team1_id, fixture.team2_id) for fixture in event.fixtures]
    for fixture_id, team1_id, team2_id in rows:
        if (team1_id in higher_seeds) == (team2_id in higher_seeds):
            first, second = (15, 10), (16, 21)
        elif team1_id in higher_seeds:
            first, second = (15, 10), (21, 16)
        else:
            first, second = (10, 15), (16, 21)
        event = await service.score_fixture(
            db_session, tournament_id, fixture_id, director, *first
        )
        event = await service.score_fixture(
            db_session, tournament_id, fixture_id, director, *second, game_number=2
        )
    assert event.state == "POOL_REVIEW"
    assert len(ranking.unresolved_ties_for_event(event)["1"]) == 2
    with pytest.raises(service.TournamentConflict, match="tied pool order"):
        await service.advance_tournament(db_session, tournament_id, director)
    event = await ranking.draw_pool_tie(db_session, tournament_id, 1, director)
    assert len(ranking.unresolved_ties_for_event(event)["1"]) == 1
    snapshot = service.serialize_tournament(event)
    assert snapshot["playoff_ties"] == {}
    assert set(snapshot["unresolved_pool_ties"]["1"][0]).isdisjoint(higher_seeds)
    tied_match = next(
        row for row in event.fixtures if {row.team1_id, row.team2_id} == higher_seeds
    )
    with pytest.raises(service.TournamentConflict, match="locked by a coin toss"):
        await service.score_fixture(
            db_session, tournament_id, tied_match.id, director, 10, 15, "Flip final seed"
        )
    with pytest.raises(service.TournamentConflict, match="no unresolved playoff tie"):
        await ranking.draw_pool_tie(db_session, tournament_id, 1, director)

    event = await service.advance_tournament(db_session, tournament_id, director)
    final = next(fixture for fixture in event.fixtures if fixture.phase == "FINAL")
    assert event.state == "PLAYOFFS"
    assert {final.team1_id, final.team2_id} == higher_seeds
    assert [game.game_number for game in final.games] == [1]
    with pytest.raises(LookupError, match="Game not found"):
        await service.score_fixture(
            db_session, tournament_id, final.id, director, 21, 15, game_number=2
        )
