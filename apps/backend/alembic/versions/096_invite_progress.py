"""First observed invite milestones, with no recipient or device identifiers."""

import sqlalchemy as sa
from alembic import op

revision = "096"
down_revision = "095"
branch_labels = None
depends_on = None

columns = ("opened_at", "auth_started_at", "authenticated_at", "email_verified_at")


def upgrade():
    for name in columns:
        op.add_column("player_invites", sa.Column(name, sa.DateTime(timezone=True)))
    op.add_column("player_invites", sa.Column("opened_on", sa.String(8)))


def downgrade():
    for name in (*columns, "opened_on"):
        op.drop_column("player_invites", name)
