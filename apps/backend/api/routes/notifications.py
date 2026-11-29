"""Notification and WebSocket route handlers."""

import asyncio
import json
import logging
from time import time

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.db import AsyncSessionLocal, get_db_session
from backend.services import auth_service, notification_service, user_service
from backend.services.platform.websocket_manager import get_websocket_manager
from backend.api.auth_dependencies import require_user, user_for_session_claims
from backend.models.schemas import (
    NotificationResponse,
    NotificationListResponse,
    UnreadCountResponse,
)

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/api/notifications", response_model=NotificationListResponse)
async def get_notifications(
    limit: int = 50,
    offset: int = 0,
    unread_only: bool = False,
    user: dict = Depends(require_user),
    session: AsyncSession = Depends(get_db_session),
):
    """Get user notifications with pagination."""
    try:
        user_id = user.get("id")
        result = await notification_service.get_user_notifications(
            session, user_id, limit=limit, offset=offset, unread_only=unread_only
        )
        return result
    except Exception as e:
        logger.error(f"Error fetching notifications: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error fetching notifications: {str(e)}")


@router.get("/api/notifications/unread-count", response_model=UnreadCountResponse)
async def get_unread_count(
    user: dict = Depends(require_user), session: AsyncSession = Depends(get_db_session)
):
    """Get unread notification count for user."""
    try:
        user_id = user.get("id")
        count = await notification_service.get_unread_count(session, user_id)
        return {"count": count}
    except Exception as e:
        logger.error(f"Error fetching unread count: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error fetching unread count: {str(e)}")


@router.put("/api/notifications/{notification_id}/read", response_model=NotificationResponse)
async def mark_notification_as_read(
    notification_id: int,
    user: dict = Depends(require_user),
    session: AsyncSession = Depends(get_db_session),
):
    """Mark a single notification as read."""
    try:
        user_id = user.get("id")
        notification = await notification_service.mark_as_read(session, notification_id, user_id)
        return notification
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error marking notification as read: {str(e)}")
        raise HTTPException(
            status_code=500, detail=f"Error marking notification as read: {str(e)}"
        )


@router.put("/api/notifications/mark-all-read", response_model=dict)
async def mark_all_notifications_as_read(
    user: dict = Depends(require_user), session: AsyncSession = Depends(get_db_session)
):
    """Mark all user notifications as read."""
    try:
        user_id = user.get("id")
        count = await notification_service.mark_all_as_read(session, user_id)
        return {"success": True, "count": count}
    except Exception as e:
        logger.error(f"Error marking all notifications as read: {str(e)}")
        raise HTTPException(
            status_code=500, detail=f"Error marking all notifications as read: {str(e)}"
        )


@router.websocket("/api/ws/notifications")
async def websocket_notifications(websocket: WebSocket):
    """
    WebSocket endpoint for real-time notification delivery.

    Client authenticates by sending ``{"type": "auth", "token": "<jwt>"}``
    as the first message after connection is accepted.
    """
    await websocket.accept()

    # Authenticate via first message (token not in URL to avoid proxy/log exposure)
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=10.0)
    except asyncio.TimeoutError:
        await websocket.close(code=1008, reason="Authentication timeout")
        return

    try:
        auth_data = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        await websocket.close(code=1008, reason="Invalid auth message format")
        return

    if not isinstance(auth_data, dict) or auth_data.get("type") != "auth":
        await websocket.close(code=1008, reason="Expected auth message")
        return

    token = auth_data.get("token")
    if not isinstance(token, str) or not token:
        await websocket.close(code=1008, reason="Missing authentication token")
        return

    # Verify token
    payload = auth_service.verify_token(token)
    if payload is None or type(payload.get("exp")) not in (float, int):
        await websocket.close(code=1008, reason="Invalid authentication token")
        return

    expires_at = payload["exp"]

    async def session_is_active() -> bool:
        if time() >= expires_at:
            return False
        try:
            async with AsyncSessionLocal() as session:
                user = await user_for_session_claims(session, payload)
            return (
                time() < expires_at and user_service.effective_moderation_status(user) == "active"
            )
        except HTTPException:
            return False

    if not await session_is_active():
        await websocket.close(code=1008, reason="Account unavailable")
        return

    user_id = payload["user_id"]
    manager = get_websocket_manager()
    await manager.connect(user_id, websocket, session_is_active)
    try:
        next_check = time() + 30
        while True:
            now = time()
            if now >= expires_at or (now >= next_check and not await session_is_active()):
                await websocket.close(code=1008, reason="Session expired")
                break
            if now >= next_check:
                next_check = now + 30
            try:
                data = await asyncio.wait_for(websocket.receive_text(), min(30, expires_at - now))
            except asyncio.TimeoutError:
                await websocket.close(code=1008 if time() >= expires_at else 1000)
                break
            await manager.update_activity(websocket)
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected for user {user_id}")
    except Exception as e:
        logger.error(f"WebSocket error for user {user_id}: {e}")
    finally:
        # Clean up connection
        await manager.disconnect(user_id, websocket)
