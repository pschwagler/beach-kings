"""Keep one pending invite per placeholder and retain all completed claims."""

import sqlalchemy as sa
from alembic import op

revision = "092"
down_revision = "091"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "idx_player_invites_pending_player",
        "player_invites",
        ["player_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.drop_constraint("uq_player_invites_player", "player_invites", type_="unique")
    op.drop_index("idx_player_invites_player", table_name="player_invites")


def downgrade():
    # Reinstating the old constraint will fail atomically if any player has
    # claimed multiple invites. Preserve their claim history in that case.
    op.create_unique_constraint("uq_player_invites_player", "player_invites", ["player_id"])
    op.create_index("idx_player_invites_player", "player_invites", ["player_id"], unique=True)
    op.drop_index("idx_player_invites_pending_player", table_name="player_invites")
