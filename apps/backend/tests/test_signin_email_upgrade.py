"""Email enrollment keeps the player's original account and password."""

from datetime import timedelta
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.api.main import app
from backend.database.db import get_db_session
from backend.database.models import AuthDeliveryJob, Player, User, VerificationCode
from backend.services import auth_service, user_service
from backend.services.auth import auth_delivery_worker
from backend.utils.datetime_utils import utcnow

PASSWORD = "ExistingPassword123!"
EMAIL = "player@example.com"
REQUEST = "/api/auth/email/add/request"
VERIFY = "/api/auth/email/add/verify"


@pytest_asyncio.fixture
async def client(db_session, monkeypatch):
    async def database():
        yield db_session

    monkeypatch.setitem(app.dependency_overrides, get_db_session, database)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


async def make_account(db_session, phone, email=None):
    user = User(
        phone_number=phone,
        email=email,
        password_hash=auth_service.hash_password(PASSWORD),
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(Player(full_name="Test Player", user_id=user.id))
    await db_session.commit()
    token = auth_service.create_access_token({"user_id": user.id})
    return user.id, {"Authorization": f"Bearer {token}"}


async def read_code(db_session, user_id):
    return await db_session.scalar(
        select(VerificationCode).where(VerificationCode.email_link_user_id == user_id)
    )


@pytest.mark.asyncio
async def test_email_link_and_password_login_keep_account_and_player(
    client, db_session, monkeypatch
):
    user_id, headers = await make_account(db_session, "+15550100101")
    _, other_headers = await make_account(db_session, "+15550100102")
    user = await db_session.get(User, user_id)
    password_hash = user.password_hash
    player_id = await db_session.scalar(select(Player.id).where(Player.user_id == user_id))

    profile = await client.get("/api/auth/me", headers=headers)
    assert profile.json()["needs_signin_email"] is True
    assert (
        await client.put("/api/users/me", json={"email": EMAIL}, headers=headers)
    ).status_code == 422
    assert (
        await client.post(REQUEST, json={"email": EMAIL, "current_password": PASSWORD})
    ).status_code == 401
    wrong_password = await client.post(
        REQUEST, json={"email": EMAIL, "current_password": "wrong"}, headers=headers
    )
    assert wrong_password.status_code == 400
    assert await read_code(db_session, user_id) is None

    response = await client.post(
        REQUEST, json={"email": EMAIL.upper(), "current_password": PASSWORD}, headers=headers
    )
    assert response.status_code == 200, response.text
    record = await read_code(db_session, user_id)
    assert record.email_link_address == EMAIL
    assert record.email is None
    job = await db_session.scalar(
        select(AuthDeliveryJob).where(AuthDeliveryJob.verification_code_id == record.id)
    )
    sender = AsyncMock(return_value=True)
    monkeypatch.setattr(auth_delivery_worker.email_service, "send_verification_code_email", sender)
    assert await auth_delivery_worker.process_job(db_session, job) == "delivered"
    sender.assert_awaited_once_with(
        EMAIL, record.code, session=db_session, idempotency_key=job.idempotency_key
    )
    await db_session.commit()

    assert (
        await user_service.verify_and_mark_email_code_used(
            db_session, email=EMAIL, code=record.code
        )
        is None
    )
    verify = {"email": EMAIL, "code": record.code}
    assert (await client.post(VERIFY, json=verify, headers=other_headers)).status_code == 400
    assert (
        await client.post(VERIFY, json={**verify, "email": "other@example.com"}, headers=headers)
    ).status_code == 400
    assert (await client.post(VERIFY, json=verify, headers=headers)).status_code == 200
    assert (await client.post(VERIFY, json=verify, headers=headers)).status_code == 200
    await db_session.refresh(user)
    assert (
        user.email == EMAIL and user.password_hash == password_hash and user.session_version == 0
    )

    login = await client.post(
        "/api/auth/login", json={"email": EMAIL.upper(), "password": PASSWORD}
    )
    assert login.status_code == 200, login.text
    assert login.json()["user_id"] == user_id
    new_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    me = await client.get("/api/auth/me", headers=new_headers)
    assert me.json()["needs_signin_email"] is False
    assert me.json()["email"] == EMAIL
    player = await client.get("/api/users/me/player", headers=new_headers)
    assert player.json()["id"] == player_id
    assert (
        await client.post("/api/auth/login", json={"email": EMAIL, "password": "wrong"})
    ).status_code == 401
    assert (
        await client.post(
            "/api/auth/login", json={"phone_number": "+15550100101", "password": PASSWORD}
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_expiry_resend_and_legacy_email_conflict(client, db_session, monkeypatch):
    user_id, headers = await make_account(db_session, "+15550100103")
    existing_id, _ = await make_account(db_session, "+15550100104", EMAIL.upper())
    values = iter(["123456", "234567", "345678"])
    monkeypatch.setattr(auth_service, "generate_verification_code", lambda: next(values))

    async def request(email):
        return await client.post(
            REQUEST, json={"email": email, "current_password": PASSWORD}, headers=headers
        )

    async def verify(email, code):
        return await client.post(VERIFY, json={"email": email, "code": code}, headers=headers)

    assert (await request(EMAIL)).status_code == 200
    assert (await request(EMAIL)).status_code == 200
    assert (await verify(EMAIL, "123456")).status_code == 400
    existing = await verify(EMAIL, "234567")
    assert existing.status_code == 409
    assert (await db_session.get(User, existing_id)).email == EMAIL.upper()
    assert (await db_session.get(User, user_id)).email is None

    new_email = "new@example.com"
    assert (await request(new_email)).status_code == 200
    record = await read_code(db_session, user_id)
    record.expires_at = (utcnow() - timedelta(minutes=1)).isoformat()
    await db_session.commit()
    assert (await verify(new_email, "345678")).status_code == 400
    assert (await db_session.get(User, user_id)).email is None
