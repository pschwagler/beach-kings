"""Seed the fixed-partner pilot on the existing runtime flag platform.

Revision ID: 091
Revises: 090
"""

from alembic import op

revision = "091"
down_revision = "090"
branch_labels = None
depends_on = None


def upgrade():
    # Flag targeting uses account IDs. A missing, guest or deleted player cannot grant access.
    op.execute("""
        WITH pilot AS (
            SELECT u.id FROM players p JOIN users u ON u.id = p.user_id
            WHERE p.id = 1 AND NOT p.is_placeholder AND p.deleted_at IS NULL AND u.deleted_at IS NULL
        )
        INSERT INTO feature_flags
            (key, description, enabled, rollout_percent, user_ids, platforms, revision)
        SELECT 'tournaments', 'Tournament hub and fixed-partner tournament management.',
               EXISTS (SELECT 1 FROM pilot), 0,
               COALESCE((SELECT json_agg(id) FROM pilot), '[]'::json),
               '["web","ios","android"]'::json, 1
        ON CONFLICT (key) DO NOTHING
    """)


def downgrade():
    # Keep administrator-owned rollout settings and their audit history through a rollback.
    pass
