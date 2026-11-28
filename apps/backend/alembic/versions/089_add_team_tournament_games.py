"""Store independently scored games within scheduled team tournament fixtures.

Revision ID: 089
Revises: 088
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "089"
down_revision = "088"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "team_tournament_games",
        sa.Column(
            "fixture_id",
            sa.Integer(),
            sa.ForeignKey("team_tournament_fixtures.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("game_number", sa.Integer(), primary_key=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="SCHEDULED"),
        sa.Column("team1_score", sa.Integer(), nullable=True),
        sa.Column("team2_score", sa.Integer(), nullable=True),
        sa.Column("winner_team_id", sa.Integer(), sa.ForeignKey("team_tournament_teams.id")),
        sa.Column("result_match_id", sa.Integer(), sa.ForeignKey("matches.id"), unique=True),
        sa.Column(
            "scorer_player_id", sa.Integer(), sa.ForeignKey("players.id", ondelete="SET NULL")
        ),
        sa.Column("live_score", postgresql.JSONB(), nullable=True),
        sa.CheckConstraint("game_number IN (1, 2)", name="ck_team_tournament_game_number"),
        sa.CheckConstraint(
            "status IN ('SCHEDULED', 'PLAYED', 'FORFEIT')", name="ck_team_tournament_game_status"
        ),
    )
    op.execute("""
        INSERT INTO team_tournament_games (
            fixture_id, game_number, status, team1_score, team2_score, winner_team_id,
            result_match_id, scorer_player_id, live_score
        )
        SELECT f.id, 1, f.status, f.team1_score, f.team2_score, f.winner_team_id,
               f.result_match_id, m.created_by, f.live_score
        FROM team_tournament_fixtures f
        LEFT JOIN matches m ON m.id = f.result_match_id
    """)
    op.execute("""
        WITH pool_sizes AS (
            SELECT tournament_id, pool_number, CAST(COUNT(*) AS text) AS size
            FROM team_tournament_teams
            GROUP BY tournament_id, pool_number
        )
        INSERT INTO team_tournament_games (fixture_id, game_number)
        SELECT f.id, 2
        FROM team_tournament_fixtures f
        JOIN team_tournaments t ON t.id = f.tournament_id
        JOIN pool_sizes p ON p.tournament_id = f.tournament_id AND p.pool_number = f.pool_number
        WHERE f.phase = 'POOL' AND t.state IN ('READY', 'CANCELLED')
          AND COALESCE(
              t.stage_formats -> 'pool_by_size' -> p.size ->> 'kind',
              t.stage_formats -> 'pool' ->> 'kind'
          ) = 'two_sets'
    """)


def downgrade():
    # Tournament writes lock the event before editing its games.
    op.execute("LOCK TABLE team_tournaments IN EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM team_tournament_games game2
                JOIN team_tournament_fixtures fixture ON fixture.id = game2.fixture_id
                JOIN team_tournaments event ON event.id = fixture.tournament_id
                LEFT JOIN team_tournament_games game1
                    ON game1.fixture_id = fixture.id AND game1.game_number = 1
                WHERE game2.game_number = 2
                  AND (
                      event.state NOT IN ('READY', 'CANCELLED')
                      OR game1.game_number IS NULL
                      OR game1.status <> 'SCHEDULED'
                      OR game1.live_score IS NOT NULL
                      OR game2.status <> 'SCHEDULED'
                      OR game2.live_score IS NOT NULL
                  )
            ) THEN
                RAISE EXCEPTION 'Cannot downgrade with started or scored two-game tournament fixtures';
            END IF;
        END $$
    """)
    op.drop_table("team_tournament_games")
