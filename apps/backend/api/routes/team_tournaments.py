"""Fixed-team tournament API. KOB retains its separate routes and behavior."""

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.auth_dependencies import (
    get_authenticated_user,
    get_current_user,
    require_verified_player,
    security,
)
from backend.api.routes.tournament_operations import router as operations_router
from backend.database.db import get_db_session
from backend.database.models import Player
from backend.models.schemas.team_tournaments import (
    TeamTournamentCreate,
    TournamentAdvanceInput,
    TournamentForfeitInput,
    TournamentScoreInput,
    TournamentTieResolutionInput,
)
from backend.services.tournaments import ranking, service
from backend.services.tournaments.access import require_http_access

router = APIRouter(
    prefix="/api/tournaments",
    tags=["team-tournaments"],
    dependencies=[Depends(require_http_access)],
)
router.include_router(operations_router)


async def get_tournament_viewer(
    request: Request,
    session: AsyncSession = Depends(get_db_session),
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> dict | None:
    """Anonymous reads are public; supplied credentials must authenticate.

    Returning an anonymous view for an expired token suppresses the client's
    refresh flow and silently removes a signed-in organizer's capabilities.
    """
    if credentials is None:
        if request.headers.get("authorization"):
            raise HTTPException(
                status_code=401,
                detail="Invalid authentication token",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None
    user = await get_authenticated_user(session, credentials)
    return await get_current_user(request, user)


def _http_error(error: Exception) -> HTTPException:
    if isinstance(error, LookupError):
        return HTTPException(status_code=404, detail=str(error))
    if isinstance(error, PermissionError):
        return HTTPException(status_code=403, detail=str(error))
    if isinstance(error, service.TournamentConflict):
        return HTTPException(status_code=409, detail=str(error))
    return HTTPException(status_code=400, detail=str(error))


@router.post("")
async def create_tournament(
    payload: TeamTournamentCreate,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.create_tournament(db, user["player_id"], payload)
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.get("/mine")
async def my_tournaments(
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    events = await service.list_my_tournaments(db, user["player_id"])
    return [service.serialize_tournament(event, user["player_id"]) for event in events]


@router.get("/{tournament_id}")
async def get_tournament(
    tournament_id: int,
    user: dict | None = Depends(get_tournament_viewer),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.load_tournament(db, tournament_id)
    except LookupError as error:
        raise _http_error(error) from error
    viewer_player_id = None
    if user is not None:
        viewer_player_id = (
            await db.execute(
                select(Player.id).where(
                    Player.user_id == user["id"], Player.is_placeholder.is_(False)
                )
            )
        ).scalar_one_or_none()
    return service.serialize_tournament(event, viewer_player_id)


@router.post("/{tournament_id}/start")
async def start_tournament(
    tournament_id: int,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.start_tournament(db, tournament_id, user["player_id"])
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.put("/{tournament_id}")
async def update_tournament(
    tournament_id: int,
    payload: TeamTournamentCreate,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.update_tournament(db, tournament_id, user["player_id"], payload)
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/cancel")
async def cancel_tournament(
    tournament_id: int,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.cancel_tournament(db, tournament_id, user["player_id"])
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.put("/{tournament_id}/fixtures/{fixture_id}/score")
async def score_fixture(
    tournament_id: int,
    fixture_id: int,
    payload: TournamentScoreInput,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.score_fixture(
            db,
            tournament_id,
            fixture_id,
            user["player_id"],
            payload.team1_score,
            payload.team2_score,
            payload.correction_reason,
            game_number=payload.game_number,
        )
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/fixtures/{fixture_id}/forfeit")
async def forfeit_fixture(
    tournament_id: int,
    fixture_id: int,
    payload: TournamentForfeitInput,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.forfeit_fixture(
            db,
            tournament_id,
            fixture_id,
            user["player_id"],
            payload.winner_team_id,
            payload.reason,
        )
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/advance")
async def advance_tournament(
    tournament_id: int,
    payload: TournamentAdvanceInput | None = None,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.advance_tournament(
            db,
            tournament_id,
            user["player_id"],
            expected_matchups=payload.expected_matchups if payload else None,
        )
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/pools/{pool}/resolve-tie")
async def resolve_pool_tie(
    tournament_id: int,
    pool: int,
    payload: TournamentTieResolutionInput,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await ranking.resolve_pool_tie(db, tournament_id, pool, user["player_id"], payload)
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/pools/{pool}/draw")
async def draw_pool_tie(
    tournament_id: int,
    pool: int,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await ranking.draw_pool_tie(db, tournament_id, pool, user["player_id"])
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error


@router.post("/{tournament_id}/complete")
async def complete_tournament(
    tournament_id: int,
    user: dict = Depends(require_verified_player),
    db: AsyncSession = Depends(get_db_session),
):
    try:
        event = await service.complete_tournament(db, tournament_id, user["player_id"])
        return service.serialize_tournament(event, user["player_id"])
    except (LookupError, PermissionError, ValueError) as error:
        raise _http_error(error) from error
