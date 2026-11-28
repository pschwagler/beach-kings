"""Tournament stage planning, referee duties and provisional live scores.

Revision ID: 088
Revises: 087
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "088"
down_revision = "087"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "team_tournaments", sa.Column("stage_formats", postgresql.JSONB(), nullable=True)
    )
    # Existing published schedules retain their original rules and no work duties.
    op.add_column(
        "team_tournaments",
        sa.Column(
            "team_refereeing_enabled", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        "team_tournament_fixtures",
        sa.Column(
            "referee_team_id",
            sa.Integer(),
            sa.ForeignKey("team_tournament_teams.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "team_tournament_fixtures", sa.Column("live_score", postgresql.JSONB(), nullable=True)
    )


def downgrade():
    op.drop_column("team_tournament_fixtures", "live_score")
    op.drop_column("team_tournament_fixtures", "referee_team_id")
    op.drop_column("team_tournaments", "team_refereeing_enabled")
    op.drop_column("team_tournaments", "stage_formats")
