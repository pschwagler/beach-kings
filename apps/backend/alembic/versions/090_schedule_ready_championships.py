"""Schedule championships already waiting on two semifinal results.

Revision ID: 090
Revises: 089
"""

from alembic import op

revision = "090"
down_revision = "089"
branch_labels = None
depends_on = None


def upgrade():
    # Tournament writes acquire a row lock on this table before modifying fixtures.
    op.execute("LOCK TABLE team_tournaments IN EXCLUSIVE MODE")
    op.execute("""
        WITH ready AS (
            SELECT t.id, t.team_refereeing_enabled, max(s.wave_number) + 1 AS wave,
                   array_agg(s.winner_team_id ORDER BY s.wave_number, s.court_number) AS winners
            FROM team_tournaments t
            JOIN team_tournament_fixtures s ON s.tournament_id = t.id AND s.phase = 'SEMIFINAL'
            WHERE t.state = 'PLAYOFFS' AND NOT EXISTS (
                SELECT 1 FROM team_tournament_fixtures f
                WHERE f.tournament_id = t.id AND f.phase = 'FINAL'
            )
            GROUP BY t.id
            HAVING count(*) = 2 AND count(s.winner_team_id) = 2
               AND bool_and(s.status <> 'SCHEDULED')
        ), finals AS (
            INSERT INTO team_tournament_fixtures (
                tournament_id, phase, round_number, wave_number, court_number,
                team1_id, team2_id, referee_team_id
            )
            SELECT r.id, 'FINAL', 1, r.wave, 1, r.winners[1], r.winners[2],
                   CASE WHEN r.team_refereeing_enabled THEN (
                       SELECT tm.id FROM team_tournament_teams tm
                       LEFT JOIN team_tournament_fixtures prior
                         ON prior.tournament_id = tm.tournament_id AND prior.referee_team_id = tm.id
                       WHERE tm.tournament_id = r.id AND tm.id <> ALL(r.winners)
                       GROUP BY tm.id, tm.seed ORDER BY count(prior.id), tm.seed LIMIT 1
                   ) END
            FROM ready r RETURNING id, tournament_id
        ), games AS (
            INSERT INTO team_tournament_games (fixture_id, game_number)
            SELECT id, 1 FROM finals
        ), actions AS (
            INSERT INTO team_tournament_actions (tournament_id, action, details)
            SELECT tournament_id, 'FINAL_PUBLISHED', '{}'::jsonb FROM finals
        )
        UPDATE team_tournaments t SET updated_at = greatest(now(), t.updated_at + interval '1 microsecond')
        FROM finals f WHERE t.id = f.tournament_id
    """)


def downgrade():
    # These are ordinary playable fixtures that may already contain real results.
    pass
