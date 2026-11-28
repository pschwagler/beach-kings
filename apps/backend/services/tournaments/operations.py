"""Focused organizer operations that preserve roster identities and played results."""

from datetime import datetime, timedelta

from backend.database.models import Session, TeamTournamentFixture
from backend.services.tournaments import games, planning, service


async def update_notes(db, tournament_id, actor_id, notes):
    event = await service.load_tournament(db, tournament_id, lock=True)
    service._require_director(event, actor_id)
    event.arrival_notes = notes.strip() if notes else None
    backing = await db.get(Session, event.session_id, with_for_update=True)
    backing.notes = event.arrival_notes
    service._record(event, actor_id, "NOTES_UPDATED")
    await db.commit()
    return await service.load_tournament(db, tournament_id)


async def seed_teams(db, tournament_id, actor_id, team_ids):
    event = await service.load_tournament(db, tournament_id, lock=True)
    service._require_director(event, actor_id)
    if event.state != "READY":
        raise service.TournamentConflict("Seeding can only change before the tournament starts.")
    if len(team_ids) != len(event.teams) or set(team_ids) != {team.id for team in event.teams}:
        raise ValueError("Include every tournament team exactly once.")
    if team_ids == [team.id for team in sorted(event.teams, key=lambda team: team.seed)]:
        return event  # Repeated Save does not churn fixture identities.
    by_id = {team.id: team for team in event.teams}
    # Avoid transient collisions against the unique (tournament, seed) constraint.
    for index, team in enumerate(event.teams):
        team.seed = 100 + index
    event.fixtures.clear()
    await db.flush()
    from backend.services.tournaments.competition import assign_pools

    pool_by_id = {
        team_id: pool for pool, ids in enumerate(assign_pools(team_ids), 1) for team_id in ids
    }
    for index, team_id in enumerate(team_ids, 1):
        by_id[team_id].seed = index
        by_id[team_id].pool_number = pool_by_id[team_id]
    await db.flush()
    schedule = planning.pool_schedule(
        team_ids, len(event.court_names), event.team_refereeing_enabled
    )
    formats = planning.event_formats(event)
    pool_sizes = {
        pool_number: len(ids) for pool_number, ids in enumerate(assign_pools(team_ids), 1)
    }
    fixtures = [
        TeamTournamentFixture(
            tournament_id=event.id,
            phase="POOL",
            pool_number=row.pool,
            round_number=row.round_number,
            wave_number=row.wave_number,
            court_number=row.court_number,
            team1_id=row.team1_id,
            team2_id=row.team2_id,
            games=games.scheduled_games(
                planning.game_count("POOL", planning.pool_rule(formats, pool_sizes[row.pool]))
            ),
        )
        for row in schedule
    ]
    if event.team_refereeing_enabled:
        planning.assign_referees(fixtures, team_ids)
    event.fixtures.extend(fixtures)
    event.pool_tiebreaks = {}
    if event.stage_formats:
        estimate = planning.preview(
            len(team_ids),
            len(event.court_names),
            event.starts_at,
            event.stage_formats,
            event.team_refereeing_enabled,
        )
        event.expected_ends_at = datetime.fromisoformat(estimate["expected_ends_at"])
    else:
        playoff_waves = 1 if len(team_ids) <= 5 else (2 if len(event.court_names) > 1 else 3)
        event.expected_ends_at = event.starts_at + timedelta(
            minutes=(max(row.wave_number for row in schedule) + playoff_waves) * event.slot_minutes
        )
    service._record(event, actor_id, "TEAMS_SEEDED", team_ids=team_ids)
    await db.commit()
    return await service.load_tournament(db, tournament_id)


async def reassign_referee(db, tournament_id, fixture_id, actor_id, referee_team_id):
    event = await service.load_tournament(db, tournament_id, lock=True)
    service._require_director(event, actor_id)
    if not event.team_refereeing_enabled or event.state in ("COMPLETE", "CANCELLED"):
        raise service.TournamentConflict(
            "Team referee assignments are not enabled for this tournament."
        )
    fixture = await service._fixture_for_update(db, tournament_id, fixture_id)
    if fixture.status != "SCHEDULED":
        raise service.TournamentConflict("A completed match's referee assignment cannot change.")
    service._find_team(event, referee_team_id)
    busy = {
        team_id
        for row in event.fixtures
        if row.wave_number == fixture.wave_number and row.status != "FORFEIT"
        for team_id in (
            row.team1_id,
            row.team2_id,
            row.referee_team_id if row.id != fixture_id else None,
        )
    }
    if referee_team_id in busy:
        raise service.TournamentConflict(
            "That team is playing or refereeing another match at this time."
        )
    fixture.referee_team_id = referee_team_id
    eligible = service.eligible_scorers(event, fixture)
    for game in fixture.games:
        live = game.live_score
        if live and live.get("active") and live.get("scorer_player_id") not in eligible:
            service.close_live_score(game)
    games.sync_fixture(fixture)
    service._record(
        event, actor_id, "REFEREE_ASSIGNED", fixture_id=fixture_id, referee_team_id=referee_team_id
    )
    await db.commit()
    return await service.load_tournament(db, tournament_id)
