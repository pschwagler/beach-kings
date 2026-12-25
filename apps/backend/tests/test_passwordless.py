"""Passwordless credentials never double as password resets or account edits."""

from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from backend.database.models import AuthDeliveryJob, VerificationCode, Player
from backend.services import rate_limiting_service, youth_safety_service
from backend.services.auth import passwordless as pw, auth_delivery_worker
from backend.services.platform import email_service

pytestmark = pytest.mark.asyncio
EMAIL = "player@example.com"
KEY = "a" * 43


@pytest.fixture(autouse=True)
def checks(monkeypatch):
    monkeypatch.setattr(
        rate_limiting_service, "record_verification_failure", AsyncMock(return_value=False)
    )
    monkeypatch.setattr(rate_limiting_service, "clear_verification_failures", AsyncMock())


def signup():
    facts = youth_safety_service.evaluate_gate(
        country_code="US",
        region_code="NY",
        declared_band="junior",
        assurance_source="self_declared",
        declaration_source="self_declared",
        guardian_consent=True,
    )
    return pw.Start(
        email=EMAIL,
        full_name="Jamie Park",
        eligibility_token=youth_safety_service.create_eligibility_token(facts),
    )


def finish(proof, key=KEY):
    return pw.Finish(email=EMAIL, browser_key=key, proof=proof)


async def current(db):
    return await db.scalar(select(VerificationCode).where(VerificationCode.used.is_(False)))


async def test_link_and_code_share_one_use(db_session, monkeypatch):
    db = db_session
    await pw.issue(db, EMAIL, signup(), KEY)
    row = await current(db)
    assert row.email is None and row.email_link_address is None and row.phone_number is None
    send = AsyncMock(return_value=True)
    monkeypatch.setattr(email_service, "_send_code_email", send)
    job = await db.scalar(select(AuthDeliveryJob))
    assert await auth_delivery_worker.process_job(db, job) == "delivered"
    body = send.await_args.args[2]
    assert (
        row.code in body
        and "/email-confirm#" + row.signin_state["link"] in body
        and KEY not in body
    )
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(row.signin_state["link"], "b" * 43))
    user, new = await pw.consume(db, EMAIL, finish(row.signin_state["link"]))
    assert new and user["profile_is_private"] and not user["show_game_history"]
    assert not user["password_hash"]
    assert (
        await db.scalar(select(Player).where(Player.user_id == user["id"]))
    ).full_name == "Jamie Park"
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(row.code))
    await pw.issue(db, EMAIL, pw.Start(email=EMAIL), KEY)
    login, new = await pw.consume(db, EMAIL, finish((await current(db)).code))
    assert not new and login["id"] == user["id"]


async def test_unknown_login_and_resend(db_session):
    db = db_session
    await pw.issue(db, EMAIL, pw.Start(email=EMAIL), KEY)
    assert await current(db) is None
    await pw.issue(db, EMAIL, signup(), KEY)
    old = (await current(db)).signin_state["link"]
    await pw.issue(db, EMAIL, signup(), "b" * 43)
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(old))
    row = await current(db)
    row.expires_at = "2000-01-01T00:00:00+00:00"
    await db.commit()
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(row.code, "b" * 43))


async def test_app_login_delivery_is_device_bound(db_session, monkeypatch):
    db = db_session
    await pw.issue(db, EMAIL, signup(), KEY)
    account, _ = await pw.consume(db, EMAIL, finish((await current(db)).code))
    await pw.issue(db, EMAIL, pw.Start(email=EMAIL, client="app"), KEY)
    row = await current(db)
    send = AsyncMock(return_value=True)
    monkeypatch.setattr(email_service, "_send_code_email", send)
    job = await db.scalar(
        select(AuthDeliveryJob).where(AuthDeliveryJob.verification_code_id == row.id)
    )
    assert await auth_delivery_worker.process_job(db, job) == "delivered"
    link = "/email-confirm#login." + row.signin_state["link"]
    for content in [send.await_args.args[2], send.await_args.kwargs["html"]]:
        assert link in content and row.code in content and KEY not in content
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(row.signin_state["link"], "b" * 43))
    user, new = await pw.consume(db, EMAIL, finish(row.signin_state["link"]))
    assert user["id"] == account["id"] and not new
    with pytest.raises(HTTPException):
        await pw.consume(db, EMAIL, finish(row.code))
