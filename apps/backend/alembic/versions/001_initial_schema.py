"""Create the fixed baseline for the incremental migration chain."""

from pathlib import Path

from alembic import op

revision = "001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The old live-metadata baseline could pre-create objects from later
    # revisions. Databases already at 001 or later skip this frozen baseline.
    schema = Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    for statement in schema.split(";"):
        if statement.strip():
            op.execute(statement)


def downgrade() -> None:
    op.execute("""
        DROP TABLE IF EXISTS
            courts, elo_history, feedback, friends, league_configs, league_members,
            league_messages, league_requests, leagues, locations, matches,
            opponent_stats, opponent_stats_season, partnership_stats,
            partnership_stats_season, password_reset_tokens, player_season_stats,
            players, refresh_tokens, seasons, sessions, settings, signup_events,
            signup_players, signups, stats_calculation_jobs, users,
            verification_codes, weekly_schedules
        """)
    op.execute("""
        DROP TYPE IF EXISTS sessionstatus, opensignupsmode, signupeventtype,
            statscalculationjobstatus
        """)
