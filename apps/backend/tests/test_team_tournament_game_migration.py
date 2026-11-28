"""Verify the two-game downgrade guard against the actual migration schema."""

import importlib
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError


def _migration(revision):
    return importlib.import_module(f"backend.alembic.versions.{revision}")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("event_state", "game1_status", "game1_live", "can_downgrade"),
    [
        ("READY", "SCHEDULED", False, True),
        ("POOL_PLAY", "SCHEDULED", False, False),
        ("READY", "PLAYED", False, False),
        ("READY", "FORFEIT", False, False),
        ("READY", "SCHEDULED", True, False),
    ],
)
async def test_two_game_fixture_downgrade(
    test_engine, event_state, game1_status, game1_live, can_downgrade
):
    schema = f"tournament_migration_{uuid4().hex}"

    def verify(connection):
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
        for table in ("players", "sessions", "courts"):
            connection.execute(text(f"CREATE TABLE {table} (id integer PRIMARY KEY)"))
        connection.execute(
            text("CREATE TABLE matches (id integer PRIMARY KEY, created_by integer)")
        )
        connection.execute(text("INSERT INTO players SELECT generate_series(1, 8)"))
        connection.execute(text("INSERT INTO sessions VALUES (1)"))

        with Operations.context(MigrationContext.configure(connection)):
            _migration("087_add_fixed_team_tournaments").upgrade()
            _migration("088_tournament_planning_and_live").upgrade()
            connection.execute(
                text("""
                INSERT INTO team_tournaments (
                    id, name, director_player_id, session_id, starts_at, expected_ends_at,
                    location_name, court_names, stage_formats
                ) VALUES (
                    1, 'Tournament', 1, 1, now(), now(), 'Beach', '["Court 1"]',
                    '{"pool": {"kind": "two_sets"}}'
                )
            """)
            )
            connection.execute(
                text("""
                INSERT INTO team_tournament_teams (
                    id, tournament_id, seed, pool_number, player1_id, player2_id
                ) SELECT seed, 1, seed, 1, 2 * seed - 1, 2 * seed
                  FROM generate_series(1, 4) seed
            """)
            )
            connection.execute(
                text("""
                INSERT INTO team_tournament_fixtures (
                    id, tournament_id, phase, pool_number, round_number, wave_number, court_number,
                    team1_id, team2_id
                ) VALUES (1, 1, 'POOL', 1, 1, 1, 1, 1, 2)
            """)
            )
            migration = _migration("089_add_team_tournament_games")
            migration.upgrade()
            connection.execute(
                text("UPDATE team_tournaments SET state = :state WHERE id = 1"),
                {"state": event_state},
            )
            connection.execute(
                text("""
                UPDATE team_tournament_games
                SET status = :status,
                    live_score = CASE WHEN :live THEN '{"active": true}'::jsonb END
                WHERE fixture_id = 1 AND game_number = 1
            """),
                {"status": game1_status, "live": game1_live},
            )

            if can_downgrade:
                migration.downgrade()
                migration.upgrade()
            else:
                with pytest.raises(DBAPIError, match="Cannot downgrade"):
                    with connection.begin_nested():
                        migration.downgrade()

            assert connection.execute(
                text("""
                SELECT game_number, status, live_score IS NOT NULL
                FROM team_tournament_games
                WHERE fixture_id = 1 ORDER BY game_number
            """)
            ).all() == [(1, game1_status, game1_live), (2, "SCHEDULED", False)]

    async with test_engine.connect() as connection:
        # The isolated schema rolls back when the connection closes.
        await connection.run_sync(verify)
