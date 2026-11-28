"""Transactional playoff publication, semifinal corrections and rollout compatibility."""

import asyncio
import importlib

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker

from backend.services.tournaments import live, ranking, service
from backend.tests.test_team_tournament_service import _payload, _players
from backend.tests.test_tournament_planning_live import _write


async def start_semifinals(db):
    players = await _players(db, 17)
    director = players[0]
    event = await service.create_tournament(db, director, _payload(players))
    event = await service.start_tournament(db, event.id, director)
    for fixture in event.fixtures:
        await service.score_fixture(db, event.id, fixture.id, director, 21, 19)
    event = await service.load_tournament(db, event.id)
    for pool in list(ranking.unresolved_ties_for_event(event)):
        event = await ranking.draw_pool_tie(db, event.id, int(pool), director)
    standings = ranking.standings_for_event(event)
    expected = [
        (standings[1][0].team_id, standings[2][1].team_id),
        (standings[2][0].team_id, standings[1][1].team_id),
    ]
    with pytest.raises(service.TournamentConflict, match="standings changed"):
        await service.advance_tournament(db, event.id, director, expected_matchups=expected[::-1])
    event = await service.advance_tournament(db, event.id, director, expected_matchups=expected)
    repeat = await service.advance_tournament(db, event.id, director, expected_matchups=expected)
    assert len([row for row in repeat.fixtures if row.phase == "SEMIFINAL"]) == 2
    with pytest.raises(service.TournamentConflict, match="different bracket"):
        await service.advance_tournament(db, event.id, director, expected_matchups=expected[::-1])
    return (
        director,
        event,
        sorted(
            (row for row in event.fixtures if row.phase == "SEMIFINAL"),
            key=lambda row: (row.wave_number, row.court_number),
        ),
    )


def final_fixture(event):
    (final,) = (row for row in event.fixtures if row.phase == "FINAL")
    assert len(final.games) == 1
    assert final.referee_team_id not in (None, final.team1_id, final.team2_id)
    return final


@pytest.mark.asyncio
@pytest.mark.parametrize("last_result", ["live", "forfeit"])
async def test_last_semifinal_retries_and_pregame_corrections(db_session, last_result):
    director, event, (first, second) = await start_semifinals(db_session)
    event_id = event.id
    event = await service.score_fixture(db_session, event_id, first.id, director, 21, 17)
    assert all(row.phase != "FINAL" for row in event.fixtures)
    if last_result == "live":
        control = await live.claim(db_session, event_id, second.id, director, "semifinal-referee")
        finish = _write(control, scores=(21, 15))
        for _ in range(2):
            event = await live.write(db_session, event_id, second.id, director, finish, "finish")
    else:
        for _ in range(2):
            event = await service.forfeit_fixture(
                db_session, event_id, second.id, director, second.team1_id, "Opponent withdrew"
            )
    original = final_fixture(event)
    assert (original.team1_id, original.team2_id) == (first.team1_id, second.team1_id)
    event = await service.score_fixture(
        db_session, event_id, first.id, director, 21, 18, "Scoresheet"
    )
    assert final_fixture(event).id == original.id
    event = await service.score_fixture(
        db_session, event_id, first.id, director, 18, 21, "Wrong winner"
    )
    replacement = final_fixture(event)
    assert (replacement.team1_id, replacement.team2_id) == (first.team2_id, second.team1_id)
    assert replacement.wave_number == original.wave_number
    assert replacement.id != original.id
    with pytest.raises(LookupError):
        await service.score_fixture(db_session, event_id, original.id, director, 21, 14)
    control = await live.claim(db_session, event_id, replacement.id, director, "final-board")
    await live.write(db_session, event_id, replacement.id, director, _write(control), "release")
    with pytest.raises(service.TournamentConflict, match="championship scoring starts"):
        await service.score_fixture(
            db_session, event_id, first.id, director, 21, 18, "Wrong winner"
        )
    assert len([a for a in event.actions if a.action == "FINAL_PUBLISHED"]) == 1


@pytest.mark.asyncio
async def test_concurrent_semifinal_scores_and_legacy_championship_backfill(
    db_session, monkeypatch
):
    director, event, semifinals = await start_semifinals(db_session)
    event_id = event.id
    await db_session.commit()  # Close the organizer request before opening two scorer sessions.
    sessions = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async def submit(fixture_id):
        async with sessions() as session:
            await service.score_fixture(session, event_id, fixture_id, director, 21, 17)

    await asyncio.gather(*(submit(row.id) for row in semifinals))
    event = await service.load_tournament(db_session, event_id)
    final = final_fixture(event)
    expected = (final.wave_number, final.team1_id, final.team2_id, final.referee_team_id)
    assert len([a for a in event.actions if a.action == "FINAL_PUBLISHED"]) == 1
    # Recreate the pre-upgrade state where both winners were waiting on the director.
    event.fixtures.remove(final)
    await db_session.commit()

    migration = importlib.import_module(
        "backend.alembic.versions.090_schedule_ready_championships"
    )

    def upgrade(session):
        monkeypatch.setattr(migration.op, "execute", lambda sql: session.execute(text(sql)))
        migration.upgrade()

    await db_session.run_sync(upgrade)
    await db_session.run_sync(upgrade)
    event = await service.load_tournament(db_session, event_id)
    final = final_fixture(event)
    assert (final.wave_number, final.team1_id, final.team2_id, final.referee_team_id) == expected
