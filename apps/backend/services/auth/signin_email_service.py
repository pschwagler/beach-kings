"""Attach a verified email to an existing legacy phone account."""

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.models import User, VerificationCode
from backend.services import auth_service, user_service
from backend.utils.datetime_utils import utcnow


def needs_signin_email(user: dict) -> bool:
    return bool(
        user.get("phone_number")
        and not user.get("email")
        and user.get("is_verified")
        and user.get("password_hash")
        and not user.get("google_id")
        and not user.get("apple_id")
        and not user.get("deleted_at")
        and not user.get("deletion_scheduled_at")
        and user_service.effective_moderation_status(user) == "active"
    )


async def lock_eligible_account(session: AsyncSession, user_id: int) -> User:
    user = await session.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None or not needs_signin_email(user_service._user_to_dict(user)):
        raise HTTPException(
            409, "Your account already has a sign-in method or can’t be updated here."
        )
    return user


async def was_verified(session: AsyncSession, user_id: int, email: str, code: str) -> bool:
    return (
        await session.scalar(
            select(VerificationCode.id)
            .where(
                VerificationCode.email_link_user_id == user_id,
                VerificationCode.email_link_address == email,
                VerificationCode.code == code,
                VerificationCode.used.is_(True),
                VerificationCode.expires_at > utcnow().isoformat(),
            )
            .limit(1)
        )
        is not None
    )


async def attach_verified_email(session: AsyncSession, user: User, email: str, code: str) -> bool:
    # Account lock serializes a resend with verification and prevents replacing an
    # email set by another transaction. A code from signup/recovery cannot match.
    consumed = await session.scalar(
        update(VerificationCode)
        .where(
            VerificationCode.email_link_user_id == user.id,
            VerificationCode.email_link_address == email,
            VerificationCode.code == code,
            VerificationCode.used.is_(False),
            VerificationCode.expires_at > utcnow().isoformat(),
        )
        .values(used=True)
        .returning(VerificationCode.id)
    )
    if consumed is None:
        return False

    conflict = "That email is already linked to an account. Use a different email."
    # Login looks up normalized legacy addresses, including historical rows
    # that were saved without normalizing case or whitespace.
    if await user_service.get_user_by_email(session, email):
        await session.rollback()
        raise HTTPException(409, conflict)

    user.email = email
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(409, conflict) from exc
    return True


def normalize_link_email(email: str) -> str:
    try:
        return auth_service.normalize_email(email)
    except ValueError as exc:
        raise HTTPException(422, "Enter a valid email address.") from exc
