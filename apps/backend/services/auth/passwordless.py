"""Browser-bound, single-use email sign-in. No GET request consumes a credential."""

import secrets
from typing import Literal
from datetime import timedelta

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.models import AuthDeliveryJob, Player, User, VerificationCode
from backend.services import (
    auth_service,
    rate_limiting_service,
    user_service,
    youth_safety_service,
)
from backend.services.auth import auth_delivery_service
from backend.services.players.player_data import resolve_name_fields
from backend.utils.datetime_utils import utcnow


class Start(BaseModel):
    client: Literal["app", "web"] = "web"
    email: str = Field(max_length=254)
    eligibility_token: str | None = None
    full_name: str | None = Field(None, max_length=120)


class Finish(BaseModel):
    email: str = Field(max_length=254)
    browser_key: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    proof: str = Field(pattern=r"^([0-9]{6}|[A-Za-z0-9_-]{43})$")


def eligible(user: dict) -> bool:
    return bool(
        user["is_verified"]
        and not user["deleted_at"]
        and user_service.effective_moderation_status(user) == "active"
    )


async def issue(session: AsyncSession, email: str, payload: Start, browser_key: str) -> None:
    facts = {}
    if payload.eligibility_token:
        try:
            facts = youth_safety_service.account_values(
                youth_safety_service.decode_eligibility_token(payload.eligibility_token)
            )
        except youth_safety_service.YouthEligibilityError as exc:
            raise HTTPException(403, str(exc)) from exc
        if not resolve_name_fields(full_name=payload.full_name):
            raise HTTPException(422, "Enter your name.")

    # Serialize resends so two concurrent requests cannot leave two valid codes.
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtext(email))))
    user = await user_service.get_user_by_email(session, email)
    ambiguous = await session.scalar(
        select(User.id).where(func.lower(func.trim(User.email)) == email).offset(1).limit(1)
    )
    if ambiguous or (not user and not facts) or (user and not eligible(user)):
        await auth_delivery_service.enqueue_noop(session, channel="email", purpose="login")
        return

    await session.execute(
        update(VerificationCode)
        .where(VerificationCode.signin_address == email, VerificationCode.used.is_(False))
        .values(used=True)
    )
    code = VerificationCode(
        signin_address=email,
        signin_state={
            "browser": browser_key,
            "client": payload.client,
            "link": secrets.token_urlsafe(32),
            "account": user["id"] if user else None,
            "version": user["session_version"] if user else None,
        },
        name=payload.full_name if not user else None,
        code=auth_service.generate_verification_code(),
        expires_at=(utcnow() + timedelta(minutes=10)).isoformat(),
        **{k: v for k, v in facts.items() if k in VerificationCode.__table__.columns},
    )
    session.add(code)
    await session.flush()
    session.add(
        AuthDeliveryJob(
            channel="email",
            purpose="login",
            verification_code_id=code.id,
            idempotency_key=f"auth-code-{secrets.token_urlsafe(24)}",
        )
    )
    await session.commit()


async def consume(session: AsyncSession, email: str, payload: Finish) -> tuple[dict, bool]:
    invalid = HTTPException(
        400, "This link or code is invalid or expired. Use the latest email or request another."
    )
    row = await session.scalar(
        select(VerificationCode)
        .where(
            VerificationCode.signin_address == email,
            VerificationCode.used.is_(False),
            VerificationCode.expires_at > utcnow().isoformat(),
        )
        .with_for_update()
    )
    state = row.signin_state if row else None
    if (
        not state
        or not secrets.compare_digest(state["browser"], payload.browser_key)
        or not secrets.compare_digest(
            row.code if len(payload.proof) == 6 else state["link"], payload.proof
        )
    ):
        if await rate_limiting_service.record_verification_failure(email):
            if row:
                row.used = True
                await session.commit()
            raise HTTPException(429, "Too many attempts. Request a new email later.")
        raise invalid

    row.used = True
    # An existing-account proof must never transfer to another account, or
    # survive a session revocation. A signup proof cannot log into a racing signup.
    owners = (
        await session.scalars(
            select(User.id)
            .where(func.lower(func.trim(User.email)) == email)
            .limit(2)
            .with_for_update()
        )
    ).all()
    if len(owners) > 1:
        raise invalid
    existing = await user_service.get_user_by_email(session, email)
    new = state["account"] is None
    if new:
        names = resolve_name_fields(full_name=row.name)
        if not names or not row.age_group or existing:
            raise invalid
        junior = row.age_group == "junior"
        account = User(
            email=email,
            auth_provider="email",
            is_verified=True,
            age_group=row.age_group,
            eligibility_country=row.eligibility_country,
            eligibility_region=row.eligibility_region,
            age_assured_at=row.age_assured_at,
            guardian_consent=row.guardian_consent,
            age_assurance_source=row.age_assurance_source,
            age_declaration_source=row.age_declaration_source,
            profile_is_private=junior,
            show_game_history=not junior,
        )
        session.add(account)
        try:
            await session.flush()
            uid = account.id
            session.add(Player(user_id=uid, **names))
            await session.flush()
        except IntegrityError as exc:
            await session.rollback()
            raise invalid from exc
    else:
        if (
            not existing
            or existing["id"] != state["account"]
            or not eligible(existing)
            or existing["session_version"] != state["version"]
        ):
            raise invalid
        uid = existing["id"]
    await session.commit()
    await rate_limiting_service.clear_verification_failures(email)
    return existing or await user_service.get_user_by_id(session, uid), new
