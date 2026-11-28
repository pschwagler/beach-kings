"""Request contracts for organizer-entered fixed-team tournaments."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class TournamentStageFormat(BaseModel):
    kind: Literal["single_set", "two_sets", "best_of_three"] = "single_set"
    targets: list[int] = Field(default_factory=lambda: [21], min_length=1, max_length=3)
    win_by: Literal[2] = 2
    cap: int | None = Field(default=None, ge=7, le=99)

    @model_validator(mode="after")
    def validate_rules(self):
        if len(self.targets) != {"single_set": 1, "two_sets": 2, "best_of_three": 3}[self.kind]:
            raise ValueError("Choose one target for every set in the format.")
        if any(target not in (7, 11, 15, 21, 28) for target in self.targets):
            raise ValueError("Choose a supported set target: 7, 11, 15, 21 or 28.")
        if self.cap is not None and self.cap < max(self.targets):
            raise ValueError("The score cap must be at least every set target.")
        return self


class TournamentStageFormats(BaseModel):
    pool: TournamentStageFormat = Field(default_factory=TournamentStageFormat)
    playoff: TournamentStageFormat = Field(default_factory=TournamentStageFormat)
    pool_by_size: dict[Literal["3", "4", "5"], TournamentStageFormat] = Field(default_factory=dict)


class TournamentPreviewInput(BaseModel):
    team_count: int = Field(ge=4, le=10)
    court_count: int = Field(ge=1, le=3)
    starts_at: datetime
    stage_formats: TournamentStageFormats = Field(default_factory=TournamentStageFormats)
    team_refereeing_enabled: bool = True

    @model_validator(mode="after")
    def validate_start(self):
        if self.starts_at.tzinfo is None or self.starts_at.utcoffset() is None:
            raise ValueError("Choose a start time with its time zone.")
        return self


class TournamentNotesInput(BaseModel):
    arrival_notes: str | None = Field(default=None, max_length=1500)


class TournamentSeedInput(BaseModel):
    team_ids: list[int] = Field(min_length=4, max_length=10)


class TournamentRefereeInput(BaseModel):
    referee_team_id: int = Field(gt=0)


class TournamentLiveScoreVersion(BaseModel):
    generation: int = Field(ge=0)
    revision: int = Field(ge=0)


class TournamentLiveClaim(BaseModel):
    game_number: Literal[1, 2] = 1
    device_id: str = Field(min_length=8, max_length=120)
    expected_score_version: TournamentLiveScoreVersion | None = None


class TournamentLiveWrite(BaseModel):
    game_number: Literal[1, 2] = 1
    controller_token: str = Field(min_length=16, max_length=200)
    generation: int = Field(ge=1)
    revision: int = Field(ge=0)
    command_id: str = Field(min_length=8, max_length=120)
    team1_score: int | None = Field(default=None, ge=0, le=99)
    team2_score: int | None = Field(default=None, ge=0, le=99)


class TournamentTieResolutionInput(BaseModel):
    team_ids: list[int] = Field(min_length=2, max_length=5)
    method: Literal["manual", "random"]
    selected_team_ids: list[int] | None = None
    first_place: int | None = Field(default=None, ge=1, le=2)
    spots: int | None = Field(default=None, ge=1, le=2)


class TournamentAdvanceInput(BaseModel):
    expected_matchups: list[tuple[int, int]] | None = Field(
        default=None, min_length=1, max_length=2
    )


class TournamentPlayerInput(BaseModel):
    id: int | None = Field(default=None, gt=0)
    guest_name: str | None = Field(default=None, min_length=2, max_length=100)

    @model_validator(mode="after")
    def validate_identity(self):
        if (self.id is None) == (self.guest_name is None):
            raise ValueError("Choose an existing player or enter one guest name.")
        if self.guest_name is not None:
            self.guest_name = self.guest_name.strip()
            if len(self.guest_name) < 2:
                raise ValueError("Enter the guest's full name.")
        return self


class TournamentTeamInput(BaseModel):
    player1: TournamentPlayerInput
    player2: TournamentPlayerInput


class TeamTournamentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    request_id: UUID | None = None
    name: str = Field(min_length=2, max_length=100)
    starts_at: datetime
    location_name: str = Field(default="", max_length=160)
    court_id: int | None = Field(default=None, gt=0)
    address: str | None = Field(default=None, max_length=300)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    arrival_notes: str | None = Field(default=None, max_length=1500)
    court_names: list[str] = Field(min_length=1, max_length=3)
    teams: list[TournamentTeamInput] = Field(min_length=4, max_length=10)
    pool_score_target: int = Field(default=21, ge=7, le=30)
    pool_score_cap: int | None = Field(default=None, ge=7, le=40)
    slot_minutes: int = Field(default=40, ge=15, le=120)
    stage_formats: TournamentStageFormats | None = None
    team_refereeing_enabled: bool | None = None

    @model_validator(mode="after")
    def validate_event(self):
        if self.starts_at.tzinfo is None or self.starts_at.utcoffset() is None:
            raise ValueError("Choose a start time with its time zone.")
        if self.pool_score_cap is not None and self.pool_score_cap < self.pool_score_target:
            raise ValueError("The score cap must be at least the target score.")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Set both pin coordinates or neither.")
        names = [name.strip() for name in self.court_names]
        if any(not name or len(name) > 50 for name in names) or len(set(names)) != len(names):
            raise ValueError("Give each court a distinct name of up to 50 characters.")
        self.court_names = names
        player_ids = [
            player.id
            for team in self.teams
            for player in (team.player1, team.player2)
            if player.id is not None
        ]
        if len(player_ids) != len(set(player_ids)):
            raise ValueError("A player can appear on only one team.")
        return self


class TournamentScoreInput(BaseModel):
    game_number: Literal[1, 2] = 1
    team1_score: int = Field(ge=0, le=99)
    team2_score: int = Field(ge=0, le=99)
    correction_reason: str | None = Field(default=None, max_length=300)


class TournamentForfeitInput(BaseModel):
    winner_team_id: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=300)
