"""
Placeholder player service layer.

Handles CRUD operations for placeholder players: creation, listing,
deletion (with match reassignment), placeholder detection for
is_ranked enforcement, invite details, and claim/merge flows.
"""

import re
import secrets
import logging
from datetime import timedelta
from typing import Optional

from backend.services.players.gender_inference import infer_gender_from_name

from backend.utils.constants import APP_NAME
from backend.utils.datetime_utils import utcnow
from backend.utils.frontend_url import build_invite_url
from backend.utils.slugify import slugify

from sqlalchemy import select, and_, or_, func, update, delete
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.models import (
    Player,
    PlayerInvite,
    InviteStatus,
    LeagueMember,
    Match,
    League,
    Session,
    SessionParticipant,
    NotificationType,
    TeamTournament,
    TeamTournamentTeam,
)
from backend.models.schemas import (
    PlaceholderPlayerResponse,
    PlaceholderListItem,
    PlaceholderListResponse,
    DeletePlaceholderResponse,
    InviteUrlResponse,
    InviteDetailsResponse,
    ClaimInviteResponse,
)

logger = logging.getLogger(__name__)

# --- Module-level constants ---

UNKNOWN_PLAYER_NAME = "Unknown Player"
"""Sentinel name for the system player that replaces deleted placeholders."""

MATCH_PLAYER_FK_COLS = [
    "team1_player1_id",
    "team1_player2_id",
    "team2_player1_id",
    "team2_player2_id",
]
"""The four FK columns on the Match table that reference players."""

# E.164-ish: optional +, then 7–15 digits
_PHONE_RE = re.compile(r"^\+?\d{7,15}$")


# --- Custom exceptions ---


class InviteNotFoundError(ValueError):
    """Raised when an invite token does not match any record."""


class InviteAlreadyClaimedError(ValueError):
    """Raised when an invite has already been claimed."""


class PlaceholderNotFoundError(ValueError):
    """Raised when a placeholder player cannot be found."""


class MergeConflictError(ValueError):
    """Raised when a merge would duplicate a player in a match or tournament."""


class PlaceholderTournamentConflictError(ValueError):
    """Raised when deleting a guest would break a tournament roster."""


def _tournament_team_slots(player_id: int):
    return or_(
        TeamTournamentTeam.player1_id == player_id, TeamTournamentTeam.player2_id == player_id
    )


async def _is_on_tournament_roster(session: AsyncSession, player_id: int) -> bool:
    team_id = await session.scalar(
        select(TeamTournamentTeam.id).where(_tournament_team_slots(player_id)).limit(1)
    )
    return team_id is not None


async def _lock_tournaments_for_player(session: AsyncSession, player_id: int) -> tuple[int, ...]:
    """Serialize identity changes with scoring and roster edits."""
    tournament_ids = await session.scalars(
        select(TeamTournament.id)
        .where(
            TeamTournament.id.in_(
                select(TeamTournamentTeam.tournament_id).where(_tournament_team_slots(player_id))
            )
        )
        .order_by(TeamTournament.id)
        .with_for_update()
    )
    return tuple(tournament_ids)


async def create_placeholder(
    session: AsyncSession,
    name: str,
    created_by_player_id: int,
    phone_number: Optional[str] = None,
    league_id: Optional[int] = None,
    gender: Optional[str] = None,
    level: Optional[str] = None,
) -> PlaceholderPlayerResponse:
    """
    Create a placeholder player with an associated invite link.

    Args:
        session: Database session
        name: Display name for the placeholder
        created_by_player_id: Player ID of the creator
        phone_number: Optional phone number for SMS invite
        league_id: Optional league to add the placeholder to as a member
        gender: Optional gender (male/female)
        level: Optional skill level

    Returns:
        PlaceholderPlayerResponse with player_id, name, invite_token, invite_url
    """
    # Validate name
    name = name.strip()
    if not name:
        raise ValueError("Placeholder name cannot be empty")
    if len(name) > 100:
        raise ValueError("Placeholder name must be 100 characters or fewer")

    # Validate phone number format if provided
    if phone_number is not None:
        phone_number = phone_number.strip()
        if phone_number and not _PHONE_RE.match(phone_number):
            raise ValueError(
                "Invalid phone number format. Expected 7-15 digits, optionally prefixed with +"
            )

    # Best-effort gender inference when gender is not explicitly provided
    if gender is None:
        gender = await infer_gender_from_name(name)

    # Create the placeholder player record
    player = Player(
        full_name=name,
        is_placeholder=True,
        created_by_player_id=created_by_player_id,
        user_id=None,
        gender=gender,
        level=level,
    )
    session.add(player)
    await session.flush()

    # Generate unique invite token and create invite
    token = secrets.token_urlsafe(32)
    invite = PlayerInvite(
        player_id=player.id,
        invite_token=token,
        created_by_player_id=created_by_player_id,
        phone_number=phone_number,
        status=InviteStatus.PENDING.value,
    )
    session.add(invite)

    # If league_id provided, add placeholder as a league member
    if league_id is not None:
        league_member = LeagueMember(
            league_id=league_id,
            player_id=player.id,
            role="placeholder",
            created_by=created_by_player_id,
        )
        session.add(league_member)

    await session.commit()
    await session.refresh(player)

    invite_url = build_invite_url(token)
    logger.info(
        "Created placeholder player %d '%s' by player %d",
        player.id,
        name,
        created_by_player_id,
    )

    return PlaceholderPlayerResponse(
        player_id=player.id,
        name=name,
        invite_token=token,
        invite_url=invite_url,
    )


async def list_placeholders(
    session: AsyncSession,
    creator_player_id: int,
) -> PlaceholderListResponse:
    """
    List all placeholder players created by a given player.

    Each item includes the placeholder's match count (across all 4 player FK
    columns on the matches table).

    Args:
        session: Database session
        creator_player_id: Player ID of the creator

    Returns:
        PlaceholderListResponse with list of PlaceholderListItem
    """
    # Query placeholders with their invites
    stmt = (
        select(Player, PlayerInvite)
        .join(PlayerInvite, PlayerInvite.player_id == Player.id)
        .where(
            and_(
                Player.is_placeholder.is_(True),
                PlayerInvite.created_by_player_id == creator_player_id,
            )
        )
        .order_by(Player.created_at.desc())
    )
    result = await session.execute(stmt)
    rows = result.all()

    # Batch-fetch match counts for all placeholders in a single query
    player_ids = [player.id for player, _ in rows]
    match_counts: dict[int, int] = {}
    if player_ids:
        match_counts = await _batch_count_matches(session, player_ids)

    items = []
    for player, invite in rows:
        invite_url = build_invite_url(invite.invite_token)
        items.append(
            PlaceholderListItem(
                player_id=player.id,
                name=player.full_name,
                phone_number=invite.phone_number,
                match_count=match_counts.get(player.id, 0),
                invite_token=invite.invite_token,
                invite_url=invite_url,
                status=invite.status,
                created_at=player.created_at.isoformat() if player.created_at else "",
            )
        )

    return PlaceholderListResponse(placeholders=items)


async def delete_placeholder(
    session: AsyncSession,
    player_id: int,
    creator_player_id: int,
) -> DeletePlaceholderResponse:
    """
    Delete a placeholder player, reassigning its matches to "Unknown Player".

    Steps:
      1. Verify placeholder exists and belongs to the creator
      2. Find the system "Unknown Player" record
      3. Reassign all match FK columns referencing this placeholder
      4. Set affected matches is_ranked=false
      5. Delete LeagueMember rows for the placeholder
      6. Delete the placeholder Player (cascades to PlayerInvite)

    Args:
        session: Database session
        player_id: ID of the placeholder to delete
        creator_player_id: Player ID of the requesting user (must be creator)

    Returns:
        DeletePlaceholderResponse with affected_matches count

    Raises:
        ValueError: If player not found or not a placeholder
        PermissionError: If creator_player_id doesn't match
    """
    from backend.services.stats.stats_calc_data import lock_stats_player_references

    # Share lock ordering with claim_invite before touching matches or invites.
    await lock_stats_player_references(session, merging=True)
    # Verify placeholder exists and is owned by the caller
    result = await session.execute(
        select(Player)
        .where(
            and_(
                Player.id == player_id,
                Player.is_placeholder.is_(True),
            )
        )
        .with_for_update()
    )
    placeholder = result.scalar_one_or_none()
    if placeholder is None:
        raise ValueError("Placeholder player not found")
    if placeholder.created_by_player_id != creator_player_id:
        raise PermissionError("You can only delete placeholders you created")
    if await _is_on_tournament_roster(session, player_id):
        raise PlaceholderTournamentConflictError(
            "This guest is on a tournament roster and cannot be deleted."
        )

    # Find the system "Unknown Player" record
    unknown_result = await session.execute(
        select(Player).where(
            and_(
                Player.full_name == UNKNOWN_PLAYER_NAME,
                Player.status == "system",
            )
        )
    )
    unknown_player = unknown_result.scalar_one_or_none()
    if unknown_player is None:
        # Create the system record if it doesn't exist yet
        unknown_player = Player(
            full_name=UNKNOWN_PLAYER_NAME,
            user_id=None,
            is_placeholder=False,
            status="system",
        )
        session.add(unknown_player)
        await session.flush()

    unknown_id = unknown_player.id

    # Find all matches referencing this placeholder (any of the 4 FK columns)
    match_condition = or_(*(getattr(Match, col) == player_id for col in MATCH_PLAYER_FK_COLS))
    count_result = await session.execute(select(func.count(Match.id)).where(match_condition))
    affected_count = count_result.scalar() or 0

    # Reassign each FK column and mark affected matches as unranked
    for col_name in MATCH_PLAYER_FK_COLS:
        await session.execute(
            update(Match)
            .where(getattr(Match, col_name) == player_id)
            .values(**{col_name: unknown_id, "is_ranked": False})
        )

    # Delete league memberships for the placeholder
    await session.execute(delete(LeagueMember).where(LeagueMember.player_id == player_id))

    # Delete session participations for the placeholder
    await session.execute(
        delete(SessionParticipant).where(SessionParticipant.player_id == player_id)
    )

    # Delete the placeholder player (cascades to PlayerInvite)
    await session.execute(delete(Player).where(Player.id == player_id))

    await session.commit()
    logger.info(
        "Deleted placeholder %d, reassigned %d matches to Unknown Player",
        player_id,
        affected_count,
    )

    return DeletePlaceholderResponse(affected_matches=affected_count)


async def check_match_has_placeholders(
    session: AsyncSession,
    player_ids: list[int],
) -> bool:
    """
    Check if any of the given player IDs are placeholder players.

    Args:
        session: Database session
        player_ids: List of player IDs to check

    Returns:
        True if any player is a placeholder, False otherwise
    """
    if not player_ids:
        return False

    result = await session.execute(
        select(func.count(Player.id)).where(
            and_(
                Player.id.in_(player_ids),
                Player.is_placeholder.is_(True),
            )
        )
    )
    count = result.scalar() or 0
    return count > 0


async def _count_matches_for_player(
    session: AsyncSession,
    player_id: int,
) -> int:
    """
    Count total matches where a player appears in any of the 4 FK columns.

    Args:
        session: Database session
        player_id: Player ID to count matches for

    Returns:
        Number of matches involving this player
    """
    condition = or_(*(getattr(Match, col) == player_id for col in MATCH_PLAYER_FK_COLS))
    result = await session.execute(select(func.count(Match.id)).where(condition))
    return result.scalar() or 0


async def _batch_count_matches(
    session: AsyncSession,
    player_ids: list[int],
) -> dict[int, int]:
    """
    Batch-count matches for multiple players in a single query.

    Uses UNION ALL of the 4 FK columns, then GROUP BY player_id.

    Args:
        session: Database session
        player_ids: List of player IDs to count matches for

    Returns:
        Dict mapping player_id → match count
    """
    if not player_ids:
        return {}

    from sqlalchemy import union_all

    # Build a subquery that unions all 4 FK columns
    subqueries = []
    for col_name in MATCH_PLAYER_FK_COLS:
        col = getattr(Match, col_name)
        subqueries.append(
            select(col.label("player_id"), Match.id.label("match_id")).where(col.in_(player_ids))
        )

    combined = union_all(*subqueries).subquery()
    pid_col = combined.c.player_id
    mid_col = combined.c.match_id

    stmt = select(pid_col, func.count(func.distinct(mid_col))).group_by(pid_col)
    result = await session.execute(stmt)
    return {row[0]: row[1] for row in result.all()}


# ============================================================================
# Invite Details & Claim/Merge
# ============================================================================


async def get_invite_url_by_player_id(
    session: AsyncSession,
    player_id: int,
) -> InviteUrlResponse:
    """
    Get the invite URL for a placeholder player by their player ID.

    Looks up the most recent pending invite for the given player.

    Args:
        session: Database session
        player_id: The placeholder player's ID

    Returns:
        InviteUrlResponse with the invite URL

    Raises:
        InviteNotFoundError: If no pending invite exists for this player
    """
    stmt = (
        select(PlayerInvite)
        .where(
            and_(
                PlayerInvite.player_id == player_id,
                PlayerInvite.status == InviteStatus.PENDING.value,
            )
        )
        .order_by(PlayerInvite.id.desc())
        .limit(1)
    )
    result = await session.execute(stmt)
    invite = result.scalar_one_or_none()
    if invite is None:
        raise InviteNotFoundError("No pending invite found for this player")

    invite_url = build_invite_url(invite.invite_token)
    return InviteUrlResponse(invite_url=invite_url)


async def record_invite_progress(
    session: AsyncSession, token: str, stage: str, platform: str, user_id: int | None
) -> None:
    """Record each milestone once, even if the original tab and app both report it."""
    now = utcnow()
    values = {
        "opened_at": func.coalesce(PlayerInvite.opened_at, now),
        "opened_on": func.coalesce(PlayerInvite.opened_on, platform),
    }
    if stage != "opened":
        values["auth_started_at"] = func.coalesce(PlayerInvite.auth_started_at, now)
    eligible = PlayerInvite.status == InviteStatus.PENDING.value
    if stage in ("authenticated", "email_verified"):
        if user_id is None:
            return
        # A fast auto-claim may commit before the client observation arrives.
        eligible = or_(
            eligible,
            and_(
                PlayerInvite.claimed_by_user_id == user_id,
                PlayerInvite.claimed_at >= now - timedelta(minutes=1),
            ),
        )
        values["authenticated_at"] = func.coalesce(PlayerInvite.authenticated_at, now)
        if stage == "email_verified":
            values["email_verified_at"] = func.coalesce(PlayerInvite.email_verified_at, now)
    milestone = {
        "opened": PlayerInvite.opened_at,
        "started": PlayerInvite.auth_started_at,
        "authenticated": PlayerInvite.authenticated_at,
        "email_verified": PlayerInvite.email_verified_at,
    }[stage]
    await session.execute(
        update(PlayerInvite)
        .where(PlayerInvite.invite_token == token, eligible, milestone.is_(None))
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    await session.commit()


async def get_invite_details(
    session: AsyncSession,
    token: str,
) -> InviteDetailsResponse:
    """
    Retrieve public-facing invite details for the landing page.

    Looks up the invite by token, resolves the placeholder name, inviter
    name, match count, and league names.

    Args:
        session: Database session
        token: The unique invite token from the URL

    Returns:
        InviteDetailsResponse with inviter_name, placeholder_name, match_count,
        league_names, and status

    Raises:
        InviteNotFoundError: If token is not found
    """
    # Load invite with placeholder and creator players
    stmt = (
        select(PlayerInvite, Player)
        .join(Player, Player.id == PlayerInvite.player_id)
        .where(PlayerInvite.invite_token == token)
    )
    result = await session.execute(stmt)
    row = result.first()
    if row is None:
        raise InviteNotFoundError("Invite not found")

    invite, placeholder = row

    # A completed invite points at the claimant, whose other matches and
    # memberships do not belong in the public invite preview.
    if invite.status == InviteStatus.CLAIMED.value:
        return InviteDetailsResponse(
            inviter_name="",
            placeholder_name="",
            match_count=0,
            league_names=[],
            status=invite.status,
        )

    # Resolve inviter name
    inviter_name = "Unknown"
    if invite.created_by_player_id:
        creator = await session.get(Player, invite.created_by_player_id)
        if creator:
            inviter_name = creator.full_name

    # Count matches for the placeholder
    match_count = await _count_matches_for_player(session, placeholder.id)

    # Only public scores, oriented to the recipient. Never expose other players.
    scores = await session.scalars(
        select(Match)
        .join(Session, Match.session_id == Session.id)
        .outerjoin(League, Session.league_id == League.id)
        .where(
            Match.is_public.is_(True),
            Session.status.in_(["SUBMITTED", "EDITED"]),
            or_(Session.league_id.is_(None), League.is_public.is_(True)),
            or_(*(getattr(Match, col) == placeholder.id for col in MATCH_PLAYER_FK_COLS)),
        )
        .order_by(Match.id.desc())
        .limit(3)
    )
    preview = [
        (game.team1_score, game.team2_score)
        if placeholder.id in (game.team1_player1_id, game.team1_player2_id)
        else (game.team2_score, game.team1_score)
        for game in scores
    ]

    # Get league names via LeagueMember → League
    league_stmt = (
        select(League.name)
        .join(LeagueMember, LeagueMember.league_id == League.id)
        .where(LeagueMember.player_id == placeholder.id)
    )
    league_result = await session.execute(league_stmt)
    league_names = [row[0] for row in league_result.all()]

    return InviteDetailsResponse(
        inviter_name=inviter_name,
        placeholder_name=placeholder.full_name,
        match_count=match_count,
        league_names=league_names,
        scores=preview,
        status=invite.status,
    )


async def merge_placeholder_into_player(
    session: AsyncSession,
    placeholder_id: int,
    target_player_id: int,
    *,
    tournament_ids: tuple[int, ...] | None = None,
) -> dict:
    """
    Merge a placeholder player into an existing real player in a single transaction.

    Steps:
      1. Reject if any match contains both placeholder and target (data entry error)
      2. Reject duplicate tournament players and transfer roster and match FKs to target
      3. Transfer match created_by references
      4. Transfer session_participants (skip duplicates)
      5. Transfer league memberships (skip duplicates)
      6. Delete placeholder

    Args:
        session: Database session
        placeholder_id: ID of the placeholder player being merged away
        target_player_id: ID of the real player absorbing the placeholder
        tournament_ids: Tournament rows already locked by the caller, if available

    Returns:
        Dict with transferred_matches (int)

    Raises:
        MergeConflictError: If a match or tournament contains both players
    """
    from backend.services.players.user_service import delete_player_stats

    if tournament_ids is None:
        tournament_ids = await _lock_tournaments_for_player(session, placeholder_id)
    if tournament_ids:
        tournament_conflict = await session.scalar(
            select(TeamTournamentTeam.id)
            .where(
                TeamTournamentTeam.tournament_id.in_(tournament_ids),
                _tournament_team_slots(target_player_id),
            )
            .limit(1)
        )
        if tournament_conflict is not None:
            raise MergeConflictError(
                "Your player profile already appears in a tournament with this guest, "
                "so you can’t claim their profile."
            )

    # Reject if placeholder and target both appear in any match.
    placeholder_condition = or_(
        *(getattr(Match, col) == placeholder_id for col in MATCH_PLAYER_FK_COLS)
    )
    target_condition = or_(
        *(getattr(Match, col) == target_player_id for col in MATCH_PLAYER_FK_COLS)
    )
    conflict_stmt = select(Match.id).where(and_(placeholder_condition, target_condition))
    conflict_result = await session.execute(conflict_stmt)
    conflicting_match_ids = [row[0] for row in conflict_result.all()]

    if conflicting_match_ids:
        match_count = len(conflicting_match_ids)
        match_label = "match" if match_count == 1 else "matches"
        raise MergeConflictError(
            f"Your player profile already appears in {match_count} {match_label} with or "
            "against this player, so you can’t claim their profile."
        )

    # Transfer roster FKs while preserving team identities, schedules and results.
    if tournament_ids:
        for column in (TeamTournamentTeam.player1_id, TeamTournamentTeam.player2_id):
            await session.execute(
                update(TeamTournamentTeam)
                .where(
                    TeamTournamentTeam.tournament_id.in_(tournament_ids), column == placeholder_id
                )
                .values({column: target_player_id})
            )
        await session.execute(
            update(TeamTournament)
            .where(TeamTournament.id.in_(tournament_ids))
            .values(
                updated_at=func.greatest(
                    func.clock_timestamp(), TeamTournament.updated_at + timedelta(microseconds=1)
                )
            )
        )

    # 2. Transfer match FKs from placeholder to target
    transferred = 0
    for col_name in MATCH_PLAYER_FK_COLS:
        col = getattr(Match, col_name)
        stmt = update(Match).where(col == placeholder_id).values(**{col_name: target_player_id})
        result = await session.execute(stmt)
        transferred += result.rowcount

    # 3. Transfer match created_by
    await session.execute(
        update(Match).where(Match.created_by == placeholder_id).values(created_by=target_player_id)
    )

    # 4. Transfer session_participants (skip if target already in that session)
    sp_stmt = select(SessionParticipant).where(SessionParticipant.player_id == placeholder_id)
    sp_result = await session.execute(sp_stmt)
    placeholder_sps = sp_result.scalars().all()

    for sp in placeholder_sps:
        # Check if target already participates in this session
        existing = await session.execute(
            select(SessionParticipant.id).where(
                and_(
                    SessionParticipant.session_id == sp.session_id,
                    SessionParticipant.player_id == target_player_id,
                )
            )
        )
        if existing.scalar_one_or_none() is not None:
            # Duplicate — delete placeholder's row
            await session.execute(delete(SessionParticipant).where(SessionParticipant.id == sp.id))
        else:
            # Transfer to target
            await session.execute(
                update(SessionParticipant)
                .where(SessionParticipant.id == sp.id)
                .values(player_id=target_player_id)
            )

    # 5. Transfer league memberships (skip if target already a member)
    lm_stmt = select(LeagueMember).where(LeagueMember.player_id == placeholder_id)
    lm_result = await session.execute(lm_stmt)
    placeholder_lms = lm_result.scalars().all()

    for lm in placeholder_lms:
        existing = await session.execute(
            select(LeagueMember.id).where(
                and_(
                    LeagueMember.league_id == lm.league_id,
                    LeagueMember.player_id == target_player_id,
                )
            )
        )
        if existing.scalar_one_or_none() is not None:
            # Target already in this league — delete placeholder's membership
            await session.execute(delete(LeagueMember).where(LeagueMember.id == lm.id))
        else:
            # Transfer membership to target with role "member"
            await session.execute(
                update(LeagueMember)
                .where(LeagueMember.id == lm.id)
                .values(player_id=target_player_id, role="member")
            )

    # Computed stats reference both players in a pairing. The post-claim
    # recalculation rebuilds them from the matches transferred above.
    await delete_player_stats(session, placeholder_id)

    # 6. Repoint invite records to target player (preserves audit trail
    #    before CASCADE would delete them) and delete placeholder
    await session.execute(
        update(PlayerInvite)
        .where(PlayerInvite.player_id == placeholder_id)
        .values(player_id=target_player_id)
    )
    await session.execute(delete(Player).where(Player.id == placeholder_id))

    logger.info(
        "Merged placeholder %d → player %d: %d matches transferred",
        placeholder_id,
        target_player_id,
        transferred,
    )

    return {"transferred_matches": transferred}


async def flip_ranked_status_for_resolved_matches(
    session: AsyncSession,
    player_id: int,
) -> int:
    """
    Flip is_ranked to True for matches where all 4 players are now real.

    After a placeholder is claimed/merged, check every match involving
    the given player_id. If none of the 4 player FK columns reference
    a placeholder, set is_ranked=True.

    Args:
        session: Database session
        player_id: The player whose matches should be checked

    Returns:
        Count of matches flipped from unranked to ranked
    """
    # Find all unranked matches involving this player
    match_condition = or_(
        Match.team1_player1_id == player_id,
        Match.team1_player2_id == player_id,
        Match.team2_player1_id == player_id,
        Match.team2_player2_id == player_id,
    )
    stmt = select(Match).where(and_(match_condition, Match.is_ranked.is_(False)))
    result = await session.execute(stmt)
    matches = result.scalars().all()

    flipped = 0
    for match in matches:
        # Collect all 4 player IDs in this match
        all_player_ids = [
            match.team1_player1_id,
            match.team1_player2_id,
            match.team2_player1_id,
            match.team2_player2_id,
        ]
        # Only flip to ranked when user originally intended ranked and no placeholders remain
        has_placeholder = await check_match_has_placeholders(session, all_player_ids)
        if not has_placeholder and match.ranked_intent:
            await session.execute(update(Match).where(Match.id == match.id).values(is_ranked=True))
            flipped += 1

    if flipped:
        logger.info(
            "Flipped %d match(es) to ranked for player %d",
            flipped,
            player_id,
        )

    return flipped


async def claim_invite(
    session: AsyncSession,
    token: str,
    claiming_user_id: int,
) -> ClaimInviteResponse:
    """
    Orchestrate the full invite claim flow.

    Handles two paths:
      - **No existing player**: The placeholder becomes the claiming user's player
        (user_id set, is_placeholder flipped to False).
      - **Has existing player (merge)**: Match, session, league and tournament references are
        transferred from the placeholder to the existing player.

    After either path: flip ranked status on affected matches, update invite
    status, enqueue stats recalc, and create a notification for the invite
    creator.

    Args:
        session: Database session
        token: The unique invite token
        claiming_user_id: The authenticated user's ID

    Returns:
        ClaimInviteResponse with success, message, player_id, warnings,
        redirect_url

    Raises:
        InviteNotFoundError: If token not found
        InviteAlreadyClaimedError: If invite already claimed
        PlaceholderNotFoundError: If placeholder player not found
    """
    from backend.services import data_service, notification_service
    from backend.services.stats.stats_calc_data import lock_stats_player_references
    from backend.services.stats.stats_queue import get_stats_queue

    # Serialize changes to player identity with stats rebuilds and other claims.
    # Two teammates claiming together must see each other's updated ranked state.
    await lock_stats_player_references(session, merging=True)

    # Recheck ownership after any in-flight claim of this same link commits.
    invite_result = await session.execute(
        select(PlayerInvite).where(PlayerInvite.invite_token == token).with_for_update()
    )
    invite = invite_result.scalar_one_or_none()
    if invite is None:
        raise InviteNotFoundError("Invite not found")
    if invite.status == InviteStatus.CLAIMED.value:
        if invite.claimed_by_user_id == claiming_user_id:
            return ClaimInviteResponse(
                success=True,
                message="Your account has already claimed this invite.",
                player_id=invite.player_id,
            )
        raise InviteAlreadyClaimedError("Invite has already been claimed")

    placeholder_id = invite.player_id
    tournament_ids = await _lock_tournaments_for_player(session, placeholder_id)

    # Load the placeholder player
    placeholder = await session.get(Player, placeholder_id, populate_existing=True)
    if placeholder is None or not placeholder.is_placeholder:
        raise PlaceholderNotFoundError("Placeholder player not found")

    # 2. Check if claiming user already has a player profile
    existing_player = await data_service.get_player_by_user_id(session, claiming_user_id)

    target_player_id: int

    if existing_player is None:
        # --- No existing player path ---
        # Convert the placeholder into the user's real player
        await session.execute(
            update(Player)
            .where(Player.id == placeholder_id)
            .values(user_id=claiming_user_id, is_placeholder=False)
        )
        await session.execute(
            update(LeagueMember)
            .where(LeagueMember.player_id == placeholder_id, LeagueMember.role == "placeholder")
            .values(role="member")
        )
        target_player_id = placeholder_id
    else:
        # --- Merge path (raises MergeConflictError for a duplicate match or roster player) ---
        target_player_id = existing_player["id"]
        await merge_placeholder_into_player(
            session, placeholder_id, target_player_id, tournament_ids=tournament_ids
        )

    # 3. Flip ranked status on affected matches
    flipped = await flip_ranked_status_for_resolved_matches(session, target_player_id)
    if flipped:
        logger.info("Flipped %d match(es) to ranked after claim", flipped)

    # 4. Update invite record
    await session.execute(
        update(PlayerInvite)
        .where(PlayerInvite.id == invite.id)
        .values(
            status=InviteStatus.CLAIMED.value,
            claimed_by_user_id=claiming_user_id,
            claimed_at=utcnow(),
        )
    )

    # 5. Collect affected league IDs for stats recalc
    league_stmt = select(LeagueMember.league_id).where(LeagueMember.player_id == target_player_id)
    league_result = await session.execute(league_stmt)
    affected_league_ids = [row[0] for row in league_result.all()]

    # Persist the required rebuild with the merge. A running rebuild needs
    # a follow-up job even if it finishes just after this claim.
    queue = get_stats_queue()
    await queue.stage_calculation(session, "global", None)
    for league_id in sorted(affected_league_ids):
        await queue.stage_calculation(session, "league", league_id)
    await session.commit()

    # 7. Notify the invite creator
    if invite.created_by_player_id:
        creator = await session.get(Player, invite.created_by_player_id)
        if creator and creator.user_id:
            try:
                await notification_service.create_notification(
                    session=session,
                    user_id=creator.user_id,
                    type=NotificationType.PLACEHOLDER_CLAIMED.value,
                    title="Invite Claimed",
                    message=f"{placeholder.full_name} has claimed their invite and joined {APP_NAME}.",
                    data={
                        "placeholder_id": placeholder_id,
                        "claimed_by_user_id": claiming_user_id,
                    },
                    link_url=f"/player/{target_player_id}/{slugify(placeholder.full_name)}",
                )
                await session.commit()
            except Exception:
                logger.warning("Failed to create claim notification", exc_info=True)

    redirect_url = "/leagues" if affected_league_ids else "/dashboard"

    return ClaimInviteResponse(
        success=True,
        message="Invite claimed successfully.",
        player_id=target_player_id,
        warnings=None,
        redirect_url=redirect_url,
    )
