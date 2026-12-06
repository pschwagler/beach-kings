"""Bind email-link verification codes to the existing account."""

import sqlalchemy as sa
from alembic import op

revision = "094"
down_revision = "093"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "verification_codes", sa.Column("email_link_user_id", sa.Integer(), nullable=True)
    )
    op.add_column(
        "verification_codes", sa.Column("email_link_address", sa.String(), nullable=True)
    )
    op.create_foreign_key(
        "fk_verification_codes_email_link_user",
        "verification_codes",
        "users",
        ["email_link_user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "idx_verification_codes_email_link_user", "verification_codes", ["email_link_user_id"]
    )


def downgrade():
    # Keep pending codes scoped to their account after an application rollback.
    # A schema downgrade would discard their destinations and account bindings.
    raise RuntimeError("Email-link codes must be retired before removing their account binding.")
