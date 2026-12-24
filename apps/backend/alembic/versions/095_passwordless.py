"""Isolate browser-bound passwordless challenges from account changes and resets."""

import sqlalchemy as sa
from alembic import op

revision = "095"
down_revision = "094"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("verification_codes", sa.Column("signin_address", sa.String()))
    op.add_column("verification_codes", sa.Column("signin_state", sa.JSON()))
    op.create_index("ix_code_signin_address", "verification_codes", ["signin_address"])


def downgrade():
    op.drop_index("ix_code_signin_address", table_name="verification_codes")
    op.drop_column("verification_codes", "signin_state")
    op.drop_column("verification_codes", "signin_address")
