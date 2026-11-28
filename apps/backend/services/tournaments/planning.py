"""Authoritative format estimates and referee-aware scheduling, without persistence."""

from collections import Counter
from datetime import timedelta

from backend.services.kob.kob_time import GAME_MINUTES, WARMUP_MINUTES
from backend.services.tournaments.competition import assign_pools, build_pool_schedule


def legacy_formats(target=21, cap=23):
    rule = {"kind": "single_set", "targets": [target], "win_by": 2, "cap": cap}
    return {"pool": dict(rule), "playoff": dict(rule)}


def event_formats(event):
    return event.stage_formats or legacy_formats(event.pool_score_target, event.pool_score_cap)


def pool_rule(formats, size):
    return (formats.get("pool_by_size") or {}).get(str(size), formats["pool"])


def all_rules(formats):
    return [formats["pool"], formats["playoff"], *(formats.get("pool_by_size") or {}).values()]


def stage_rule(event, phase, pool_number=None):
    formats = event_formats(event)
    if phase != "POOL":
        return formats["playoff"]
    size = sum(team.pool_number == pool_number for team in event.teams)
    return pool_rule(formats, size)


def start_blockers(formats, team_count=None):
    sizes = (
        sorted({len(pool) for pool in assign_pools(range(1, team_count + 1))})
        if team_count
        else []
    )
    rules = [(f"Pool play ({size}-team pools)", pool_rule(formats, size)) for size in sizes]
    if not sizes:
        rules = [("Pool play", formats["pool"])]
    rules.append(("Playoffs", formats["playoff"]))
    return [
        f"{label} must use a supported format to start. Choose one or two games for pool play and one game for playoffs."
        for label, rule in rules
        if rule["kind"] == "best_of_three" or (label == "Playoffs" and rule["kind"] == "two_sets")
    ]


def game_count(phase, rule):
    return 2 if phase == "POOL" and rule["kind"] == "two_sets" else 1


def game_rule(rule, game_number):
    return {**rule, "kind": "single_set", "targets": [rule["targets"][game_number - 1]]}


def wave_minutes(rule):
    return WARMUP_MINUTES + sum(GAME_MINUTES[target] for target in rule["targets"])


def pool_schedule(team_ids, court_count, refereeing):
    capacity = min(court_count, len(team_ids) // 3) if refereeing else court_count
    return build_pool_schedule(team_ids, capacity)


def assign_referees(fixtures, team_ids, prior=()):
    """Assign a whole idle team per fixture, balancing duties deterministically."""
    counts = Counter(row.referee_team_id for row in prior if row.referee_team_id is not None)
    for wave in sorted({row.wave_number for row in fixtures}):
        rows = sorted(
            (row for row in fixtures if row.wave_number == wave), key=lambda row: row.court_number
        )
        busy = {team for row in rows for team in (row.team1_id, row.team2_id)}
        for row in rows:
            available = [team for team in team_ids if team not in busy]
            if not available:
                raise ValueError("Assign an available nonplaying team to referee each match.")
            selected = min(available, key=lambda team: (counts[team], team_ids.index(team)))
            row.referee_team_id = selected
            busy.add(selected)
            counts[selected] += 1


def preview(team_count, court_count, starts_at, formats, refereeing):
    schedule = pool_schedule(list(range(1, team_count + 1)), court_count, refereeing)
    pool_waves = max(row.wave_number for row in schedule)
    capacity = min(court_count, team_count // 3) if refereeing else court_count
    playoff_waves = 1 if team_count <= 5 else (2 if capacity >= 2 else 3)
    sizes = {
        index: len(pool) for index, pool in enumerate(assign_pools(range(1, team_count + 1)), 1)
    }
    pool_duration = sum(
        max(
            wave_minutes(pool_rule(formats, sizes[row.pool]))
            for row in schedule
            if row.wave_number == wave
        )
        for wave in range(1, pool_waves + 1)
    )
    playoff_duration = playoff_waves * wave_minutes(formats["playoff"])
    return {
        "pool_match_count": len(schedule),
        "pool_wave_count": pool_waves,
        "playoff_wave_count": playoff_waves,
        "total_match_count": len(schedule) + (1 if team_count <= 5 else 3),
        "pool_duration_minutes": pool_duration,
        "playoff_duration_minutes": playoff_duration,
        "expected_ends_at": (
            starts_at + timedelta(minutes=pool_duration + playoff_duration)
        ).isoformat(),
        "start_blockers": start_blockers(formats, team_count),
    }


def scheduled_at(event, fixture):
    if not event.stage_formats:
        minutes = (fixture.wave_number - 1) * event.slot_minutes
    else:
        pool_waves = max(
            (row.wave_number for row in event.fixtures if row.phase == "POOL"), default=0
        )
        durations = {
            wave: max(
                wave_minutes(stage_rule(event, row.phase, row.pool_number))
                for row in event.fixtures
                if row.phase == "POOL" and row.wave_number == wave
            )
            for wave in range(1, pool_waves + 1)
        }
        playoff_minutes = wave_minutes(event.stage_formats["playoff"])
        minutes = sum(
            duration for wave, duration in durations.items() if wave < fixture.wave_number
        )
        minutes += max(0, fixture.wave_number - 1 - pool_waves) * playoff_minutes
    return event.starts_at + timedelta(minutes=minutes)


def fixture_minutes(event, fixture):
    return (
        wave_minutes(stage_rule(event, fixture.phase, fixture.pool_number))
        if event.stage_formats
        else event.slot_minutes
    )
