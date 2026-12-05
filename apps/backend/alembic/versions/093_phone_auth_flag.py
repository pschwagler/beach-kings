"""Pause phone signup and verification until SMS delivery is ready."""

from alembic import op

revision = "093"
down_revision = "092"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        INSERT INTO feature_flags (key, description, enabled, rollout_percent, user_ids, platforms, revision)
        VALUES ('phone_auth', 'Phone signup, sign-in, recovery, and verification codes.',
                false, 100, '[]', '["web","ios","android"]', 1)
        ON CONFLICT (key) DO NOTHING
    """)


def downgrade():
    # Older releases ignore this key. Keep administrator choices and audit history.
    pass
