"""Add fixed-partner tournaments without changing existing KOB records.

Revision ID: 087
Revises: 086
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB


revision = "087"
down_revision = "086"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "team_tournaments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("director_player_id", sa.Integer(), sa.ForeignKey("players.id"), nullable=False),
        sa.Column("creation_request_id", sa.String(36)),
        sa.Column(
            "session_id", sa.Integer(), sa.ForeignKey("sessions.id"), nullable=False, unique=True
        ),
        sa.Column("state", sa.String(20), nullable=False, server_default="READY"),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expected_ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("location_name", sa.String(160), nullable=False),
        sa.Column("court_id", sa.Integer(), sa.ForeignKey("courts.id", ondelete="SET NULL")),
        sa.Column("address", sa.String(300)),
        sa.Column("latitude", sa.Float()),
        sa.Column("longitude", sa.Float()),
        sa.Column("arrival_notes", sa.Text()),
        sa.Column("court_names", JSONB(), nullable=False),
        sa.Column("pool_score_target", sa.Integer(), nullable=False, server_default="21"),
        sa.Column("pool_score_cap", sa.Integer()),
        sa.Column("slot_minutes", sa.Integer(), nullable=False, server_default="40"),
        sa.Column("pool_tiebreaks", JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "state IN ('READY', 'POOL_PLAY', 'POOL_REVIEW', 'PLAYOFFS', 'COMPLETE', 'CANCELLED')",
            name="ck_team_tournaments_state",
        ),
        sa.CheckConstraint(
            "slot_minutes BETWEEN 15 AND 120", name="ck_team_tournaments_slot_minutes"
        ),
        sa.UniqueConstraint(
            "director_player_id", "creation_request_id", name="uq_team_tournament_creation_request"
        ),
    )
    op.create_index("idx_team_tournaments_director", "team_tournaments", ["director_player_id"])
    op.create_index("idx_team_tournaments_starts_at", "team_tournaments", ["starts_at"])

    op.create_table(
        "team_tournament_teams",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tournament_id",
            sa.Integer(),
            sa.ForeignKey("team_tournaments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("pool_number", sa.Integer(), nullable=False),
        sa.Column("player1_id", sa.Integer(), sa.ForeignKey("players.id"), nullable=False),
        sa.Column("player2_id", sa.Integer(), sa.ForeignKey("players.id"), nullable=False),
        sa.Column("placement", sa.Integer()),
        sa.UniqueConstraint("tournament_id", "seed", name="uq_team_tournament_seed"),
        sa.UniqueConstraint("tournament_id", "player1_id", name="uq_team_tournament_player1"),
        sa.UniqueConstraint("tournament_id", "player2_id", name="uq_team_tournament_player2"),
        sa.CheckConstraint("player1_id <> player2_id", name="ck_team_tournament_distinct_players"),
    )
    op.create_index(
        "idx_team_tournament_teams_tournament", "team_tournament_teams", ["tournament_id"]
    )

    op.create_table(
        "team_tournament_fixtures",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tournament_id",
            sa.Integer(),
            sa.ForeignKey("team_tournaments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("phase", sa.String(12), nullable=False),
        sa.Column("pool_number", sa.Integer()),
        sa.Column("round_number", sa.Integer(), nullable=False),
        sa.Column("wave_number", sa.Integer(), nullable=False),
        sa.Column("court_number", sa.Integer(), nullable=False),
        sa.Column("team1_id", sa.Integer(), sa.ForeignKey("team_tournament_teams.id")),
        sa.Column("team2_id", sa.Integer(), sa.ForeignKey("team_tournament_teams.id")),
        sa.Column("winner_team_id", sa.Integer(), sa.ForeignKey("team_tournament_teams.id")),
        sa.Column("result_match_id", sa.Integer(), sa.ForeignKey("matches.id"), unique=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="SCHEDULED"),
        sa.Column("team1_score", sa.Integer()),
        sa.Column("team2_score", sa.Integer()),
        sa.Column("resolution_note", sa.String(300)),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "phase IN ('POOL', 'SEMIFINAL', 'FINAL')", name="ck_team_tournament_fixture_phase"
        ),
        sa.CheckConstraint(
            "status IN ('SCHEDULED', 'PLAYED', 'FORFEIT')",
            name="ck_team_tournament_fixture_status",
        ),
        sa.CheckConstraint(
            "team1_id IS NULL OR team1_id <> team2_id", name="ck_team_tournament_fixture_teams"
        ),
    )
    op.create_index(
        "idx_team_tournament_fixtures_event_wave",
        "team_tournament_fixtures",
        ["tournament_id", "wave_number"],
    )

    op.create_table(
        "team_tournament_actions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tournament_id",
            sa.Integer(),
            sa.ForeignKey("team_tournaments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_player_id", sa.Integer(), sa.ForeignKey("players.id", ondelete="SET NULL")
        ),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("details", JSONB(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index(
        "idx_team_tournament_actions_event",
        "team_tournament_actions",
        ["tournament_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_table("team_tournament_actions")
    op.drop_table("team_tournament_fixtures")
    op.drop_table("team_tournament_teams")
    op.drop_table("team_tournaments")
