"""Fixed-partner tournament records, independent of rotating-partner KOB."""

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.database.db import Base


class TeamTournament(Base):
    __tablename__ = "team_tournaments"

    id = Column(Integer, primary_key=True)
    name = Column(String(100), nullable=False)
    director_player_id = Column(Integer, ForeignKey("players.id"), nullable=False)
    creation_request_id = Column(String(36), nullable=True)
    session_id = Column(Integer, ForeignKey("sessions.id"), nullable=False, unique=True)
    state = Column(String(20), nullable=False, server_default="READY")
    starts_at = Column(DateTime(timezone=True), nullable=False)
    expected_ends_at = Column(DateTime(timezone=True), nullable=False)
    location_name = Column(String(160), nullable=False)
    court_id = Column(Integer, ForeignKey("courts.id", ondelete="SET NULL"), nullable=True)
    address = Column(String(300), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    arrival_notes = Column(Text, nullable=True)
    court_names = Column(JSONB, nullable=False)
    pool_score_target = Column(Integer, nullable=False, server_default="21")
    pool_score_cap = Column(Integer, nullable=True)
    slot_minutes = Column(Integer, nullable=False, server_default="40")
    pool_tiebreaks = Column(JSONB, nullable=False, server_default="{}")
    stage_formats = Column(JSONB, nullable=True)
    team_refereeing_enabled = Column(Boolean, nullable=False, server_default="false")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    teams = relationship(
        "TeamTournamentTeam", back_populates="tournament", cascade="all, delete-orphan"
    )
    director = relationship("Player", foreign_keys=[director_player_id])
    fixtures = relationship(
        "TeamTournamentFixture", back_populates="tournament", cascade="all, delete-orphan"
    )
    actions = relationship(
        "TeamTournamentAction", back_populates="tournament", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint(
            "director_player_id", "creation_request_id", name="uq_team_tournament_creation_request"
        ),
        CheckConstraint(
            "state IN ('READY', 'POOL_PLAY', 'POOL_REVIEW', 'PLAYOFFS', 'COMPLETE', 'CANCELLED')",
            name="ck_team_tournaments_state",
        ),
        CheckConstraint(
            "slot_minutes BETWEEN 15 AND 120", name="ck_team_tournaments_slot_minutes"
        ),
        Index("idx_team_tournaments_director", "director_player_id"),
        Index("idx_team_tournaments_starts_at", "starts_at"),
    )


class TeamTournamentTeam(Base):
    __tablename__ = "team_tournament_teams"

    id = Column(Integer, primary_key=True)
    tournament_id = Column(
        Integer, ForeignKey("team_tournaments.id", ondelete="CASCADE"), nullable=False
    )
    seed = Column(Integer, nullable=False)
    pool_number = Column(Integer, nullable=False)
    player1_id = Column(Integer, ForeignKey("players.id"), nullable=False)
    player2_id = Column(Integer, ForeignKey("players.id"), nullable=False)
    placement = Column(Integer, nullable=True)

    tournament = relationship("TeamTournament", back_populates="teams")
    player1 = relationship("Player", foreign_keys=[player1_id])
    player2 = relationship("Player", foreign_keys=[player2_id])

    __table_args__ = (
        UniqueConstraint("tournament_id", "seed", name="uq_team_tournament_seed"),
        UniqueConstraint("tournament_id", "player1_id", name="uq_team_tournament_player1"),
        UniqueConstraint("tournament_id", "player2_id", name="uq_team_tournament_player2"),
        CheckConstraint("player1_id <> player2_id", name="ck_team_tournament_distinct_players"),
        Index("idx_team_tournament_teams_tournament", "tournament_id"),
    )


class TeamTournamentFixture(Base):
    __tablename__ = "team_tournament_fixtures"

    id = Column(Integer, primary_key=True)
    tournament_id = Column(
        Integer, ForeignKey("team_tournaments.id", ondelete="CASCADE"), nullable=False
    )
    phase = Column(String(12), nullable=False)
    pool_number = Column(Integer, nullable=True)
    round_number = Column(Integer, nullable=False)
    wave_number = Column(Integer, nullable=False)
    court_number = Column(Integer, nullable=False)
    team1_id = Column(Integer, ForeignKey("team_tournament_teams.id"), nullable=True)
    team2_id = Column(Integer, ForeignKey("team_tournament_teams.id"), nullable=True)
    winner_team_id = Column(Integer, ForeignKey("team_tournament_teams.id"), nullable=True)
    result_match_id = Column(Integer, ForeignKey("matches.id"), nullable=True, unique=True)
    status = Column(String(12), nullable=False, server_default="SCHEDULED")
    team1_score = Column(Integer, nullable=True)
    team2_score = Column(Integer, nullable=True)
    resolution_note = Column(String(300), nullable=True)
    referee_team_id = Column(Integer, ForeignKey("team_tournament_teams.id"), nullable=True)
    live_score = Column(JSONB, nullable=True)
    updated_at = Column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    tournament = relationship("TeamTournament", back_populates="fixtures")
    team1 = relationship("TeamTournamentTeam", foreign_keys=[team1_id])
    team2 = relationship("TeamTournamentTeam", foreign_keys=[team2_id])
    winner = relationship("TeamTournamentTeam", foreign_keys=[winner_team_id])
    result_match = relationship("Match", foreign_keys=[result_match_id])
    games = relationship(
        "TeamTournamentGame",
        back_populates="fixture",
        cascade="all, delete-orphan",
        order_by="TeamTournamentGame.game_number",
    )

    __table_args__ = (
        CheckConstraint(
            "phase IN ('POOL', 'SEMIFINAL', 'FINAL')", name="ck_team_tournament_fixture_phase"
        ),
        CheckConstraint(
            "status IN ('SCHEDULED', 'PLAYED', 'FORFEIT')",
            name="ck_team_tournament_fixture_status",
        ),
        CheckConstraint(
            "team1_id IS NULL OR team1_id <> team2_id", name="ck_team_tournament_fixture_teams"
        ),
        Index("idx_team_tournament_fixtures_event_wave", "tournament_id", "wave_number"),
    )


class TeamTournamentGame(Base):
    __tablename__ = "team_tournament_games"

    fixture_id = Column(
        Integer, ForeignKey("team_tournament_fixtures.id", ondelete="CASCADE"), primary_key=True
    )
    game_number = Column(Integer, primary_key=True)
    status = Column(String(12), nullable=False, server_default="SCHEDULED")
    team1_score = Column(Integer, nullable=True)
    team2_score = Column(Integer, nullable=True)
    winner_team_id = Column(Integer, ForeignKey("team_tournament_teams.id"), nullable=True)
    result_match_id = Column(Integer, ForeignKey("matches.id"), nullable=True, unique=True)
    scorer_player_id = Column(
        Integer, ForeignKey("players.id", ondelete="SET NULL"), nullable=True
    )
    live_score = Column(JSONB, nullable=True)

    fixture = relationship("TeamTournamentFixture", back_populates="games")

    __table_args__ = (
        CheckConstraint("game_number IN (1, 2)", name="ck_team_tournament_game_number"),
        CheckConstraint(
            "status IN ('SCHEDULED', 'PLAYED', 'FORFEIT')",
            name="ck_team_tournament_game_status",
        ),
    )


class TeamTournamentAction(Base):
    __tablename__ = "team_tournament_actions"

    id = Column(Integer, primary_key=True)
    tournament_id = Column(
        Integer, ForeignKey("team_tournaments.id", ondelete="CASCADE"), nullable=False
    )
    actor_player_id = Column(Integer, ForeignKey("players.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(40), nullable=False)
    details = Column(JSONB, nullable=False, server_default="{}")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    tournament = relationship("TeamTournament", back_populates="actions")
    actor = relationship("Player", foreign_keys=[actor_player_id])

    __table_args__ = (Index("idx_team_tournament_actions_event", "tournament_id", "created_at"),)
