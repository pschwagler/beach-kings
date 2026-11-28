"""Tournament planning, identity-preserving edits and live scoring transport."""

import asyncio
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.auth_dependencies import require_verified_player
from backend.database.db import get_db_session
from backend.models.schemas.team_tournaments import (
    TournamentLiveClaim,
    TournamentLiveWrite,
    TournamentNotesInput,
    TournamentPreviewInput,
    TournamentRefereeInput,
    TournamentSeedInput,
)
from backend.services.platform.redis_service import get_redis_client
from backend.services.tournaments import live, operations, planning, service
from backend.services.tournaments.access import read_stream_credentials, stream_allowed

try:
    from redis.exceptions import RedisError
except ImportError:

    class RedisError(Exception):
        """Keep read-only polling available when optional Redis is not installed."""


router = APIRouter()
live_router = APIRouter()
logger = logging.getLogger(__name__)
VerifiedPlayer = Annotated[dict, Depends(require_verified_player)]
Database = Annotated[AsyncSession, Depends(get_db_session)]


def _error(error):
    status = (
        404
        if isinstance(error, LookupError)
        else 403
        if isinstance(error, PermissionError)
        else 409
        if isinstance(error, service.TournamentConflict)
        else 400
    )
    return HTTPException(status_code=status, detail=str(error))


async def _result(awaitable, actor_id):
    try:
        event = await awaitable
    except (LookupError, PermissionError, ValueError) as error:
        raise _error(error) from error
    await publish_live(event.id)
    return service.serialize_tournament(event, actor_id)


async def publish_live(tournament_id):
    """Redis is a wake-up signal; the committed database snapshot is authoritative."""
    try:
        redis = await get_redis_client()
        if redis:
            await redis.publish(f"tournament-live:{tournament_id}", "changed")
    except (RedisError, OSError, RuntimeError):
        logger.warning("Tournament live signal unavailable; polling recovery remains active")


@router.post("/preview")
async def preview(payload: TournamentPreviewInput, user: VerifiedPlayer):
    return planning.preview(
        payload.team_count,
        payload.court_count,
        payload.starts_at,
        payload.stage_formats.model_dump(),
        payload.team_refereeing_enabled,
    )


@router.patch("/{tournament_id}/notes")
async def notes(
    tournament_id: int,
    payload: TournamentNotesInput,
    user: VerifiedPlayer,
    db: Database,
):
    return await _result(
        operations.update_notes(db, tournament_id, user["player_id"], payload.arrival_notes),
        user["player_id"],
    )


@router.put("/{tournament_id}/seeds")
async def seeds(
    tournament_id: int,
    payload: TournamentSeedInput,
    user: VerifiedPlayer,
    db: Database,
):
    return await _result(
        operations.seed_teams(db, tournament_id, user["player_id"], payload.team_ids),
        user["player_id"],
    )


@router.put("/{tournament_id}/fixtures/{fixture_id}/referee")
async def referee(
    tournament_id: int,
    fixture_id: int,
    payload: TournamentRefereeInput,
    user: VerifiedPlayer,
    db: Database,
):
    return await _result(
        operations.reassign_referee(
            db, tournament_id, fixture_id, user["player_id"], payload.referee_team_id
        ),
        user["player_id"],
    )


@router.post("/{tournament_id}/fixtures/{fixture_id}/live/claim")
async def claim(
    tournament_id: int,
    fixture_id: int,
    payload: TournamentLiveClaim,
    user: VerifiedPlayer,
    db: Database,
):
    return await _claim(
        db,
        tournament_id,
        fixture_id,
        user["player_id"],
        payload,
        takeover=False,
    )


@router.post("/{tournament_id}/fixtures/{fixture_id}/live/takeover")
async def takeover(
    tournament_id: int,
    fixture_id: int,
    payload: TournamentLiveClaim,
    user: VerifiedPlayer,
    db: Database,
):
    return await _claim(
        db,
        tournament_id,
        fixture_id,
        user["player_id"],
        payload,
        takeover=True,
    )


async def _claim(db, tournament_id, fixture_id, actor_id, payload, *, takeover):
    expected = payload.expected_score_version
    try:
        result = await live.claim(
            db,
            tournament_id,
            fixture_id,
            actor_id,
            payload.device_id,
            takeover=takeover,
            game_number=payload.game_number,
            expected_score_version=(expected.generation, expected.revision) if expected else None,
        )
    except (LookupError, PermissionError, ValueError) as error:
        raise _error(error) from error
    await publish_live(tournament_id)
    return result


@router.post("/{tournament_id}/fixtures/{fixture_id}/live/{operation}")
async def live_write(
    tournament_id: int,
    fixture_id: int,
    operation: str,
    payload: TournamentLiveWrite,
    user: VerifiedPlayer,
    db: Database,
):
    if operation not in ("release", "points", "finish"):
        raise HTTPException(status_code=404, detail="Live scoring action not found.")
    return await _result(
        live.write(db, tournament_id, fixture_id, user["player_id"], payload, operation),
        user["player_id"],
    )


@live_router.websocket("/api/ws/tournaments/{tournament_id}")
async def live_stream(websocket: WebSocket, tournament_id: int, db: Database):
    """Same read-only visibility as tournament detail; never transmits controller tokens."""
    await websocket.accept()
    try:
        credentials = await read_stream_credentials(websocket)
    except WebSocketDisconnect:
        return
    except (HTTPException, ValueError, asyncio.TimeoutError):
        await websocket.close(code=1008, reason="Feature unavailable")
        return
    if not await _authorize_stream(websocket, db, credentials):
        return
    try:
        event = await service.load_tournament(db, tournament_id)
    except LookupError:
        await websocket.close(code=1008, reason="Tournament not found")
        return
    await websocket.send_json(
        {"type": "tournament_live", "tournament": service.serialize_tournament(event)}
    )
    last_version = event.updated_at
    await db.rollback()  # no connection/transaction held while waiting for a spectator
    pubsub = None
    try:
        redis = await get_redis_client()
        if redis:
            pubsub = redis.pubsub()
            await pubsub.subscribe(f"tournament-live:{tournament_id}")
    except (RedisError, OSError, RuntimeError):
        pubsub = None
    try:
        while True:
            # Polling repairs missed signals and keeps streams correct without Redis.
            async def wait_for_change():
                if pubsub:
                    try:
                        await pubsub.get_message(ignore_subscribe_messages=True, timeout=3.0)
                        return
                    except (RedisError, OSError, RuntimeError):
                        logger.debug("Live stream switched to database polling")
                await asyncio.sleep(3)

            receive_task = asyncio.create_task(websocket.receive_text())
            update_task = asyncio.create_task(wait_for_change())
            done, pending = await asyncio.wait(
                (receive_task, update_task), return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            if receive_task in done:
                message = receive_task.result()
                if message == "ping":
                    await websocket.send_text("pong")
            if not await _authorize_stream(websocket, db, credentials):
                break
            event = await service.load_tournament(db, tournament_id)
            if event.updated_at != last_version:
                last_version = event.updated_at
                await websocket.send_json(
                    {"type": "tournament_live", "tournament": service.serialize_tournament(event)}
                )
            await db.rollback()
    except (WebSocketDisconnect, RuntimeError, asyncio.CancelledError):
        pass
    finally:
        if pubsub:
            await pubsub.aclose()


async def _authorize_stream(websocket, db, credentials) -> bool:
    try:
        if await stream_allowed(websocket, db, credentials):
            return True
    except HTTPException as error:
        if error.status_code == 401:
            await websocket.close(code=4401, reason="Authentication expired")
            return False
    await websocket.close(code=1008, reason="Feature unavailable")
    return False
