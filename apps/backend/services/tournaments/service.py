"""Transactional lifecycle for organizer-entered fixed-partner tournaments."""

import secrets
from datetime import timedelta

from sqlalchemy import func, inspect, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.database.models import (
    Court,
    InviteStatus,
    Match,
    Player,
    PlayerInvite,
    Session,
    SessionStatus,
    TeamTournament,
    TeamTournamentAction,
    TeamTournamentFixture,
    TeamTournamentTeam,
)
from backend.services import placeholder_service
from backend.services.players.player_lifecycle import require_active_players
from backend.services.tournaments import games, planning
from backend.services.tournaments.competition import (
    assign_pools,
    validate_single_set,
)
from backend.services.tournaments.ranking import (
    rankings_for_event,
    reconcile_score_correction,
    standings_for_event as standings_for_event,
    unresolved_ties_for_event as unresolved_ties_for_event,
)
from backend.services.tournaments.serialization import serialize_tournament as serialize_tournament
from backend.utils.datetime_utils import utcnow


class TournamentConflict(ValueError):
    """The requested change is incompatible with the current event state."""


_DETAIL_LOAD = (
    selectinload(TeamTournament.director),
    selectinload(TeamTournament.teams).selectinload(TeamTournamentTeam.player1),
    selectinload(TeamTournament.teams).selectinload(TeamTournamentTeam.player2),
    selectinload(TeamTournament.fixtures).selectinload(TeamTournamentFixture.games),
    selectinload(TeamTournament.actions),
)


async def load_tournament(
    session: AsyncSession, tournament_id: int, *, lock: bool = False
) -> TeamTournament:
    query = (
        select(TeamTournament)
        .options(*_DETAIL_LOAD)
        .where(TeamTournament.id == tournament_id)
        .execution_options(populate_existing=True)
    )
    if lock:
        query = query.with_for_update(of=TeamTournament)
    event = (await session.execute(query)).scalar_one_or_none()
    if event is None:
        raise LookupError("Tournament not found.")
    inspect(event).info["tournament_version"] = event.updated_at
    return event


def _require_director(event: TeamTournament, actor_player_id: int) -> None:
    if event.director_player_id != actor_player_id:
        raise PermissionError("Only the tournament organizer can do that.")


def _touch(event: TeamTournament) -> None:
    """Monotonic snapshot version under the event lock, including across workers."""
    now = utcnow()
    state = inspect(event)
    # A flush can expire a server-onupdate timestamp. Reading that attribute here
    # would perform implicit async IO (MissingGreenlet). Keep the locked version
    # separately so result/stat-job flushes cannot make touching the event unsafe.
    previous = state.dict.get("updated_at") or state.info.get("tournament_version")
    version = max(now, previous + timedelta(microseconds=1)) if previous else now
    state.info["tournament_version"] = version
    event.updated_at = version


def _record(event: TeamTournament, actor_player_id: int, action: str, **details: object) -> None:
    _touch(event)
    event.actions.append(
        TeamTournamentAction(actor_player_id=actor_player_id, action=action, details=details)
    )


async def create_tournament(
    session: AsyncSession, director_player_id: int, payload
) -> TeamTournament:
    if payload.request_id is not None:
        # Serialize retries of one logical creation, including concurrent taps.
        # The transaction lock releases on commit/rollback, not after a timer.
        await session.execute(
            select(func.pg_advisory_xact_lock(payload.request_id.int % (2**63 - 1)))
        )
        existing_id = await session.scalar(
            select(TeamTournament.id).where(
                TeamTournament.director_player_id == director_player_id,
                TeamTournament.creation_request_id == str(payload.request_id),
            )
        )
        if existing_id is not None:
            return await load_tournament(session, existing_id)
    return await _save_setup(session, director_player_id, payload)


async def update_tournament(
    session: AsyncSession, tournament_id: int, director_player_id: int, payload
) -> TeamTournament:
    return await _save_setup(session, director_player_id, payload, tournament_id=tournament_id)


async def _save_setup(
    session: AsyncSession, director_player_id: int, payload, *, tournament_id: int | None = None
) -> TeamTournament:
    existing = None
    if tournament_id is not None:
        existing = await load_tournament(session, tournament_id, lock=True)
        _require_director(existing, director_player_id)
        if existing.state != "READY":
            raise TournamentConflict("Setup can only change before the tournament starts.")
    player_ids = [
        player.id
        for team in payload.teams
        for player in (team.player1, team.player2)
        if player.id is not None
    ]
    if len(player_ids) != len(set(player_ids)):
        raise ValueError("A player can appear on only one team.")
    await require_active_players(session, player_ids)
    court = None
    if payload.court_id is not None:
        court = await session.get(Court, payload.court_id)
        if court is None or court.is_active is False:
            raise ValueError(
                "This Court is unavailable. Choose another Court or enter the beach location."
            )

    async def resolve_player(slot) -> int:
        if slot.id is not None:
            return slot.id
        guest = Player(
            full_name=slot.guest_name,
            is_placeholder=True,
            created_by_player_id=director_player_id,
        )
        session.add(guest)
        await session.flush()
        session.add(
            PlayerInvite(
                player_id=guest.id,
                invite_token=secrets.token_urlsafe(32),
                created_by_player_id=director_player_id,
                status=InviteStatus.PENDING.value,
            )
        )
        return guest.id

    resolved_teams = [
        (await resolve_player(team.player1), await resolve_player(team.player2))
        for team in payload.teams
    ]
    court_count = len(payload.court_names)
    refereeing = payload.team_refereeing_enabled
    if refereeing is None:
        refereeing = existing.team_refereeing_enabled if existing is not None else True
    formats = (
        payload.stage_formats.model_dump()
        if payload.stage_formats
        else (
            existing.stage_formats
            if existing is not None and existing.stage_formats
            else planning.legacy_formats(payload.pool_score_target, payload.pool_score_cap)
        )
    )
    if any(
        target not in planning.GAME_MINUTES
        for rule in planning.all_rules(formats)
        for target in rule["targets"]
    ):
        raise ValueError("Choose a supported set target: 7, 11, 15, 21 or 28.")
    pool_schedule = planning.pool_schedule(
        list(range(1, len(payload.teams) + 1)), court_count, refereeing
    )
    estimate = planning.preview(
        len(payload.teams),
        court_count,
        payload.starts_at,
        formats,
        refereeing,
    )
    session_fields = dict(
        date=f"{payload.starts_at.month}/{payload.starts_at.day}/{payload.starts_at.year}",
        name=payload.name,
        status=SessionStatus.ACTIVE,
        created_by=director_player_id,
        start_time=payload.starts_at.strftime("%I:%M %p").lstrip("0"),
        notes=payload.arrival_notes,
        court_id=payload.court_id,
        location_id=court.location_id if court is not None else None,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_ranked=True,
    )
    if existing is None:
        session_row = Session(**session_fields)
        session.add(session_row)
        await session.flush()
    else:
        session_row = await session.get(Session, existing.session_id, with_for_update=True)
        for key, value in session_fields.items():
            setattr(session_row, key, value)
        # No results exist in READY. Rebuild the draft field atomically.
        existing.fixtures.clear()
        await session.flush()
        existing.teams.clear()
        await session.flush()
        existing.pool_tiebreaks = {}
    event_fields = dict(
        name=payload.name,
        director_player_id=director_player_id,
        session_id=session_row.id,
        starts_at=payload.starts_at,
        expected_ends_at=payload.starts_at
        + timedelta(
            minutes=estimate["pool_duration_minutes"] + estimate["playoff_duration_minutes"]
        ),
        location_name=payload.location_name,
        court_id=payload.court_id,
        address=payload.address,
        latitude=payload.latitude,
        longitude=payload.longitude,
        arrival_notes=payload.arrival_notes,
        court_names=payload.court_names,
        pool_score_target=formats["pool"]["targets"][0],
        pool_score_cap=formats["pool"]["cap"],
        slot_minutes=planning.wave_minutes(formats["pool"]),
        stage_formats=formats,
        team_refereeing_enabled=refereeing,
    )
    event = existing or TeamTournament(**event_fields)
    if existing is None:
        event.creation_request_id = (
            str(payload.request_id) if payload.request_id is not None else None
        )
    if existing is not None:
        for key, value in event_fields.items():
            setattr(event, key, value)
        # Saving setup replaces the roster and fixtures even when event fields match.
        _touch(event)
    session.add(event)
    await session.flush()
    pools = assign_pools(list(range(1, len(payload.teams) + 1)))
    pool_by_seed = {
        seed: pool_number for pool_number, pool in enumerate(pools, start=1) for seed in pool
    }
    teams_by_seed: dict[int, TeamTournamentTeam] = {}
    for seed, (player1_id, player2_id) in enumerate(resolved_teams, start=1):
        row = TeamTournamentTeam(
            tournament_id=event.id,
            seed=seed,
            pool_number=pool_by_seed[seed],
            player1_id=player1_id,
            player2_id=player2_id,
        )
        session.add(row)
        teams_by_seed[seed] = row
    await session.flush()
    new_fixtures = []
    for match in pool_schedule:
        rule = planning.pool_rule(formats, len(pools[match.pool - 1]))
        new_fixtures.append(
            TeamTournamentFixture(
                tournament_id=event.id,
                phase="POOL",
                pool_number=match.pool,
                round_number=match.round_number,
                wave_number=match.wave_number,
                court_number=match.court_number,
                team1_id=teams_by_seed[match.team1_id].id,
                team2_id=teams_by_seed[match.team2_id].id,
                games=games.scheduled_games(planning.game_count("POOL", rule)),
            )
        )
    if event.team_refereeing_enabled:
        planning.assign_referees(new_fixtures, [team.id for team in teams_by_seed.values()])
    session.add_all(new_fixtures)
    session.add(
        TeamTournamentAction(
            tournament_id=event.id,
            actor_player_id=director_player_id,
            action="SETUP_UPDATED" if existing is not None else "CREATED",
            details={"team_count": len(payload.teams), "court_count": court_count},
        )
    )
    await session.commit()
    return await load_tournament(session, event.id)


async def cancel_tournament(
    session: AsyncSession, tournament_id: int, actor_player_id: int
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    if event.state != "READY":
        raise TournamentConflict("Only a tournament that has not started can be cancelled.")
    event.state = "CANCELLED"
    backing_session = await session.get(Session, event.session_id, with_for_update=True)
    backing_session.status = SessionStatus.SUBMITTED
    _record(event, actor_player_id, "CANCELLED")
    await session.commit()
    return await load_tournament(session, tournament_id)


async def list_my_tournaments(session: AsyncSession, player_id: int) -> list[TeamTournament]:
    participated = (
        select(TeamTournamentTeam.id)
        .where(
            TeamTournamentTeam.tournament_id == TeamTournament.id,
            or_(
                TeamTournamentTeam.player1_id == player_id,
                TeamTournamentTeam.player2_id == player_id,
            ),
        )
        .exists()
    )
    result = await session.execute(
        select(TeamTournament)
        .options(*_DETAIL_LOAD)
        .where(or_(TeamTournament.director_player_id == player_id, participated))
        .order_by(TeamTournament.starts_at.desc())
    )
    return list(result.scalars().all())


async def start_tournament(
    session: AsyncSession, tournament_id: int, actor_player_id: int
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    if event.state != "READY":
        raise TournamentConflict("This tournament has already started.")
    blockers = planning.start_blockers(planning.event_formats(event), len(event.teams))
    if blockers:
        raise TournamentConflict(" ".join(blockers))
    if event.team_refereeing_enabled and any(
        row.referee_team_id is None for row in event.fixtures
    ):
        raise TournamentConflict(
            "Assign a nonplaying team to referee every match before starting."
        )
    event.state = "POOL_PLAY"
    _record(event, actor_player_id, "STARTED")
    await session.commit()
    return await load_tournament(session, tournament_id)


async def _fixture_for_update(
    session: AsyncSession, tournament_id: int, fixture_id: int
) -> TeamTournamentFixture:
    fixture = (
        await session.execute(
            select(TeamTournamentFixture)
            .where(
                TeamTournamentFixture.id == fixture_id,
                TeamTournamentFixture.tournament_id == tournament_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if fixture is None:
        raise LookupError("Match not found in this tournament.")
    return fixture


def _find_team(event: TeamTournament, team_id: int | None) -> TeamTournamentTeam:
    row = next((team for team in event.teams if team.id == team_id), None)
    if row is None:
        raise ValueError("Team not found in this tournament.")
    return row


def eligible_scorers(event: TeamTournament, fixture: TeamTournamentFixture) -> set[int]:
    team_ids = {fixture.team1_id, fixture.team2_id, fixture.referee_team_id}
    return {event.director_player_id} | {
        player_id
        for team in event.teams
        if team.id in team_ids
        for player_id in (team.player1_id, team.player2_id)
    }


def close_live_score(game) -> None:
    if game.live_score:
        game.live_score = {
            **game.live_score,
            "active": False,
            "controller_hash": None,
            "generation": game.live_score.get("generation", 0) + 1,
            "revision": game.live_score.get("revision", 0) + 1,
            "updated_at": utcnow().isoformat(),
        }


def _check_current_phase(event: TeamTournament, fixture: TeamTournamentFixture) -> None:
    if (fixture.phase == "POOL" and event.state not in ("POOL_PLAY", "POOL_REVIEW")) or (
        fixture.phase != "POOL" and event.state != "PLAYOFFS"
    ):
        raise TournamentConflict("This phase is not accepting scores.")
    if fixture.phase == "SEMIFINAL":
        final = next((row for row in event.fixtures if row.phase == "FINAL"), None)
        if final and (final.status != "SCHEDULED" or any(game.live_score for game in final.games)):
            raise TournamentConflict(
                "Semifinal results are locked once championship scoring starts."
            )
    if fixture.team1_id is None or fixture.team2_id is None:
        raise TournamentConflict("Opponents have not been published yet.")


def _update_pool_review_state(event: TeamTournament) -> None:
    if event.state == "POOL_PLAY" and all(
        fixture.status != "SCHEDULED" for fixture in event.fixtures if fixture.phase == "POOL"
    ):
        event.state = "POOL_REVIEW"


async def score_fixture(
    session: AsyncSession,
    tournament_id: int,
    fixture_id: int,
    actor_player_id: int,
    team1_score: int,
    team2_score: int,
    correction_reason: str | None = None,
    *,
    game_number: int = 1,
    _live_control: bool = False,
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    fixture = await _fixture_for_update(session, tournament_id, fixture_id)
    first = _find_team(event, fixture.team1_id)
    second = _find_team(event, fixture.team2_id)
    participants = eligible_scorers(event, fixture)
    if actor_player_id != event.director_player_id and actor_player_id not in participants:
        raise PermissionError(
            "Only a player in this match, assigned referee or the organizer can enter its score."
        )
    game = games.find_game(fixture, game_number)
    if game.status == "PLAYED" and (game.team1_score, game.team2_score) == (
        team1_score,
        team2_score,
    ):
        return event  # A retried submission never changes the bracket.
    _check_current_phase(event, fixture)
    if game.live_score and game.live_score.get("active") and not _live_control:
        raise TournamentConflict(
            "Take over scorekeeping before submitting this live match's result."
        )
    rules = planning.stage_rule(event, fixture.phase, fixture.pool_number)
    if rules["kind"] != "single_set" and not (
        fixture.phase == "POOL" and rules["kind"] == "two_sets"
    ):
        raise TournamentConflict("This format is available for planning only.")
    rules = planning.game_rule(rules, game_number)
    winner_side = validate_single_set(
        team1_score,
        team2_score,
        target=rules["targets"][0],
        win_by=rules["win_by"],
        cap=rules["cap"],
    )
    if game.status == "FORFEIT":
        raise TournamentConflict(
            "Ask the organizer to review this forfeit before entering a score."
        )
    if game.status == "PLAYED":
        if actor_player_id != event.director_player_id or not correction_reason:
            raise TournamentConflict("Only the organizer can correct a result with a reason.")
        match = await session.get(Match, game.result_match_id, with_for_update=True)
        if match is None:
            raise TournamentConflict("Recorded game is missing; contact support before editing.")
        reconcile_score_correction(event, fixture, game_number, team1_score, team2_score)
        match.team1_score = team1_score
        match.team2_score = team2_score
        match.winner = winner_side
        match.updated_by = actor_player_id
        _record(
            event,
            actor_player_id,
            "SCORE_CORRECTED",
            fixture_id=fixture_id,
            game_number=game_number,
            reason=correction_reason,
        )
    else:
        player_ids = [first.player1_id, first.player2_id, second.player1_id, second.player2_id]
        await require_active_players(session, player_ids)
        has_placeholders = await placeholder_service.check_match_has_placeholders(
            session, player_ids
        )
        match = Match(
            session_id=event.session_id,
            team1_player1_id=first.player1_id,
            team1_player2_id=first.player2_id,
            team2_player1_id=second.player1_id,
            team2_player2_id=second.player2_id,
            team1_score=team1_score,
            team2_score=team2_score,
            winner=winner_side,
            is_public=True,
            ranked_intent=True,
            is_ranked=not has_placeholders,
            created_by=actor_player_id,
        )
        session.add(match)
        await session.flush()
        game.result_match_id = match.id
        game.status = "PLAYED"
        game.scorer_player_id = actor_player_id
        _record(
            event,
            actor_player_id,
            "SCORE_RECORDED",
            fixture_id=fixture_id,
            game_number=game_number,
            game_id=match.id,
            referee_team_id=fixture.referee_team_id,
        )
    game.team1_score = team1_score
    game.team2_score = team2_score
    game.winner_team_id = first.id if winner_side == 1 else second.id
    close_live_score(game)
    games.sync_fixture(fixture)
    _update_pool_review_state(event)
    if fixture.phase == "SEMIFINAL":
        _sync_championship(event, actor_player_id)
    await session.commit()
    return await load_tournament(session, tournament_id)


async def forfeit_fixture(
    session: AsyncSession,
    tournament_id: int,
    fixture_id: int,
    actor_player_id: int,
    winner_team_id: int,
    reason: str,
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    fixture = await _fixture_for_update(session, tournament_id, fixture_id)
    if (
        fixture.status == "FORFEIT"
        and fixture.resolution_note == reason.strip()
        and all(
            game.winner_team_id == winner_team_id
            for game in fixture.games
            if game.status == "FORFEIT"
        )
    ):
        return event
    _check_current_phase(event, fixture)
    if fixture.status != "SCHEDULED":
        raise TournamentConflict("A recorded match cannot be converted to a forfeit.")
    if winner_team_id not in (fixture.team1_id, fixture.team2_id):
        raise ValueError("Choose one of the teams in this match.")
    if not reason.strip():
        raise ValueError("Give a reason so players understand the result.")
    for game in fixture.games:
        if game.status == "SCHEDULED":
            game.status = "FORFEIT"
            game.winner_team_id = winner_team_id
            close_live_score(game)
    fixture.resolution_note = reason.strip()
    played_ids = {game.result_match_id for game in fixture.games if game.status == "PLAYED"}
    if played_ids:
        # A different team may have been assigned for the game now being forfeited.
        recorded = next(
            (
                action.details
                for action in event.actions
                if action.action == "SCORE_RECORDED"
                and action.details.get("game_id") in played_ids
            ),
            {},
        )
        fixture.referee_team_id = recorded.get("referee_team_id", fixture.referee_team_id)
    else:
        fixture.referee_team_id = None
    games.sync_fixture(fixture)
    _record(
        event,
        actor_player_id,
        "FORFEIT",
        fixture_id=fixture_id,
        winner_team_id=winner_team_id,
        reason=reason.strip(),
    )
    _update_pool_review_state(event)
    if fixture.phase == "SEMIFINAL":
        _sync_championship(event, actor_player_id)
    await session.commit()
    return await load_tournament(session, tournament_id)


def _assign_playoff_refs(event, fixtures):
    if event.team_refereeing_enabled:
        planning.assign_referees(
            fixtures,
            [team.id for team in sorted(event.teams, key=lambda team: team.seed)],
            event.fixtures,
        )


def _sync_championship(event: TeamTournament, actor_player_id: int) -> bool:
    """Resolve the championship under the same event lock as the semifinal write."""
    semifinals = sorted(
        (row for row in event.fixtures if row.phase == "SEMIFINAL"),
        key=lambda row: (row.wave_number, row.court_number),
    )
    if len(semifinals) != 2 or any(
        row.status == "SCHEDULED" or row.winner_team_id is None for row in semifinals
    ):
        return False
    finalists = tuple(row.winner_team_id for row in semifinals)
    previous = next((row for row in event.fixtures if row.phase == "FINAL"), None)
    if previous and (previous.team1_id, previous.team2_id) == finalists:
        return True
    final = TeamTournamentFixture(
        phase="FINAL",
        round_number=1,
        wave_number=previous.wave_number if previous else semifinals[-1].wave_number + 1,
        court_number=previous.court_number if previous else 1,
        team1_id=finalists[0],
        team2_id=finalists[1],
        games=games.scheduled_games(1),
    )
    if previous:
        # An open score-entry form for the old opponents must not write to the new matchup.
        if previous.referee_team_id not in finalists:
            final.referee_team_id = previous.referee_team_id
        event.fixtures.remove(previous)
    if final.referee_team_id is None:
        _assign_playoff_refs(event, [final])
    event.fixtures.append(final)
    _record(
        event,
        actor_player_id,
        "FINAL_UPDATED" if previous else "FINAL_PUBLISHED",
        finalists=list(finalists),
    )
    return True


async def advance_tournament(
    session: AsyncSession,
    tournament_id: int,
    actor_player_id: int,
    *,
    expected_matchups: list[tuple[int, int]] | None = None,
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    if event.state == "POOL_REVIEW":
        rankings = rankings_for_event(event)
        if any(pool.playoff_ties for pool in rankings.values()):
            raise TournamentConflict(
                "Resolve the tied pool order in Standings before starting playoffs."
            )
        standings = {pool: ranking.standings for pool, ranking in rankings.items()}
        last_wave = max(fixture.wave_number for fixture in event.fixtures)
        if len(standings) == 1:
            phase = "FINAL"
            pairings = [(standings[1][0].team_id, standings[1][1].team_id)]
        else:
            phase = "SEMIFINAL"
            pairings = [
                (standings[1][0].team_id, standings[2][1].team_id),
                (standings[2][0].team_id, standings[1][1].team_id),
            ]
        if expected_matchups is not None and pairings != expected_matchups:
            raise TournamentConflict("Pool standings changed. Review the updated playoff bracket.")
        opening = [
            TeamTournamentFixture(
                phase=phase,
                round_number=1,
                wave_number=last_wave + 1 + (index if len(event.court_names) == 1 else 0),
                court_number=1 if len(event.court_names) == 1 else index + 1,
                team1_id=team1_id,
                team2_id=team2_id,
                games=games.scheduled_games(1),
            )
            for index, (team1_id, team2_id) in enumerate(pairings)
        ]
        _assign_playoff_refs(event, opening)
        event.fixtures.extend(opening)
        event.state = "PLAYOFFS"
        _record(event, actor_player_id, "PLAYOFFS_PUBLISHED")
    elif event.state == "PLAYOFFS":
        if expected_matchups is not None:
            opening = [row for row in event.fixtures if row.phase == "SEMIFINAL"]
            if not opening:
                opening = [row for row in event.fixtures if row.phase == "FINAL"]
            opening.sort(key=lambda row: (row.wave_number, row.court_number))
            if [(row.team1_id, row.team2_id) for row in opening] != expected_matchups:
                raise TournamentConflict("Playoffs already started with a different bracket.")
            return event
        if any(row.phase == "FINAL" for row in event.fixtures):
            return event
        if not _sync_championship(event, actor_player_id):
            raise TournamentConflict("Both semifinals need results before the championship.")
    else:
        raise TournamentConflict("This tournament is not ready to advance.")
    await session.commit()
    return await load_tournament(session, tournament_id)


async def complete_tournament(
    session: AsyncSession, tournament_id: int, actor_player_id: int
) -> TeamTournament:
    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    if event.state != "PLAYOFFS":
        raise TournamentConflict("This tournament is not ready to complete.")
    final = next((fixture for fixture in event.fixtures if fixture.phase == "FINAL"), None)
    if final is None or final.status == "SCHEDULED":
        raise TournamentConflict(
            "Record or resolve the championship before completing the tournament."
        )
    by_id = {team.id: team for team in event.teams}
    by_id[final.winner_team_id].placement = 1
    by_id[
        final.team2_id if final.winner_team_id == final.team1_id else final.team1_id
    ].placement = 2
    semifinals = [fixture for fixture in event.fixtures if fixture.phase == "SEMIFINAL"]
    if semifinals:
        for semifinal in semifinals:
            loser_id = (
                semifinal.team2_id
                if semifinal.winner_team_id == semifinal.team1_id
                else semifinal.team1_id
            )
            by_id[loser_id].placement = 3
        for team in event.teams:
            if team.placement is None:
                team.placement = 5
    else:
        for team in event.teams:
            if team.placement is None:
                team.placement = 3
    event.state = "COMPLETE"
    session_row = await session.get(Session, event.session_id, with_for_update=True)
    session_row.status = SessionStatus.SUBMITTED
    session_row.updated_by = actor_player_id
    from backend.services.stats.stats_queue import get_stats_queue

    job_id = await get_stats_queue().stage_calculation(session, "global", None)
    _record(event, actor_player_id, "COMPLETED", global_job_id=job_id)
    await session.commit()
    return await load_tournament(session, tournament_id)
