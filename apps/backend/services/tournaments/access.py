"""Release checks shared by tournament HTTP endpoints and live subscriptions."""

import asyncio
import json

from fastapi import Depends, HTTPException, Request, WebSocket
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from backend.api.auth_dependencies import get_authenticated_user, get_current_user, security
from backend.database.db import get_db_session
from backend.services.platform.feature_flag_service import resolve

FLAG = "tournaments"


def platform(connection):
    value = connection.headers.get("X-Client-Platform", "web")
    if value not in ("web", "ios", "android"):
        raise HTTPException(400, "Invalid client platform")
    return value


async def require_http_access(
    connection: HTTPConnection, db: AsyncSession = Depends(get_db_session)
):
    # WebSockets authenticate in their first frame, before receiving any data.
    if connection.scope["type"] != "http":
        return
    credentials = await security(connection)
    user = None
    if credentials:
        user = await get_authenticated_user(db, credentials)
        user = await get_current_user(connection, user)
    if not await resolve(db, FLAG, user["id"] if user else None, platform(connection)):
        raise HTTPException(403, detail={"code": "FEATURE_DISABLED", "feature": FLAG})


async def authenticate_stream(websocket: WebSocket, db):
    """Use the existing auth-frame convention; never put access tokens in URLs."""
    frame = json.loads(await asyncio.wait_for(websocket.receive_text(), timeout=10))
    if not isinstance(frame, dict) or frame.get("type") != "auth":
        raise HTTPException(403, "Authentication frame required")
    requested_platform = frame.get("platform", platform(websocket))
    if requested_platform not in ("web", "ios", "android"):
        raise HTTPException(400, "Invalid client platform")
    websocket.state.tournament_platform = requested_platform
    token = frame.get("token")
    credentials = (
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        if isinstance(token, str) and token
        else None
    )
    if credentials:
        user = await get_authenticated_user(db, credentials)
        request = Request({**websocket.scope, "type": "http", "method": "GET"})
        await get_current_user(request, user)
    return credentials


async def stream_allowed(websocket: WebSocket, db, credentials):
    user = await get_authenticated_user(db, credentials) if credentials else None
    if user:
        await get_current_user(Request({**websocket.scope, "type": "http", "method": "GET"}), user)
    return await resolve(
        db, FLAG, user["id"] if user else None, websocket.state.tournament_platform
    )
