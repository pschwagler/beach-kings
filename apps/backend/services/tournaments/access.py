"""Release checks shared by tournament HTTP endpoints and live subscriptions."""

import asyncio
import json

from fastapi import Depends, HTTPException, Request, Response, WebSocket
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from backend.api.auth_dependencies import get_authenticated_user, get_current_user, security
from backend.database.db import get_db_session
from backend.services.platform.feature_flag_service import PLATFORMS, resolve

FLAG = "tournaments"


def platform(connection: HTTPConnection) -> str:
    value = connection.headers.get("X-Client-Platform", "web")
    if value not in PLATFORMS:
        raise HTTPException(400, "Invalid client platform")
    return value


async def can_view_tournament(
    db: AsyncSession, connection: HTTPConnection, user: dict | None
) -> bool:
    """Apply the rollout to reads on routes that also serve ordinary games."""
    client_platform = connection.headers.get("X-Client-Platform", "web")
    return client_platform in PLATFORMS and await resolve(
        db, FLAG, user["id"] if user else None, client_platform
    )


async def require_tournament_session_access(
    db: AsyncSession, connection: HTTPConnection, user: dict | None, tournament_id: int | None
) -> None:
    if tournament_id is not None and not await can_view_tournament(db, connection, user):
        raise HTTPException(404, "Session not found")


async def require_http_access(
    request: Request, response: Response, db: AsyncSession = Depends(get_db_session)
):
    credentials = await security(request)
    user = None
    if credentials:
        user = await get_authenticated_user(db, credentials)
        user = await get_current_user(request, user)
    if not await resolve(db, FLAG, user["id"] if user else None, platform(request)):
        raise HTTPException(403, detail={"code": "FEATURE_DISABLED", "feature": FLAG})
    response.headers["Cache-Control"] = "private, no-store"


async def read_stream_credentials(websocket: WebSocket) -> HTTPAuthorizationCredentials | None:
    """Use the existing auth-frame convention; never put access tokens in URLs."""
    frame = json.loads(await asyncio.wait_for(websocket.receive_text(), timeout=10))
    if not isinstance(frame, dict) or frame.get("type") != "auth":
        raise HTTPException(403, "Authentication frame required")
    requested_platform = frame.get("platform", platform(websocket))
    if requested_platform not in PLATFORMS:
        raise HTTPException(400, "Invalid client platform")
    websocket.state.tournament_platform = requested_platform
    token = frame.get("token")
    return (
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        if isinstance(token, str) and token
        else None
    )


async def stream_allowed(
    websocket: WebSocket, db: AsyncSession, credentials: HTTPAuthorizationCredentials | None
) -> bool:
    user = await get_authenticated_user(db, credentials) if credentials else None
    if user:
        await get_current_user(Request({**websocket.scope, "type": "http", "method": "GET"}), user)
    return await resolve(
        db, FLAG, user["id"] if user else None, websocket.state.tournament_platform
    )
