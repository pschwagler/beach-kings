"""End-to-end persistence checks for the fixed-team event lifecycle."""

from datetime import datetime, timedelta
import asyncio
from uuid import uuid4

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.models import (
    Match,
    Player,
    PlayerInvite,
    Session,
    SessionStatus,
    User,
    TeamTournament,
    EloHistory,
    PlayerGlobalStats,
    StatsCalculationJob,
    StatsCalculationJobStatus,
    Court,
    Location,
)
from backend.models.schemas.team_tournaments import TeamTournamentCreate
from backend.services import placeholder_service
from backend.services.tournaments import service
from backend.services.tournaments import ranking
from backend.services.games.session_cleanup_service import SessionCleanupService
from backend.services.games.session_data import get_open_sessions_for_user
from backend.utils.datetime_utils import utcnow
from backend.services.stats.stats_calc_data import calculate_global_stats_async


async def _players(db_session, count: int) -> list[int]:
    ids = []
    for index in range(count):
        user = User(phone_number=f"+1555900{index:04d}", password_hash="test", is_verified=True)
        db_session.add(user)
        await db_session.flush()
        player = Player(full_name=f"Player {index + 1}", user_id=user.id)
        db_session.add(player)
        await db_session.flush()
        ids.append(player.id)
    return ids


def _payload(players: list[int], courts: int = 3) -> TeamTournamentCreate:
    return TeamTournamentCreate.model_validate(
        {
            "name": "Saturday beach tournament",
            "starts_at": datetime.fromisoformat("2026-10-24T09:00:00-04:00"),
            "location_name": "Rockaway Beach",
            "address": "Beach 97th Street",
            "court_names": [f"Area {number}" for number in range(1, courts + 1)],
            "teams": [
                {"player1": {"id": players[index]}, "player2": {"id": players[index + 1]}}
                for index in range(1, len(players), 2)
            ],
            "pool_score_cap": 23,
        }
    )


@pytest.mark.asyncio
async def test_claiming_tournament_guest_updates_roster_and_canonical_game(db_session):
    players = await _players(db_session, 9)
    director, claimant = players[:2]
    payload = _payload(players).model_dump()
    payload["teams"][0]["player1"] = {"guest_name": "Guest Player"}
    event = await service.create_tournament(
        db_session, director, TeamTournamentCreate.model_validate(payload)
    )
    team = next(row for row in event.teams if row.seed == 1)
    team_id, guest_id = team.id, team.player1_id
    event = await service.start_tournament(db_session, event.id, director)
    fixture = next(row for row in event.fixtures if team_id in (row.team1_id, row.team2_id))
    winning_scores = (21, 15) if fixture.team1_id == team_id else (15, 21)
    event = await service.score_fixture(
        db_session, event.id, fixture.id, director, *winning_scores
    )
    fixture = next(row for row in event.fixtures if row.id == fixture.id)
    match_id = fixture.games[0].result_match_id
    assert not (await db_session.get(Match, match_id)).is_ranked

    seed_for_team = {row.id: row.seed for row in event.teams}
    for pending in (row for row in event.fixtures if row.status == "SCHEDULED"):
        winner_id = min((pending.team1_id, pending.team2_id), key=seed_for_team.__getitem__)
        event = await service.forfeit_fixture(
            db_session, event.id, pending.id, director, winner_id, "Opponent absent"
        )
    event = await service.advance_tournament(db_session, event.id, director)
    final = next(row for row in event.fixtures if row.phase == "FINAL")
    event = await service.forfeit_fixture(
        db_session, event.id, final.id, director, final.team1_id, "Opponent absent"
    )
    event = await service.complete_tournament(db_session, event.id, director)
    job_id = service.serialize_tournament(event)["stats_jobs"]["global_job_id"]
    running_job = await db_session.get(StatsCalculationJob, job_id)
    running_job.status = StatsCalculationJobStatus.RUNNING
    assert (await calculate_global_stats_async(db_session))["match_count"] == 1
    assert await db_session.get(PlayerGlobalStats, guest_id) is not None
    assert await db_session.scalar(select(func.count()).select_from(EloHistory)) == 0

    invite = await db_session.scalar(
        select(PlayerInvite).where(PlayerInvite.player_id == guest_id)
    )
    claimant_user_id = (await db_session.get(Player, claimant)).user_id
    previous_version = event.updated_at

    result = await placeholder_service.claim_invite(
        db_session, invite.invite_token, claimant_user_id
    )

    assert result.player_id == claimant
    claimed = await service.load_tournament(db_session, event.id)
    assert claimed.updated_at > previous_version
    assert next(row for row in claimed.teams if row.id == team_id).player1_id == claimant
    assert service.serialize_tournament(claimed, claimant)["viewer_team_id"] == team_id
    match = await db_session.get(Match, match_id)
    assert match.is_ranked
    assert claimant in (match.team1_player1_id, match.team2_player1_id)
    assert await db_session.get(Player, guest_id) is None
    jobs = await db_session.scalars(select(StatsCalculationJob).order_by(StatsCalculationJob.id))
    assert [job.status for job in jobs] == [
        StatsCalculationJobStatus.RUNNING,
        StatsCalculationJobStatus.PENDING,
    ]
    await calculate_global_stats_async(db_session)
    assert await db_session.scalar(select(func.count()).select_from(EloHistory)) == 4


@pytest.mark.asyncio
async def test_claim_rejects_guest_duplicate_in_other_pool_before_results(db_session):
    players = await _players(db_session, 13)
    payload = _payload(players).model_dump()
    payload["teams"][1]["player2"] = {"guest_name": "Guest Player"}
    event = await service.create_tournament(
        db_session, players[0], TeamTournamentCreate.model_validate(payload)
    )
    claimant_team = next(row for row in event.teams if row.seed == 1)
    guest_team = next(row for row in event.teams if row.seed == 2)
    assert claimant_team.pool_number != guest_team.pool_number
    invite = await db_session.scalar(
        select(PlayerInvite).where(PlayerInvite.player_id == guest_team.player2_id)
    )
    claimant_user_id = (await db_session.get(Player, claimant_team.player1_id)).user_id

    with pytest.raises(placeholder_service.MergeConflictError, match="tournament"):
        await placeholder_service.claim_invite(db_session, invite.invite_token, claimant_user_id)


@pytest.mark.asyncio
async def test_rostered_guest_deletion_reports_conflict(db_session):
    players = await _players(db_session, 9)
    payload = _payload(players).model_dump()
    payload["teams"][0]["player1"] = {"guest_name": "Guest Player"}
    event = await service.create_tournament(
        db_session, players[0], TeamTournamentCreate.model_validate(payload)
    )
    guest_id = next(row for row in event.teams if row.seed == 1).player1_id

    with pytest.raises(placeholder_service.PlaceholderTournamentConflictError, match="roster"):
        await placeholder_service.delete_placeholder(db_session, guest_id, players[0])

    assert (await db_session.get(Player, guest_id)).is_placeholder


@pytest.mark.asyncio
async def test_eight_team_event_finishes_with_one_game_per_played_fixture(db_session):
    players = await _players(db_session, 17)  # director + 8 ready teams
    event = await service.create_tournament(db_session, players[0], _payload(players))
    event_id = event.id
    assert event.state == "READY"
    assert len(event.teams) == 8
    assert len(event.fixtures) == 12
    assert {fixture.pool_number for fixture in event.fixtures} == {1, 2}

    event = await service.start_tournament(db_session, event_id, players[0])
    with pytest.raises(PermissionError):
        await service.advance_tournament(db_session, event_id, players[1])

    for fixture in event.fixtures:
        event = await service.score_fixture(db_session, event_id, fixture.id, players[0], 21, 19)
    assert event.state == "POOL_REVIEW"
    assert all(event_team.placement is None for event_team in event.teams)
    assert (await db_session.scalar(select(func.count(Match.id)))) == 12

    for pool in list(ranking.unresolved_ties_for_event(event)):
        event = await ranking.draw_pool_tie(db_session, event_id, int(pool), players[0])

    event = await service.advance_tournament(db_session, event_id, players[0])
    semifinals = [fixture for fixture in event.fixtures if fixture.phase == "SEMIFINAL"]
    assert event.state == "PLAYOFFS"
    assert len(semifinals) == 2
    with pytest.raises(service.TournamentConflict, match="semifinals"):
        await service.advance_tournament(db_session, event_id, players[0])
    for fixture in semifinals:
        event = await service.score_fixture(db_session, event_id, fixture.id, players[0], 21, 17)
    assert any(row.phase == "FINAL" for row in event.fixtures)
    event = await service.advance_tournament(
        db_session, event_id, players[0]
    )  # older client retry
    final = next(fixture for fixture in event.fixtures if fixture.phase == "FINAL")
    with pytest.raises(service.TournamentConflict, match="championship"):
        await service.complete_tournament(db_session, event_id, players[0])
    event = await service.score_fixture(db_session, event_id, final.id, players[0], 21, 15)
    assert (await calculate_global_stats_async(db_session))["match_count"] == 0
    event = await service.complete_tournament(db_session, event_id, players[0])
    assert event.state == "COMPLETE"
    assert service.serialize_tournament(event)["stats_jobs"]["global_job_id"] > 0
    assert sorted(team.placement for team in event.teams) == [1, 2, 3, 3, 5, 5, 5, 5]
    assert (await db_session.scalar(select(func.count(Match.id)))) == 15
    assert (await db_session.get(Session, event.session_id)).status == SessionStatus.SUBMITTED
    assert await calculate_global_stats_async(db_session) == {
        "match_count": 15,
        "player_count": 16,
    }
    assert await db_session.scalar(select(func.count()).select_from(EloHistory)) == 60
    assert await db_session.scalar(select(func.sum(PlayerGlobalStats.total_games))) == 60
    # Recalculation is repeatable: the same canonical games do not accrue twice.
    await calculate_global_stats_async(db_session)
    assert await db_session.scalar(select(func.count()).select_from(EloHistory)) == 60
    assert await db_session.scalar(select(func.sum(PlayerGlobalStats.total_games))) == 60


@pytest.mark.asyncio
async def test_player_score_repeat_tap_and_director_correction_are_safe(db_session):
    players = await _players(db_session, 9)  # director + 4 ready teams
    event = await service.create_tournament(db_session, players[0], _payload(players, 2))
    event = await service.start_tournament(db_session, event.id, players[0])
    fixture = event.fixtures[0]
    first_team = next(team for team in event.teams if team.id == fixture.team1_id)
    first_player = first_team.player1_id
    unrelated_player = next(
        player
        for player in players[1:]
        if player
        not in {
            first_team.player1_id,
            first_team.player2_id,
            *(
                player
                for team in event.teams
                if team.id in (fixture.team2_id, fixture.referee_team_id)
                for player in (team.player1_id, team.player2_id)
            ),
        }
    )
    with pytest.raises(PermissionError):
        await service.score_fixture(db_session, event.id, fixture.id, unrelated_player, 21, 19)
    await service.score_fixture(db_session, event.id, fixture.id, first_player, 21, 19)
    await service.score_fixture(db_session, event.id, fixture.id, first_player, 21, 19)
    assert (await db_session.scalar(select(func.count(Match.id)))) == 1
    with pytest.raises(service.TournamentConflict, match="organizer"):
        await service.score_fixture(db_session, event.id, fixture.id, first_player, 21, 17)
    corrected = await service.score_fixture(
        db_session, event.id, fixture.id, players[0], 21, 17, "Score sheet correction"
    )
    saved_fixture = next(row for row in corrected.fixtures if row.id == fixture.id)
    saved_match = await db_session.get(Match, saved_fixture.result_match_id)
    assert (saved_match.team1_score, saved_match.team2_score) == (21, 17)
    assert (await db_session.scalar(select(func.count(Match.id)))) == 1


@pytest.mark.asyncio
async def test_forfeit_resolves_match_without_creating_game(db_session):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players, 1))
    event = await service.start_tournament(db_session, event.id, players[0])
    fixture = event.fixtures[0]
    event = await service.forfeit_fixture(
        db_session, event.id, fixture.id, players[0], fixture.team1_id, "Opponent did not arrive"
    )
    resolved = next(row for row in event.fixtures if row.id == fixture.id)
    assert resolved.result_match_id is None
    assert resolved.team1_score is None
    assert (await db_session.scalar(select(func.count(Match.id)))) == 0
    standings = service.standings_for_event(event)[fixture.pool_number]
    assert next(row for row in standings if row.team_id == fixture.team1_id).wins == 1


@pytest.mark.asyncio
async def test_guest_name_is_created_in_same_tournament_transaction_and_game_is_unranked(
    db_session,
):
    players = await _players(db_session, 8)  # director plus seven known players
    payload = _payload([*players, 999], 2).model_dump()
    # Four teams: replace the temporary ninth ID with a guest name.
    payload["teams"][-1]["player2"] = {"guest_name": "Taylor Guest"}
    event = await service.create_tournament(
        db_session, players[0], TeamTournamentCreate.model_validate(payload)
    )
    guest = next(team.player2 for team in event.teams if team.player2.full_name == "Taylor Guest")
    assert guest.is_placeholder is True
    assert guest.user_id is None
    event = await service.start_tournament(db_session, event.id, players[0])
    guest_team = next(
        team for team in event.teams if guest.id in (team.player1_id, team.player2_id)
    )
    fixture = next(row for row in event.fixtures if guest_team.id in (row.team1_id, row.team2_id))
    saved = await service.score_fixture(db_session, event.id, fixture.id, players[0], 21, 19)
    match_id = next(row for row in saved.fixtures if row.id == fixture.id).result_match_id
    match = await db_session.get(Match, match_id)
    assert match.ranked_intent is True
    assert match.is_ranked is False


@pytest.mark.asyncio
async def test_mine_only_contains_directed_or_played_events(db_session):
    players = await _players(db_session, 10)
    event = await service.create_tournament(db_session, players[0], _payload(players[:9]))
    directed = await service.list_my_tournaments(db_session, players[0])
    played = await service.list_my_tournaments(db_session, players[1])
    unrelated = await service.list_my_tournaments(db_session, players[9])
    assert [row.id for row in directed] == [event.id]
    assert [row.id for row in played] == [event.id]
    assert unrelated == []


@pytest.mark.asyncio
async def test_ready_setup_can_be_corrected_without_duplicate_event_or_games(db_session):
    players = await _players(db_session, 11)
    event = await service.create_tournament(db_session, players[0], _payload(players[:9], 2))
    event_id, session_id = event.id, event.session_id
    old_fixture_ids = {row.id for row in event.fixtures}
    replacement = _payload(players, 1)
    replacement.name = "Corrected beach day"
    replacement.location_name = "Another beach"
    replacement.slot_minutes = 30
    with pytest.raises(PermissionError):
        await service.update_tournament(db_session, event_id, players[1], replacement)
    updated = await service.update_tournament(db_session, event_id, players[0], replacement)
    assert (updated.id, updated.session_id) == (event_id, session_id)
    assert updated.name == "Corrected beach day"
    assert len(updated.teams) == 5
    assert len(updated.fixtures) == 10
    assert not old_fixture_ids.intersection(row.id for row in updated.fixtures)
    assert (await db_session.scalar(select(func.count(Match.id)))) == 0
    assert (await db_session.get(Session, session_id)).name == updated.name
    await service.start_tournament(db_session, event_id, players[0])
    with pytest.raises(service.TournamentConflict, match="before"):
        await service.update_tournament(db_session, event_id, players[0], replacement)


@pytest.mark.asyncio
async def test_setup_rebuild_always_advances_snapshot_version(db_session):
    players = await _players(db_session, 9)
    payload = _payload(players)
    event = await service.create_tournament(db_session, players[0], payload)
    event.updated_at = utcnow() + timedelta(minutes=1)
    await db_session.commit()
    previous_version = event.updated_at
    previous_fixture_ids = {row.id for row in event.fixtures}

    event = await service.update_tournament(db_session, event.id, players[0], payload)
    assert event.updated_at > previous_version
    assert previous_fixture_ids.isdisjoint(row.id for row in event.fixtures)

    previous_version = event.updated_at
    payload.name = "Updated beach tournament"
    event = await service.update_tournament(db_session, event.id, players[0], payload)
    assert event.updated_at > previous_version


@pytest.mark.asyncio
async def test_cancel_keeps_a_readable_event_but_prevents_start(db_session):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    with pytest.raises(PermissionError):
        await service.cancel_tournament(db_session, event.id, players[1])
    cancelled = await service.cancel_tournament(db_session, event.id, players[0])
    assert cancelled.state == "CANCELLED"
    assert len(cancelled.teams) == 4
    with pytest.raises(service.TournamentConflict):
        await service.start_tournament(db_session, event.id, players[0])


@pytest.mark.asyncio
@pytest.mark.parametrize("played", [False, True])
async def test_backing_session_is_not_a_pickup_or_subject_to_inactivity_cleanup(
    db_session, played
):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    if played:
        event = await service.start_tournament(db_session, event.id, players[0])
        await service.score_fixture(db_session, event.id, event.fixtures[0].id, players[0], 21, 19)
    event_id, session_id = event.id, event.session_id
    assert await get_open_sessions_for_user(db_session, players[0]) == []
    assert await get_open_sessions_for_user(db_session, players[1]) == []
    await db_session.execute(
        update(Session)
        .where(Session.id == session_id)
        .values(updated_at=utcnow() - timedelta(hours=13))
    )
    await db_session.commit()
    await SessionCleanupService()._process_stale_sessions()
    backing = await db_session.get(Session, session_id, populate_existing=True)
    assert backing is not None and backing.status == SessionStatus.ACTIVE
    reloaded = await service.load_tournament(db_session, event_id)
    assert reloaded.state == ("POOL_PLAY" if played else "READY")


@pytest.mark.asyncio
async def test_exact_pool_ties_require_a_recorded_draw_before_advancement(db_session):
    players = await _players(db_session, 13)
    event = await service.create_tournament(db_session, players[0], _payload(players, 2))
    event = await service.start_tournament(db_session, event.id, players[0])
    pools = {
        pool: sorted([team.id for team in event.teams if team.pool_number == pool])
        for pool in (1, 2)
    }
    for fixture in event.fixtures:
        first, second, third = pools[fixture.pool_number]
        winners = {(first, second): first, (second, third): second, (first, third): third}
        winner = winners[tuple(sorted((fixture.team1_id, fixture.team2_id)))]
        await service.score_fixture(
            db_session,
            event.id,
            fixture.id,
            players[0],
            21 if fixture.team1_id == winner else 19,
            21 if fixture.team2_id == winner else 19,
        )
    event = await service.load_tournament(db_session, event.id)
    assert set(ranking.unresolved_ties_for_event(event)) == {"1", "2"}
    with pytest.raises(service.TournamentConflict, match="tied pool"):
        await service.advance_tournament(db_session, event.id, players[0])
    with pytest.raises(PermissionError):
        await ranking.draw_pool_tie(db_session, event.id, 1, players[1])
    event = await ranking.draw_pool_tie(db_session, event.id, 1, players[0])
    first_draw = list(event.pool_tiebreaks["1"])
    assert len(first_draw) == 2
    assert set(first_draw) < set(pools[1])
    with pytest.raises(service.TournamentConflict, match="no unresolved"):
        await ranking.draw_pool_tie(db_session, event.id, 1, players[0])
    event = await ranking.draw_pool_tie(db_session, event.id, 2, players[0])
    assert ranking.unresolved_ties_for_event(event) == {}
    assert [row.team_id for row in ranking.standings_for_event(event)[1][:2]] == first_draw
    event = await service.advance_tournament(db_session, event.id, players[0])
    assert event.state == "PLAYOFFS"
    assert any(action.action == "POOL_TIE_DRAWN" for action in event.actions)


@pytest.mark.asyncio
async def test_concurrent_create_retries_produce_one_event_and_one_guest(db_session):
    players = await _players(db_session, 8)
    data = _payload([*players, 999], 2).model_dump()
    data["teams"][-1]["player2"] = {"guest_name": "Retry Guest"}
    data["request_id"] = uuid4()
    payload = TeamTournamentCreate.model_validate(data)
    await db_session.commit()

    async def create_once():
        async with AsyncSession(bind=db_session.bind, expire_on_commit=False) as isolated:
            event = await service.create_tournament(isolated, players[0], payload)
            await isolated.commit()
            return event.id

    ids = await asyncio.gather(create_once(), create_once())
    assert ids[0] == ids[1]
    assert await db_session.scalar(select(func.count(TeamTournament.id))) == 1
    assert await db_session.scalar(select(func.count(Session.id))) == 1
    assert (
        await db_session.scalar(
            select(func.count(Player.id)).where(Player.is_placeholder.is_(True))
        )
        == 1
    )


@pytest.mark.asyncio
async def test_existing_court_and_local_calendar_date_are_preserved_for_game_history(db_session):
    players = await _players(db_session, 9)
    db_session.add(Location(id="pilot_area", name="Pilot area"))
    await db_session.flush()
    court = Court(name="North beach courts", location_id="pilot_area")
    db_session.add(court)
    await db_session.flush()
    payload = _payload(players)
    payload.court_id = court.id
    payload.starts_at = datetime.fromisoformat("2026-10-24T23:00:00-07:00")
    event = await service.create_tournament(db_session, players[0], payload)
    backing = await db_session.get(Session, event.session_id)
    assert event.court_id == backing.court_id == court.id
    assert backing.location_id == "pilot_area"
    assert backing.date == "10/24/2026"
    assert backing.start_time == "11:00 PM"


@pytest.mark.asyncio
async def test_public_tournament_serialization_hides_deleted_player_identity(db_session):
    players = await _players(db_session, 9)
    event = await service.create_tournament(db_session, players[0], _payload(players))
    removed = event.teams[0].player1
    removed.deleted_at = utcnow()
    removed.profile_picture_url = "https://example.test/removed-photo.jpg"
    event.director.deleted_at = utcnow()
    await db_session.flush()
    public = service.serialize_tournament(event)
    assert public["teams"][0]["players"][0] == {
        "id": None,
        "name": "Deleted Player",
        "avatar": None,
    }
    assert public["director_player_id"] is None
    assert public["director"]["name"] == "Deleted Player"
    assert any(
        "Deleted Player" in (fixture["team1_label"] or "")
        or "Deleted Player" in (fixture["team2_label"] or "")
        for fixture in public["fixtures"]
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("field_size", range(4, 9))
@pytest.mark.parametrize("court_count", (1, 2, 3))
async def test_each_supported_field_and_area_count_can_complete(
    db_session, field_size, court_count
):
    players = await _players(db_session, field_size * 2 + 1)
    event = await service.create_tournament(db_session, players[0], _payload(players, court_count))
    event = await service.start_tournament(db_session, event.id, players[0])
    for _ in range(3):
        teams = {team.id: team for team in event.teams}
        for fixture in [row for row in event.fixtures if row.status == "SCHEDULED"]:
            first_wins = teams[fixture.team1_id].seed < teams[fixture.team2_id].seed
            event = await service.score_fixture(
                db_session,
                event.id,
                fixture.id,
                players[0],
                21 if first_wins else 19,
                19 if first_wins else 21,
            )
        if any(row.phase == "FINAL" and row.status != "SCHEDULED" for row in event.fixtures):
            break
        if event.state == "POOL_REVIEW":
            event = await service.advance_tournament(db_session, event.id, players[0])
    event = await service.complete_tournament(db_session, event.id, players[0])
    expected = [1, 2] + (
        [3] * (field_size - 2) if field_size <= 5 else [3, 3] + [5] * (field_size - 4)
    )
    assert sorted(team.placement for team in event.teams) == expected
    assert event.state == "COMPLETE"
    assert all(row.status == "PLAYED" for row in event.fixtures)
    assert await db_session.scalar(select(func.count(Match.id))) == len(event.fixtures)


@pytest.mark.asyncio
async def test_create_tournament_without_location(db_session):
    players = await _players(db_session, 9)
    data = _payload(players).model_dump()
    data.pop("location_name")
    data.pop("address", None)
    payload = TeamTournamentCreate.model_validate(data)
    event = await service.create_tournament(db_session, players[0], payload)
    assert event.location_name == ""
    assert service.serialize_tournament(event)["location_name"] == ""
