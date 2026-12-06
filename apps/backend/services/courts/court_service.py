"""
Court discovery service — CRUD, search, nearby, slug generation.

Handles court listing with filters, detail retrieval, court submission,
and nearby-court calculations using haversine distance.
"""

import json
import logging
import math
import re
import unicodedata
from typing import Dict, List, Optional, Set, Tuple

from sqlalchemy import and_, case, delete, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from pydantic import ValidationError

from backend.database.models import (
    Court,
    CourtCheckIn,
    CourtEditSuggestion,
    CourtPhoto,
    CourtReview,
    CourtReviewPhoto,
    CourtReviewTag,
    CourtTag,
    League,
    LeagueHomeCourt,
    LeagueMember,
    Location,
    Match,
    Player,
    PlayerHomeCourt,
    Session,
    SessionStatus,
)
from backend.models.schemas import CourtEditSuggestionChanges
from backend.services import interaction_policy
from backend.services.players.player_data import lock_player_for_court_update
from backend.utils.geo_utils import calculate_distance_miles

logger = logging.getLogger(__name__)


class SuggestionResolutionConflictError(ValueError):
    """The suggestion was already resolved by another moderation action."""


class SuggestionResolutionValidationError(ValueError):
    """Stored or selected suggestion changes fail the court-edit contract."""


def _point_geojson(latitude: float, longitude: float) -> str:
    """Return canonical GeoJSON for a court pin."""
    return json.dumps({"type": "Point", "coordinates": [longitude, latitude]})


def _escape_like(value: str) -> str:
    """Escape LIKE-special characters (%, _) so they match literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _longitude_bounds_filter(west: float, east: float):
    """Build a longitude predicate, including bounds that cross the date line."""
    if west <= east:
        return and_(Court.longitude >= west, Court.longitude <= east)
    return or_(Court.longitude >= west, Court.longitude <= east)


# ---------------------------------------------------------------------------
# Slug helpers
# ---------------------------------------------------------------------------


def _slugify(text: str) -> str:
    """Convert text to URL-safe slug (lowercase, hyphens, no special chars)."""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-+", "-", text)
    return text.strip("-")


async def _generate_unique_slug(
    session: AsyncSession, name: str, city: Optional[str] = None
) -> str:
    """Generate a unique slug for a court, appending city or numeric suffix if needed."""
    base = _slugify(name)
    if city:
        base = f"{base}-{_slugify(city)}"

    slug = base
    counter = 1
    while True:
        result = await session.execute(select(Court.id).where(Court.slug == slug))
        if result.scalar_one_or_none() is None:
            return slug
        slug = f"{base}-{counter}"
        counter += 1


# ---------------------------------------------------------------------------
# Tags
# ---------------------------------------------------------------------------


async def get_all_tags(session: AsyncSession) -> List[Dict]:
    """Return all curated court tags ordered by sort_order."""
    result = await session.execute(
        select(CourtTag).where(CourtTag.is_active.is_(True)).order_by(CourtTag.sort_order)
    )
    return [
        {
            "id": t.id,
            "name": t.name,
            "slug": t.slug,
            "category": t.category,
            "sort_order": t.sort_order,
        }
        for t in result.scalars().all()
    ]


# ---------------------------------------------------------------------------
# Court listing (public)
# ---------------------------------------------------------------------------


async def list_courts_public(
    session: AsyncSession,
    *,
    region_id: Optional[str] = None,
    location_id: Optional[str] = None,
    surface_type: Optional[str] = None,
    min_rating: Optional[float] = None,
    is_free: Optional[bool] = None,
    has_lights: Optional[bool] = None,
    has_restrooms: Optional[bool] = None,
    has_parking: Optional[bool] = None,
    nets_provided: Optional[bool] = None,
    search: Optional[str] = None,
    user_lat: Optional[float] = None,
    user_lng: Optional[float] = None,
    north: Optional[float] = None,
    south: Optional[float] = None,
    east: Optional[float] = None,
    west: Optional[float] = None,
    player_id: Optional[int] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict:
    """
    List approved, active courts with optional filters and pagination.

    When ``user_lat`` and ``user_lng`` are provided, results are sorted by
    distance (nearest first) and each item includes ``distance_miles``.
    Otherwise results are sorted alphabetically by name.

    When ``player_id`` is provided (the authenticated caller), each item gets an
    ``is_saved`` flag reflecting whether the court is in that player's saved
    "My Courts" set, so the client can render toggle state without an extra
    round-trip.

    Args:
        session: Database session.
        region_id: Filter by region ID (e.g. ``california``).
        location_id: Filter by location hub ID (e.g. ``socal_sd``).
        surface_type: Filter by surface (``sand``, ``indoor_sand``).
        min_rating: Minimum average rating (1–5).
        is_free: Filter free (True) or paid (False) courts.
        has_lights: Filter courts with lights.
        has_restrooms: Filter courts with restrooms.
        has_parking: Filter courts with parking.
        nets_provided: Filter courts with nets.
        search: Free-text search on name or address.
        user_lat: User latitude for distance-based sorting.
        user_lng: User longitude for distance-based sorting.
        page: Page number (1-indexed).
        page_size: Items per page (default 20).

    Returns:
        Dict with ``items``, ``total_count``, ``page``, ``page_size``.
    """
    sort_by_distance = user_lat is not None and user_lng is not None

    base = select(Court).where(
        and_(Court.status == "approved", Court.is_active == True)  # noqa: E712
    )

    # Apply filters
    if region_id:
        base = base.where(
            Court.location_id.in_(select(Location.id).where(Location.region_id == region_id))
        )
    if location_id:
        ids = [lid.strip() for lid in location_id.split(",") if lid.strip()]
        if len(ids) == 1:
            base = base.where(Court.location_id == ids[0])
        else:
            base = base.where(Court.location_id.in_(ids))
    if surface_type:
        base = base.where(Court.surface_type == surface_type)
    if min_rating is not None:
        base = base.where(Court.average_rating >= min_rating)
    if is_free is not None:
        base = base.where(Court.is_free == is_free)
    if has_lights is not None:
        base = base.where(Court.has_lights == has_lights)
    if has_restrooms is not None:
        base = base.where(Court.has_restrooms == has_restrooms)
    if has_parking is not None:
        base = base.where(Court.has_parking == has_parking)
    if nets_provided is not None:
        base = base.where(Court.nets_provided == nets_provided)
    if search:
        pattern = f"%{_escape_like(search)}%"
        base = base.where(or_(Court.name.ilike(pattern), Court.address.ilike(pattern)))
    if all(value is not None for value in (north, south, east, west)):
        base = base.where(
            Court.latitude.isnot(None),
            Court.longitude.isnot(None),
            Court.latitude >= south,
            Court.latitude <= north,
            _longitude_bounds_filter(west, east),
        )

    # Count
    count_q = select(func.count()).select_from(base.subquery())
    total_count = (await session.execute(count_q)).scalar() or 0

    # Build distance expression for SQL-level sort when user coords provided.
    # Uses the Haversine approximation via PostgreSQL math functions:
    #   d = 3959 * acos(sin(lat1)*sin(lat2) + cos(lat1)*cos(lat2)*cos(lng2-lng1))
    dist_col = None
    if sort_by_distance:
        rad = math.pi / 180.0
        u_lat_r = user_lat * rad
        u_lng_r = user_lng * rad
        dist_col = (
            literal(3959.0)
            * func.acos(
                func.least(
                    literal(1.0),
                    func.sin(literal(u_lat_r)) * func.sin(Court.latitude * rad)
                    + func.cos(literal(u_lat_r))
                    * func.cos(Court.latitude * rad)
                    * func.cos(Court.longitude * rad - literal(u_lng_r)),
                )
            )
        ).label("distance_miles")

    offset = (page - 1) * page_size
    courts_q = base.outerjoin(Location, Court.location_id == Location.id).add_columns(
        Location.name.label("location_name"),
        Location.slug.label("location_slug"),
        Location.city.label("city"),
        Location.state.label("state"),
    )

    if dist_col is not None:
        # Add distance column; push courts without coords to the end
        courts_q = courts_q.add_columns(
            case(
                (
                    and_(Court.latitude.isnot(None), Court.longitude.isnot(None)),
                    dist_col,
                ),
                else_=literal(999999.0),
            ).label("distance_miles")
        ).order_by("distance_miles")
    else:
        courts_q = courts_q.order_by(Court.name)

    courts_q = courts_q.offset(offset).limit(page_size)
    rows = (await session.execute(courts_q)).all()

    # Batch-load tags and thumbnails to avoid N+1 queries
    court_ids = [row[0].id for row in rows]
    tags_map = await _batch_get_top_tags(session, court_ids, limit=3)
    photos_map = await _batch_get_thumbnails(session, court_ids)

    items = []
    for row in rows:
        court = row[0]
        loc_name = row[1]
        loc_slug = row[2]
        loc_city = row[3]
        loc_state = row[4]
        item = {
            "id": court.id,
            "name": court.name,
            "slug": court.slug or "",
            "address": court.address,
            "location_id": court.location_id,
            "location_name": loc_name,
            "location_slug": loc_slug,
            "city": loc_city,
            "state": loc_state,
            "court_count": court.court_count,
            "surface_type": court.surface_type,
            "wind_exposure": court.wind_exposure,
            "wind_notes": court.wind_notes,
            "sand_depth": court.sand_depth,
            "sand_notes": court.sand_notes,
            "is_free": court.is_free,
            "has_lights": court.has_lights,
            "nets_provided": court.nets_provided,
            "latitude": court.latitude,
            "longitude": court.longitude,
            "average_rating": court.average_rating,
            "review_count": court.review_count or 0,
            "top_tags": tags_map.get(court.id, []),
            "photo_url": photos_map.get(court.id),
        }
        if dist_col is not None:
            d = row[5]
            item["distance_miles"] = round(d, 1) if d < 999999.0 else None
        items.append(item)

    # Flag saved ("My Courts") state for the authenticated caller.
    if player_id is not None:
        saved_ids = await get_saved_court_ids(session, player_id, court_ids)
        items = [{**item, "is_saved": item["id"] in saved_ids} for item in items]

    return {
        "items": items,
        "total_count": total_count,
        "page": page,
        "page_size": page_size,
    }


async def _batch_get_top_tags(
    session: AsyncSession, court_ids: List[int], limit: int = 3
) -> Dict[int, List[str]]:
    """Return the top-N most-used tag names for each court in a single query."""
    if not court_ids:
        return {}

    # Rank tags per court by frequency, then filter to top N
    ranked = (
        select(
            CourtReview.court_id,
            CourtTag.name,
            func.count(CourtReviewTag.id).label("cnt"),
            func.row_number()
            .over(
                partition_by=CourtReview.court_id,
                order_by=func.count(CourtReviewTag.id).desc(),
            )
            .label("rn"),
        )
        .join(CourtReviewTag, CourtReview.id == CourtReviewTag.review_id)
        .join(CourtTag, CourtReviewTag.tag_id == CourtTag.id)
        .where(CourtReview.court_id.in_(court_ids))
        .group_by(CourtReview.court_id, CourtTag.name)
        .subquery()
    )

    q = select(ranked.c.court_id, ranked.c.name).where(ranked.c.rn <= limit)
    result = await session.execute(q)

    tags_map: Dict[int, List[str]] = {cid: [] for cid in court_ids}
    for court_id, tag_name in result.all():
        tags_map[court_id].append(tag_name)
    return tags_map


async def _batch_get_thumbnails(
    session: AsyncSession, court_ids: List[int]
) -> Dict[int, Optional[str]]:
    """Return the most recent photo URL for each court in a single query.

    Considers both review photos and standalone court photos, picking
    whichever is most recent.
    """
    if not court_ids:
        return {}

    # Review photos
    review_photos = (
        select(
            CourtReview.court_id.label("court_id"),
            CourtReviewPhoto.url.label("url"),
            CourtReviewPhoto.created_at.label("created_at"),
        )
        .join(CourtReview, CourtReviewPhoto.review_id == CourtReview.id)
        .where(CourtReview.court_id.in_(court_ids))
    )

    # Standalone court photos
    standalone_photos = select(
        CourtPhoto.court_id.label("court_id"),
        CourtPhoto.url.label("url"),
        CourtPhoto.created_at.label("created_at"),
    ).where(CourtPhoto.court_id.in_(court_ids))

    # Union both sources, rank by recency per court
    all_photos = review_photos.union_all(standalone_photos).subquery()

    ranked = select(
        all_photos.c.court_id,
        all_photos.c.url,
        func.row_number()
        .over(
            partition_by=all_photos.c.court_id,
            order_by=all_photos.c.created_at.desc(),
        )
        .label("rn"),
    ).subquery()

    q = select(ranked.c.court_id, ranked.c.url).where(ranked.c.rn == 1)
    result = await session.execute(q)

    photos_map: Dict[int, Optional[str]] = {}
    for court_id, url in result.all():
        photos_map[court_id] = url
    return photos_map


# ---------------------------------------------------------------------------
# Court detail
# ---------------------------------------------------------------------------


async def get_court_id_by_slug(session: AsyncSession, slug: str) -> Optional[int]:
    """
    Look up a court ID by slug.

    Returns the court's integer ID, or None if not found.
    """
    result = await session.execute(select(Court.id).where(Court.slug == slug))
    row = result.first()
    return row[0] if row else None


async def get_check_in_court_id(
    session: AsyncSession, identifier: str, *, by_id: bool = False
) -> Optional[int]:
    """Resolve a publicly listed court by the requested identifier type."""
    matches = Court.slug == identifier
    if by_id:
        digits = identifier.lstrip("0")
        if not digits.isascii() or not digits.isdecimal() or len(digits) > 10:
            return None
        court_id = int(digits)
        if court_id > 2147483647:
            return None
        matches = Court.id == court_id
    return await session.scalar(
        select(Court.id).where(
            matches, Court.status == "approved", Court.is_active, ~Court.is_placeholder
        )
    )


async def get_court_by_slug(session: AsyncSession, slug: str) -> Optional[Dict]:
    """
    Fetch full court detail by slug.

    Eagerly loads reviews (with tags, photos, author) and location name.
    Returns None if not found.
    """
    # Try slug first; fall back to numeric ID lookup
    filter_clause = Court.slug == slug
    if slug.isdigit():
        filter_clause = or_(Court.slug == slug, Court.id == int(slug))

    q = (
        select(Court)
        .options(
            selectinload(Court.reviews).options(
                selectinload(CourtReview.review_tags).selectinload(CourtReviewTag.tag),
                selectinload(CourtReview.photos),
                selectinload(CourtReview.player),
            ),
            selectinload(Court.photos),
        )
        .where(filter_clause)
        .where(Court.is_active == True)  # noqa: E712 — hide placeholder courts
    )
    result = await session.execute(q)
    court = result.scalar_one_or_none()
    if not court:
        return None

    # Location name + slug
    loc_name = None
    loc_slug = None
    if court.location_id:
        loc_result = await session.execute(
            select(Location.name, Location.slug).where(Location.id == court.location_id)
        )
        loc_row = loc_result.first()
        if loc_row:
            loc_name = loc_row[0]
            loc_slug = loc_row[1]

    # Build reviews
    reviews = []
    all_photos = []
    for r in sorted(court.reviews, key=lambda x: x.created_at, reverse=True):
        if r.moderation_visibility != "visible":
            continue
        tags = [
            {
                "id": rt.tag.id,
                "name": rt.tag.name,
                "slug": rt.tag.slug,
                "category": rt.tag.category,
                "sort_order": rt.tag.sort_order,
            }
            for rt in r.review_tags
        ]
        photos = [
            {
                "id": p.id,
                "url": p.url,
                "sort_order": p.sort_order,
                "target_type": "court_review_photo",
                "moderation_visibility": p.moderation_visibility,
            }
            for p in sorted(r.photos, key=lambda x: x.sort_order)
            if p.moderation_visibility == "visible"
        ]
        all_photos.extend(photos)

        reviews.append(
            {
                "id": r.id,
                "court_id": r.court_id,
                "rating": r.rating,
                "review_text": r.review_text,
                "author": {
                    "player_id": r.player.id,
                    "full_name": r.player.full_name,
                    "avatar": r.player.profile_picture_url or r.player.avatar,
                },
                "tags": tags,
                "photos": photos,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "updated_at": r.updated_at.isoformat() if r.updated_at else None,
            }
        )

    # Standalone court photos
    court_photos = [
        {
            "id": p.id,
            "url": p.url,
            "sort_order": p.sort_order,
            "target_type": "court_photo",
            "moderation_visibility": p.moderation_visibility,
        }
        for p in sorted(court.photos, key=lambda x: x.sort_order)
        if p.moderation_visibility == "visible"
    ]

    return {
        "id": court.id,
        "name": court.name,
        "slug": court.slug,
        "address": court.address,
        "description": court.description,
        "location_id": court.location_id,
        "location_name": loc_name,
        "location_slug": loc_slug,
        "court_count": court.court_count,
        "surface_type": court.surface_type,
        "is_free": court.is_free,
        "cost_info": court.cost_info,
        "has_lights": court.has_lights,
        "has_restrooms": court.has_restrooms,
        "has_parking": court.has_parking,
        "parking_info": court.parking_info,
        "nets_provided": court.nets_provided,
        "hours": court.hours,
        "phone": court.phone,
        "website": court.website,
        "wind_exposure": court.wind_exposure,
        "wind_notes": court.wind_notes,
        "sand_depth": court.sand_depth,
        "sand_notes": court.sand_notes,
        "latitude": court.latitude,
        "longitude": court.longitude,
        "average_rating": court.average_rating,
        "review_count": court.review_count or 0,
        "status": court.status or "approved",
        "is_active": court.is_active if court.is_active is not None else True,
        "created_by": court.created_by,
        "reviews": reviews,
        "all_photos": court_photos + all_photos,
        "court_photos": court_photos,
        "created_at": court.created_at.isoformat() if court.created_at else None,
        "updated_at": court.updated_at.isoformat() if court.updated_at else None,
    }


# ---------------------------------------------------------------------------
# Court photos (standalone)
# ---------------------------------------------------------------------------


async def add_court_photo(
    session: AsyncSession,
    court_id: int,
    player_id: int,
    s3_key: str,
    url: str,
    caption: Optional[str] = None,
) -> Dict:
    """
    Create a standalone court photo record.

    Args:
        session: Database session
        court_id: ID of the court
        player_id: ID of the player uploading
        s3_key: S3 object key
        url: Public URL of the photo
        caption: Optional uploader caption (max 280 chars).

    Returns:
        Dict with id, url, caption, sort_order, created_at.
    """
    await interaction_policy.enforce_ugc_creation(session, player_id)

    # Verify court exists
    court = await session.get(Court, court_id)
    if not court:
        raise ValueError(f"Court {court_id} not found")

    # Lock the court row to prevent race conditions on sort_order
    await session.execute(select(Court).where(Court.id == court_id).with_for_update())

    # Determine next sort_order
    max_order_result = await session.execute(
        select(func.coalesce(func.max(CourtPhoto.sort_order), -1)).where(
            CourtPhoto.court_id == court_id
        )
    )
    next_order = max_order_result.scalar() + 1

    from backend.services import moderation_worker

    photo = CourtPhoto(
        court_id=court_id,
        s3_key=s3_key,
        url=url,
        uploaded_by=player_id,
        sort_order=next_order,
        caption=caption,
        moderation_visibility=moderation_worker.initial_visibility(),
    )
    session.add(photo)
    await session.flush()
    await moderation_worker.enqueue_target(session, "court_photo", photo.id)
    await session.commit()

    return {
        "id": photo.id,
        "url": photo.url,
        "caption": photo.caption,
        "sort_order": photo.sort_order,
        "created_at": photo.created_at.isoformat() if photo.created_at else None,
        "moderation_visibility": photo.moderation_visibility,
    }


async def list_court_photos(
    session: AsyncSession,
    court_id: int,
) -> List[Dict]:
    """
    List standalone court photos for a court, oldest sort_order first.

    Returns an empty list if the court has no photos. Caller is responsible
    for verifying that the court itself exists.
    """
    result = await session.execute(
        select(CourtPhoto)
        .where(CourtPhoto.court_id == court_id, CourtPhoto.moderation_visibility == "visible")
        .order_by(CourtPhoto.sort_order.asc(), CourtPhoto.id.asc())
    )
    photos = result.scalars().all()
    return [
        {
            "id": p.id,
            "url": p.url,
            "caption": p.caption,
            "sort_order": p.sort_order,
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "target_type": "court_photo",
            "moderation_visibility": p.moderation_visibility,
        }
        for p in photos
    ]


async def get_court_leaderboard(
    session: AsyncSession,
    court_id: int,
    limit: int = 10,
) -> List[Dict]:
    """
    Get top players by match count at a court.

    Counts matches played at the court (via sessions) and calculates win rate.
    Returns ranked list of players with match_count, win_count, win_rate.
    """
    # Build a union of all player appearances in matches at this court.
    # Each match has 4 player slots across two teams; a player "wins" if
    # they're on the winning team.
    player_slots = [
        (Match.team1_player1_id, 1),
        (Match.team1_player2_id, 1),
        (Match.team2_player1_id, 2),
        (Match.team2_player2_id, 2),
    ]

    selects = []
    for col, winning_team in player_slots:
        selects.append(
            select(
                Match.id.label("match_id"),
                col.label("player_id"),
                case((Match.winner == winning_team, 1), else_=0).label("is_win"),
            )
            .join(Session, Session.id == Match.session_id)
            .where(
                Session.court_id == court_id,
                Session.status.in_([SessionStatus.SUBMITTED, SessionStatus.EDITED]),
                col.isnot(None),
            )
        )

    player_match = selects[0].union_all(*selects[1:])

    sub = player_match.subquery()

    q = (
        select(
            sub.c.player_id,
            func.count(sub.c.match_id).label("match_count"),
            func.sum(sub.c.is_win).label("win_count"),
        )
        .group_by(sub.c.player_id)
        .order_by(func.count(sub.c.match_id).desc())
        .limit(limit)
    )

    result = await session.execute(q)
    rows = result.all()

    if not rows:
        return []

    # Fetch player details
    player_ids = [r.player_id for r in rows]
    player_q = select(
        Player.id,
        Player.full_name,
        Player.avatar,
        Player.profile_picture_url,
    ).where(Player.id.in_(player_ids))
    player_result = await session.execute(player_q)
    player_map = {p.id: p for p in player_result.all()}

    leaderboard = []
    for rank, row in enumerate(rows, start=1):
        player = player_map.get(row.player_id)
        if not player:
            continue
        match_count = row.match_count
        win_count = int(row.win_count or 0)
        leaderboard.append(
            {
                "rank": rank,
                "player_id": row.player_id,
                "player_name": player.full_name,
                "avatar": player.profile_picture_url or player.avatar,
                "match_count": match_count,
                "win_count": win_count,
                "win_rate": round(win_count / match_count, 3) if match_count else 0.0,
            }
        )

    return leaderboard


# ---------------------------------------------------------------------------
# Nearby courts
# ---------------------------------------------------------------------------


async def get_nearby_courts(
    session: AsyncSession,
    lat: float,
    lng: float,
    *,
    exclude_court_id: Optional[int] = None,
    radius_miles: float = 25.0,
    limit: int = 10,
) -> List[Dict]:
    """
    Return approved courts within radius_miles of (lat, lng), sorted by distance.

    Uses in-Python haversine filtering (efficient for small datasets).
    """
    q = select(Court).where(
        and_(
            Court.status == "approved",
            Court.is_active == True,  # noqa: E712
            Court.latitude.isnot(None),
            Court.longitude.isnot(None),
        )
    )
    if exclude_court_id:
        q = q.where(Court.id != exclude_court_id)

    result = await session.execute(q)
    courts = result.scalars().all()

    nearby = []
    for c in courts:
        dist = calculate_distance_miles(lat, lng, c.latitude, c.longitude)
        if dist <= radius_miles:
            nearby.append(
                {
                    "id": c.id,
                    "name": c.name,
                    "slug": c.slug or "",
                    "address": c.address,
                    "surface_type": c.surface_type,
                    "average_rating": c.average_rating,
                    "review_count": c.review_count or 0,
                    "distance_miles": round(dist, 1),
                    "latitude": c.latitude,
                    "longitude": c.longitude,
                }
            )

    nearby.sort(key=lambda x: x["distance_miles"])
    return nearby[:limit]


# ---------------------------------------------------------------------------
# Court creation / update
# ---------------------------------------------------------------------------


async def create_court(
    session: AsyncSession,
    *,
    name: str,
    address: str,
    location_id: str,
    created_by_player_id: Optional[int] = None,
    status: str = "pending",
    description: Optional[str] = None,
    court_count: Optional[int] = None,
    surface_type: Optional[str] = None,
    is_free: Optional[bool] = None,
    cost_info: Optional[str] = None,
    has_lights: Optional[bool] = None,
    has_restrooms: Optional[bool] = None,
    has_parking: Optional[bool] = None,
    parking_info: Optional[str] = None,
    nets_provided: Optional[bool] = None,
    hours: Optional[str] = None,
    phone: Optional[str] = None,
    website: Optional[str] = None,
    wind_exposure: Optional[str] = None,
    wind_notes: Optional[str] = None,
    sand_depth: Optional[str] = None,
    sand_notes: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
) -> Dict:
    """
    Create a new court with the given status.

    Generates a unique slug from name + location city.
    """
    if created_by_player_id is not None:
        await interaction_policy.enforce_ugc_creation(session, created_by_player_id)
    # Resolve city from location for slug
    city = None
    loc_result = await session.execute(select(Location.city).where(Location.id == location_id))
    loc_row = loc_result.first()
    if loc_row:
        city = loc_row[0]

    slug = await _generate_unique_slug(session, name, city)

    court = Court(
        name=name,
        address=address,
        location_id=location_id,
        slug=slug,
        status=status,
        is_active=True,
        description=description,
        court_count=court_count,
        surface_type=surface_type,
        is_free=is_free,
        cost_info=cost_info,
        has_lights=has_lights,
        has_restrooms=has_restrooms,
        has_parking=has_parking,
        parking_info=parking_info,
        nets_provided=nets_provided,
        hours=hours,
        phone=phone,
        website=website,
        wind_exposure=wind_exposure,
        wind_notes=wind_notes,
        sand_depth=sand_depth,
        sand_notes=sand_notes,
        latitude=latitude,
        longitude=longitude,
        geoJson=(
            _point_geojson(latitude, longitude)
            if latitude is not None and longitude is not None
            else None
        ),
        created_by=created_by_player_id,
        review_count=0,
    )
    session.add(court)
    await session.commit()
    await session.refresh(court)

    return {
        "id": court.id,
        "name": court.name,
        "slug": court.slug,
        "status": court.status,
        "created_at": court.created_at.isoformat() if court.created_at else None,
    }


_NULLABLE_COURT_UPDATE_FIELDS = {
    "address",
    "description",
    "court_count",
    "surface_type",
    "is_free",
    "cost_info",
    "has_lights",
    "has_restrooms",
    "has_parking",
    "parking_info",
    "nets_provided",
    "hours",
    "phone",
    "website",
    "wind_exposure",
    "wind_notes",
    "sand_depth",
    "sand_notes",
}


async def update_court_fields(
    session: AsyncSession,
    court_id: int,
    *,
    updater_player_id: Optional[int] = None,
    **fields,
) -> Optional[Dict]:
    """
    Update arbitrary fields on a court.

    Returns the updated court dict, or None if not found.
    """
    # The route passes only explicitly-set fields. Preserve explicit nulls for
    # nullable columns so staff can clear stale metadata instead of silently
    # recording a partial suggestion as applied without changing the court.
    update_values = {
        key: value
        for key, value in fields.items()
        if value is not None or key in _NULLABLE_COURT_UPDATE_FIELDS
    }
    if "latitude" in update_values and "longitude" in update_values:
        update_values["geoJson"] = _point_geojson(
            update_values["latitude"], update_values["longitude"]
        )
    if updater_player_id is not None:
        update_values["updated_by"] = updater_player_id

    if update_values:
        await session.execute(update(Court).where(Court.id == court_id).values(**update_values))
        await session.commit()

    result = await session.execute(select(Court).where(Court.id == court_id))
    court = result.scalar_one_or_none()
    if not court:
        return None

    return {
        "id": court.id,
        "name": court.name,
        "slug": court.slug,
        "status": court.status,
        "updated_at": court.updated_at.isoformat() if court.updated_at else None,
    }


# ---------------------------------------------------------------------------
# Admin operations
# ---------------------------------------------------------------------------


async def list_pending_courts(session: AsyncSession) -> List[Dict]:
    """List all courts with status='pending' for admin review."""
    q = (
        select(Court, Player.full_name)
        .outerjoin(Player, Court.created_by == Player.id)
        .where(Court.status == "pending")
        .order_by(Court.created_at.desc())
    )
    rows = (await session.execute(q)).all()
    return [
        {
            "id": court.id,
            "name": court.name,
            "slug": court.slug,
            "address": court.address,
            "location_id": court.location_id,
            "surface_type": court.surface_type,
            "court_count": court.court_count,
            "wind_exposure": court.wind_exposure,
            "wind_notes": court.wind_notes,
            "sand_depth": court.sand_depth,
            "sand_notes": court.sand_notes,
            "website": court.website,
            "latitude": court.latitude,
            "longitude": court.longitude,
            "submitter_name": submitter_name,
            "created_at": court.created_at.isoformat() if court.created_at else None,
            "status": court.status,
        }
        for court, submitter_name in rows
    ]


async def approve_court(session: AsyncSession, court_id: int) -> Optional[Dict]:
    """Set court status to 'approved'. Returns updated court or None."""
    return await _set_court_status(session, court_id, "approved")


async def reject_court(session: AsyncSession, court_id: int) -> Optional[Dict]:
    """Set court status to 'rejected'. Returns updated court or None."""
    return await _set_court_status(session, court_id, "rejected")


async def _set_court_status(
    session: AsyncSession, court_id: int, new_status: str
) -> Optional[Dict]:
    """Internal helper to change court status."""
    result = await session.execute(select(Court).where(Court.id == court_id))
    court = result.scalar_one_or_none()
    if not court:
        return None

    court.status = new_status
    await session.commit()
    await session.refresh(court)

    return {
        "id": court.id,
        "name": court.name,
        "slug": court.slug,
        "status": court.status,
    }


_ADMIN_SORT_COLUMNS = {
    "name": Court.name,
    "created_at": Court.created_at,
    "court_count": Court.court_count,
    "surface_type": Court.surface_type,
    "status": Court.status,
}


async def list_all_courts_admin(
    session: AsyncSession,
    *,
    search: Optional[str] = None,
    region_id: Optional[str] = None,
    location_id: Optional[str] = None,
    status: Optional[str] = None,
    surface_type: Optional[str] = None,
    has_photos: Optional[bool] = None,
    sort_by: Optional[str] = None,
    sort_dir: Optional[str] = "desc",
    page: int = 1,
    page_size: int = 25,
) -> Dict:
    """
    List all courts for admin with search, filters, sorting, and pagination.

    Supports sorting by name, created_at, court_count, surface_type, status.
    Supports filtering by region, location, status, surface, and photo presence.
    Returns dict with ``items`` list and ``total`` count.
    """
    # Photo count subquery for response data
    photo_count_sq = (
        select(
            CourtPhoto.court_id,
            func.count(CourtPhoto.id).label("photo_count"),
        )
        .group_by(CourtPhoto.court_id)
        .subquery()
    )

    base = (
        select(
            Court,
            Player.full_name,
            Location.name.label("location_name"),
            func.coalesce(photo_count_sq.c.photo_count, 0).label("photo_count"),
        )
        .outerjoin(Player, Court.created_by == Player.id)
        .outerjoin(Location, Court.location_id == Location.id)
        .outerjoin(photo_count_sq, Court.id == photo_count_sq.c.court_id)
    )

    filters = []
    if search:
        pattern = f"%{_escape_like(search)}%"
        filters.append(
            or_(
                Court.name.ilike(pattern),
                Court.address.ilike(pattern),
            )
        )
    if location_id:
        filters.append(Court.location_id == location_id)
    elif region_id:
        filters.append(Location.region_id == region_id)
    if status and status != "all":
        filters.append(Court.status == status)
    if surface_type and surface_type != "all":
        filters.append(Court.surface_type == surface_type)
    if has_photos is True:
        filters.append(func.coalesce(photo_count_sq.c.photo_count, 0) > 0)
    elif has_photos is False:
        filters.append(func.coalesce(photo_count_sq.c.photo_count, 0) == 0)

    if filters:
        base = base.where(and_(*filters))

    # Total count
    count_q = select(func.count()).select_from(base.subquery())
    total = (await session.execute(count_q)).scalar() or 0

    # Sorting
    sort_col = _ADMIN_SORT_COLUMNS.get(sort_by, Court.created_at)
    order_clause = sort_col.asc() if sort_dir == "asc" else sort_col.desc()
    q = base.order_by(order_clause).offset((page - 1) * page_size).limit(page_size)
    rows = (await session.execute(q)).all()

    items = [
        {
            "id": court.id,
            "name": court.name,
            "slug": court.slug,
            "address": court.address,
            "location_id": court.location_id,
            "location_name": location_name,
            "surface_type": court.surface_type,
            "court_count": court.court_count,
            "status": court.status,
            "is_active": court.is_active,
            "is_placeholder": court.is_placeholder,
            "is_free": court.is_free,
            "has_lights": court.has_lights,
            "has_restrooms": court.has_restrooms,
            "has_parking": court.has_parking,
            "nets_provided": court.nets_provided,
            "description": court.description,
            "hours": court.hours,
            "phone": court.phone,
            "website": court.website,
            "wind_exposure": court.wind_exposure,
            "wind_notes": court.wind_notes,
            "sand_depth": court.sand_depth,
            "sand_notes": court.sand_notes,
            "latitude": court.latitude,
            "longitude": court.longitude,
            "cost_info": court.cost_info,
            "parking_info": court.parking_info,
            "submitter_name": submitter_name,
            "photo_count": photo_count,
            "created_at": court.created_at.isoformat() if court.created_at else None,
        }
        for court, submitter_name, location_name, photo_count in rows
    ]

    return {"items": items, "total": total, "page": page, "page_size": page_size}


_SUGGESTION_FIELDS = [
    "name",
    "address",
    "description",
    "court_count",
    "surface_type",
    "is_free",
    "cost_info",
    "has_lights",
    "has_restrooms",
    "has_parking",
    "parking_info",
    "nets_provided",
    "hours",
    "phone",
    "website",
    "wind_exposure",
    "wind_notes",
    "sand_depth",
    "sand_notes",
    "latitude",
    "longitude",
]


async def list_all_suggestions_admin(
    session: AsyncSession,
    *,
    status: Optional[str] = None,
    page: int = 1,
    page_size: int = 25,
) -> Dict:
    """
    List all court edit suggestions for admin with status filter and pagination.

    Returns dict with ``items`` list and ``total`` count.
    Each item includes a ``current`` dict with the court's current values
    for all suggestion-eligible fields so the admin can view diffs.
    """
    base = (
        select(CourtEditSuggestion, Court, Player.full_name)
        .join(Court, CourtEditSuggestion.court_id == Court.id)
        .outerjoin(Player, CourtEditSuggestion.suggested_by == Player.id)
    )

    if status and status != "all":
        base = base.where(CourtEditSuggestion.status == status)

    # Total count
    count_q = select(func.count()).select_from(base.subquery())
    total = (await session.execute(count_q)).scalar() or 0

    # Paginated results
    q = (
        base.order_by(CourtEditSuggestion.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = (await session.execute(q)).all()

    items = [
        {
            "id": suggestion.id,
            "court_id": suggestion.court_id,
            "court_name": court.name,
            "suggested_by": suggestion.suggested_by,
            "suggester_name": suggester_name,
            "changes": suggestion.changes,
            "applied_changes": suggestion.applied_changes,
            "note": suggestion.note,
            "status": suggestion.status,
            "reviewed_by": suggestion.reviewed_by,
            "reviewed_at": (
                suggestion.reviewed_at.isoformat() if suggestion.reviewed_at else None
            ),
            "created_at": (suggestion.created_at.isoformat() if suggestion.created_at else None),
            "current": {field: getattr(court, field) for field in _SUGGESTION_FIELDS},
        }
        for suggestion, court, suggester_name in rows
    ]

    return {"items": items, "total": total, "page": page, "page_size": page_size}


# ---------------------------------------------------------------------------
# Reviews
# ---------------------------------------------------------------------------


async def create_review(
    session: AsyncSession,
    *,
    court_id: int,
    player_id: int,
    rating: int,
    review_text: Optional[str] = None,
    tag_ids: Optional[List[int]] = None,
) -> Dict:
    """
    Create a court review (one per user per court).

    Attaches tags, recalculates court average_rating and review_count.
    Raises ValueError if the user already reviewed this court.
    """
    await interaction_policy.enforce_ugc_creation(session, player_id)

    # Check for existing review
    existing = await session.execute(
        select(CourtReview.id).where(
            and_(CourtReview.court_id == court_id, CourtReview.player_id == player_id)
        )
    )
    if existing.scalar_one_or_none() is not None:
        raise ValueError("You have already reviewed this court")

    from backend.services import moderation_worker

    review = CourtReview(
        court_id=court_id,
        player_id=player_id,
        rating=rating,
        review_text=review_text,
        moderation_visibility=moderation_worker.initial_visibility(),
    )
    session.add(review)
    await session.flush()  # get review.id before adding tags
    await moderation_worker.enqueue_target(
        session,
        "court_review",
        review.id,
        revision=moderation_worker.content_revision(review.review_text),
    )

    # Attach tags
    if tag_ids:
        for tid in tag_ids:
            session.add(CourtReviewTag(review_id=review.id, tag_id=tid))

    await session.commit()
    await session.refresh(review)

    # Recalculate denormalized stats
    avg, count = await _recalc_court_rating(session, court_id)

    return {
        "review_id": review.id,
        "average_rating": avg,
        "review_count": count,
    }


async def update_review(
    session: AsyncSession,
    *,
    review_id: int,
    player_id: int,
    rating: Optional[int] = None,
    review_text: Optional[str] = None,
    tag_ids: Optional[List[int]] = None,
) -> Optional[Dict]:
    """
    Update an existing review (author only).

    Returns updated stats, or None if review not found / not the author.
    """
    await interaction_policy.enforce_ugc_creation(session, player_id)
    result = await session.execute(select(CourtReview).where(CourtReview.id == review_id))
    review = result.scalar_one_or_none()
    if not review or review.player_id != player_id:
        return None

    if rating is not None:
        review.rating = rating
    if review_text is not None:
        from backend.services import moderation_worker

        review.review_text = review_text
        review.moderation_visibility = moderation_worker.initial_visibility()
        await moderation_worker.enqueue_target(
            session,
            "court_review",
            review.id,
            revision=moderation_worker.content_revision(review_text),
        )

    # Replace tags if provided
    if tag_ids is not None:
        await session.execute(
            CourtReviewTag.__table__.delete().where(CourtReviewTag.review_id == review_id)
        )
        for tid in tag_ids:
            session.add(CourtReviewTag(review_id=review_id, tag_id=tid))

    await session.commit()

    avg, count = await _recalc_court_rating(session, review.court_id)
    return {
        "review_id": review.id,
        "average_rating": avg,
        "review_count": count,
    }


async def delete_review(
    session: AsyncSession,
    *,
    review_id: int,
    player_id: int,
) -> Optional[Dict]:
    """
    Delete a review (author only). Returns S3 keys of photos for async cleanup.

    Returns updated stats and photo keys, or None if not found / not author.
    """
    result = await session.execute(
        select(CourtReview)
        .options(selectinload(CourtReview.photos))
        .where(CourtReview.id == review_id)
    )
    review = result.scalar_one_or_none()
    if not review or review.player_id != player_id:
        return None

    court_id = review.court_id
    photo_s3_keys = [p.s3_key for p in review.photos]

    await session.delete(review)
    await session.commit()

    avg, count = await _recalc_court_rating(session, court_id)
    return {
        "review_id": review_id,
        "average_rating": avg,
        "review_count": count,
        "photo_s3_keys": photo_s3_keys,
    }


async def admin_delete_review(
    session: AsyncSession,
    *,
    review_id: int,
) -> Optional[Dict]:
    """
    Delete any review as admin (no author check).

    Returns updated stats and S3 photo keys for cleanup, or None if not found.
    """
    result = await session.execute(
        select(CourtReview)
        .options(selectinload(CourtReview.photos))
        .where(CourtReview.id == review_id)
    )
    review = result.scalar_one_or_none()
    if not review:
        return None

    court_id = review.court_id
    photo_s3_keys = [p.s3_key for p in review.photos]

    await session.delete(review)
    await session.commit()

    avg, count = await _recalc_court_rating(session, court_id)
    return {
        "review_id": review_id,
        "average_rating": avg,
        "review_count": count,
        "photo_s3_keys": photo_s3_keys,
    }


async def admin_delete_court_photo(
    session: AsyncSession,
    photo_id: int,
) -> Optional[str]:
    """
    Delete a standalone court photo by ID (admin).

    Returns the S3 key for cleanup, or None if not found.
    """
    photo = await session.get(CourtPhoto, photo_id)
    if not photo:
        return None

    s3_key = photo.s3_key
    await session.delete(photo)
    await session.commit()
    return s3_key


async def reorder_court_photos(
    session: AsyncSession,
    court_id: int,
    photo_ids: List[int],
) -> List[Dict]:
    """
    Reorder standalone court photos by assigning sort_order from the given list.

    Args:
        session: Database session
        court_id: ID of the court
        photo_ids: Ordered list of photo IDs (first = sort_order 0)

    Returns:
        List of photo dicts with updated sort_order

    Raises:
        ValueError: If photo_ids don't match the court's actual photos
    """
    result = await session.execute(select(CourtPhoto).where(CourtPhoto.court_id == court_id))
    existing = {p.id: p for p in result.scalars().all()}

    if set(photo_ids) != set(existing.keys()):
        raise ValueError("photo_ids must match the court's current photos exactly")

    for idx, pid in enumerate(photo_ids):
        existing[pid].sort_order = idx

    await session.commit()

    return [
        {"id": existing[pid].id, "url": existing[pid].url, "sort_order": idx}
        for idx, pid in enumerate(photo_ids)
    ]


async def list_reviews(
    session: AsyncSession,
    court_id: int,
    *,
    page: int = 1,
    page_size: int = 20,
) -> Dict:
    """Paginated reviews for a court with tags, photos, and author info."""
    base = select(CourtReview).where(
        CourtReview.court_id == court_id,
        CourtReview.moderation_visibility == "visible",
    )
    total = (
        await session.execute(select(func.count()).select_from(base.subquery()))
    ).scalar() or 0

    offset = (page - 1) * page_size
    q = (
        base.options(
            selectinload(CourtReview.review_tags).selectinload(CourtReviewTag.tag),
            selectinload(CourtReview.photos),
            selectinload(CourtReview.player),
        )
        .order_by(CourtReview.created_at.desc())
        .offset(offset)
        .limit(page_size)
    )
    rows = (await session.execute(q)).scalars().all()

    items = []
    for r in rows:
        tags = [
            {
                "id": rt.tag.id,
                "name": rt.tag.name,
                "slug": rt.tag.slug,
                "category": rt.tag.category,
                "sort_order": rt.tag.sort_order,
            }
            for rt in r.review_tags
        ]
        photos = [
            {
                "id": p.id,
                "url": p.url,
                "sort_order": p.sort_order,
                "target_type": "court_review_photo",
                "moderation_visibility": p.moderation_visibility,
            }
            for p in sorted(r.photos, key=lambda x: x.sort_order)
            if p.moderation_visibility == "visible"
        ]
        items.append(
            {
                "id": r.id,
                "court_id": r.court_id,
                "rating": r.rating,
                "review_text": r.review_text,
                "author": {
                    "player_id": r.player.id,
                    "full_name": r.player.full_name,
                    "avatar": r.player.profile_picture_url or r.player.avatar,
                },
                "tags": tags,
                "photos": photos,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "updated_at": r.updated_at.isoformat() if r.updated_at else None,
            }
        )

    return {"items": items, "total_count": total, "page": page, "page_size": page_size}


async def _recalc_court_rating(
    session: AsyncSession, court_id: int
) -> Tuple[Optional[float], int]:
    """Recalculate and persist average_rating and review_count for a court."""
    q = select(func.avg(CourtReview.rating), func.count(CourtReview.id)).where(
        CourtReview.court_id == court_id,
        CourtReview.moderation_visibility == "visible",
    )
    row = (await session.execute(q)).first()
    avg_val = round(float(row[0]), 2) if row[0] is not None else None
    count_val = row[1] or 0

    await session.execute(
        update(Court)
        .where(Court.id == court_id)
        .values(average_rating=avg_val, review_count=count_val)
    )
    await session.commit()
    return avg_val, count_val


# ---------------------------------------------------------------------------
# Review photos
# ---------------------------------------------------------------------------

MAX_PHOTOS_PER_REVIEW = 3


async def authorize_review_photo_upload(
    session: AsyncSession,
    *,
    court_id: int,
    review_id: int,
    player_id: int,
) -> bool:
    """Authorize a review-photo upload before its bytes are processed or stored.

    This preflight prevents unauthorized, cross-court, restricted-account, and
    over-limit requests from consuming image-processing or object-storage
    resources. ``add_review_photo`` repeats the checks at persistence time so
    callers cannot bypass them and concurrent uploads still fail closed.
    """
    await interaction_policy.enforce_ugc_creation(session, player_id)

    result = await session.execute(
        select(CourtReview).where(
            CourtReview.id == review_id,
            CourtReview.court_id == court_id,
            CourtReview.player_id == player_id,
        )
    )
    if result.scalar_one_or_none() is None:
        return False

    count_result = await session.execute(
        select(func.count()).where(CourtReviewPhoto.review_id == review_id)
    )
    if (count_result.scalar() or 0) >= MAX_PHOTOS_PER_REVIEW:
        raise ValueError(f"Maximum {MAX_PHOTOS_PER_REVIEW} photos per review")
    return True


async def add_review_photo(
    session: AsyncSession,
    *,
    court_id: int,
    review_id: int,
    player_id: int,
    s3_key: str,
    url: str,
) -> Optional[Dict]:
    """
    Add a photo to a review (author only, max 3).

    Returns the new photo dict, or None if not authorized.
    Raises ValueError if photo limit exceeded.
    """
    authorized = await authorize_review_photo_upload(
        session,
        court_id=court_id,
        review_id=review_id,
        player_id=player_id,
    )
    if not authorized:
        return None

    # Re-count immediately before insert to narrow the concurrent-upload window.
    count_result = await session.execute(
        select(func.count()).where(CourtReviewPhoto.review_id == review_id)
    )
    current_count = count_result.scalar() or 0
    if current_count >= MAX_PHOTOS_PER_REVIEW:
        raise ValueError(f"Maximum {MAX_PHOTOS_PER_REVIEW} photos per review")

    from backend.services import moderation_worker

    photo = CourtReviewPhoto(
        review_id=review_id,
        s3_key=s3_key,
        url=url,
        sort_order=current_count,
        moderation_visibility=moderation_worker.initial_visibility(),
    )
    session.add(photo)
    await session.flush()
    await moderation_worker.enqueue_target(session, "court_review_photo", photo.id)
    await session.commit()
    await session.refresh(photo)

    return {
        "id": photo.id,
        "url": photo.url,
        "sort_order": photo.sort_order,
        "moderation_visibility": photo.moderation_visibility,
    }


# ---------------------------------------------------------------------------
# Edit suggestions
# ---------------------------------------------------------------------------


async def create_edit_suggestion(
    session: AsyncSession,
    *,
    court_id: int,
    suggested_by_player_id: int,
    changes: dict,
    note: Optional[str] = None,
) -> Dict:
    """Create a court edit suggestion."""
    await interaction_policy.enforce_ugc_creation(session, suggested_by_player_id)
    suggestion = CourtEditSuggestion(
        court_id=court_id,
        suggested_by=suggested_by_player_id,
        changes=changes,
        note=note,
        status="pending",
    )
    session.add(suggestion)
    await session.commit()
    await session.refresh(suggestion)

    return {
        "id": suggestion.id,
        "court_id": suggestion.court_id,
        "status": suggestion.status,
        "changes": suggestion.changes,
        "note": suggestion.note,
        "created_at": suggestion.created_at.isoformat() if suggestion.created_at else None,
    }


async def list_edit_suggestions(session: AsyncSession, court_id: int) -> List[Dict]:
    """List pending edit suggestions for a court."""
    q = (
        select(CourtEditSuggestion, Player.full_name)
        .outerjoin(Player, CourtEditSuggestion.suggested_by == Player.id)
        .where(CourtEditSuggestion.court_id == court_id)
        .order_by(CourtEditSuggestion.created_at.desc())
    )
    rows = (await session.execute(q)).all()
    return [
        {
            "id": s.id,
            "court_id": s.court_id,
            "suggested_by": s.suggested_by,
            "suggester_name": name,
            "changes": s.changes,
            "applied_changes": s.applied_changes,
            "note": s.note,
            "status": s.status,
            "reviewed_by": s.reviewed_by,
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "reviewed_at": s.reviewed_at.isoformat() if s.reviewed_at else None,
        }
        for s, name in rows
    ]


async def resolve_edit_suggestion(
    session: AsyncSession,
    *,
    suggestion_id: int,
    action: str,  # 'approved', 'partially_applied', or 'rejected'
    reviewer_player_id: int,
    applied_changes: Optional[dict] = None,
) -> Optional[Dict]:
    """
    Resolve an edit suggestion after approval, partial application, or rejection.

    If approved, apply changes to the court.
    Returns updated suggestion dict or None if not found.
    """
    from datetime import datetime, timezone

    result = await session.execute(
        select(CourtEditSuggestion)
        .where(CourtEditSuggestion.id == suggestion_id)
        .with_for_update()
    )
    suggestion = result.scalar_one_or_none()
    if not suggestion:
        return None

    if suggestion.status != "pending":
        resolved_status = suggestion.status
        await session.rollback()
        raise SuggestionResolutionConflictError(
            f"Suggestion has already been resolved as {resolved_status}"
        )

    update_values: Dict = {}
    applied_snapshot: Optional[Dict] = None
    if action in {"approved", "partially_applied"}:
        try:
            proposal_model = CourtEditSuggestionChanges.model_validate(suggestion.changes)
            proposal = proposal_model.model_dump(exclude_unset=True)
        except ValidationError as exc:
            await session.rollback()
            raise SuggestionResolutionValidationError(
                "Stored suggestion changes are invalid"
            ) from exc

        if action == "approved":
            applied_snapshot = proposal
        else:
            if applied_changes is None:
                await session.rollback()
                raise SuggestionResolutionValidationError(
                    "applied_changes is required for a partial approval"
                )
            try:
                selected_model = CourtEditSuggestionChanges.model_validate(applied_changes)
                selected = selected_model.model_dump(exclude_unset=True)
            except ValidationError as exc:
                await session.rollback()
                raise SuggestionResolutionValidationError(
                    "Applied suggestion changes are invalid"
                ) from exc

            if any(key not in proposal for key in selected):
                await session.rollback()
                raise SuggestionResolutionValidationError(
                    "applied_changes fields must be selected from the proposal"
                )
            applied_snapshot = selected

        update_values = dict(applied_snapshot)
        if "latitude" in update_values:
            update_values["geoJson"] = _point_geojson(
                update_values["latitude"], update_values["longitude"]
            )

    if update_values:
        await session.execute(
            update(Court).where(Court.id == suggestion.court_id).values(**update_values)
        )

    suggestion.status = action
    suggestion.applied_changes = applied_snapshot
    suggestion.reviewed_by = reviewer_player_id
    suggestion.reviewed_at = datetime.now(timezone.utc)

    try:
        await session.commit()
    except Exception:
        await session.rollback()
        raise

    return {
        "id": suggestion.id,
        "court_id": suggestion.court_id,
        "status": suggestion.status,
        "changes": suggestion.changes,
        "applied_changes": suggestion.applied_changes,
        "note": suggestion.note,
        "reviewed_at": suggestion.reviewed_at.isoformat() if suggestion.reviewed_at else None,
    }


# ---------------------------------------------------------------------------
# Sitemap helper
# ---------------------------------------------------------------------------


async def get_sitemap_courts(session: AsyncSession) -> List[Dict]:
    """Return approved courts with slugs for sitemap generation."""
    q = select(Court.slug, Court.updated_at).where(
        and_(
            Court.status == "approved",
            Court.is_active == True,  # noqa: E712
            Court.slug.isnot(None),
        )
    )
    rows = (await session.execute(q)).all()
    return [
        {
            "slug": slug,
            "updated_at": updated_at.isoformat() if updated_at else None,
        }
        for slug, updated_at in rows
    ]


async def get_placeholder_court(session: AsyncSession, location_id: str) -> Optional[Dict]:
    """
    Return the placeholder "Other / Private Court" for a location.

    Returns {id, name, location_id} or None if not found.
    """
    q = select(Court.id, Court.name, Court.location_id).where(
        Court.location_id == location_id,
        Court.is_placeholder == True,  # noqa: E712
    )
    row = (await session.execute(q)).first()
    if not row:
        return None
    return {"id": row[0], "name": row[1], "location_id": row[2]}


# ---------------------------------------------------------------------------
# Check-ins
# ---------------------------------------------------------------------------

CHECK_IN_DURATION_HOURS = 4


async def check_in(
    session: AsyncSession,
    court_id: int,
    player_id: int,
) -> Dict:
    """
    Check a player in to a court. Expires after CHECK_IN_DURATION_HOURS.

    If the player already has an active check-in at this court, refreshes it.
    If the player is checked in elsewhere, removes the old check-in first.
    """
    from datetime import datetime, timedelta, timezone

    await lock_player_for_court_update(session, player_id)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=CHECK_IN_DURATION_HOURS)

    # Remove any existing check-ins for this player (one active check-in at a time)
    await session.execute(
        CourtCheckIn.__table__.delete().where(CourtCheckIn.player_id == player_id)
    )

    check_in_record = CourtCheckIn(
        court_id=court_id,
        player_id=player_id,
        checked_in_at=now,
        expires_at=expires,
    )
    session.add(check_in_record)
    await session.flush()
    receipt = {
        "id": check_in_record.id,
        "court_id": court_id,
        "checked_in_at": check_in_record.checked_in_at.isoformat(),
        "expires_at": check_in_record.expires_at.isoformat(),
    }
    await session.commit()
    return receipt


async def check_out(
    session: AsyncSession,
    court_id: int,
    player_id: int,
) -> bool:
    """Remove a player's check-in at a court. Returns True if a row was deleted."""
    result = await session.execute(
        CourtCheckIn.__table__.delete().where(
            and_(
                CourtCheckIn.court_id == court_id,
                CourtCheckIn.player_id == player_id,
            )
        )
    )
    await session.commit()
    return result.rowcount > 0


async def get_player_active_check_in(session: AsyncSession, player_id: int) -> Optional[Dict]:
    """Return the player's latest unexpired check-in, if any."""
    result = await session.execute(
        select(CourtCheckIn.court_id, CourtCheckIn.expires_at)
        .where(CourtCheckIn.player_id == player_id, CourtCheckIn.expires_at > func.now())
        .order_by(CourtCheckIn.expires_at.desc(), CourtCheckIn.id.desc())
        .limit(1)
    )
    row = result.first()
    if row is None:
        return None
    return {"court_id": row.court_id, "expires_at": row.expires_at}


async def get_active_check_ins(
    session: AsyncSession,
    court_id: int,
) -> Dict:
    """
    Get active (non-expired) check-ins at a court as aggregate counts.

    Returns total count and a breakdown by ``Player.level`` and
    ``Player.gender``, without exposing individual player identities.

    Returns:
        Dict with shape::

            {
                "total": int,
                "breakdown": [
                    {"level": str | None, "gender": str | None, "count": int},
                    ...
                ]
            }
    """
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)

    q = (
        select(Player.level, Player.gender, func.count().label("count"))
        .join(CourtCheckIn, CourtCheckIn.player_id == Player.id)
        .where(
            and_(
                CourtCheckIn.court_id == court_id,
                CourtCheckIn.expires_at > now,
            )
        )
        .group_by(Player.level, Player.gender)
        .order_by(Player.level.asc().nulls_last(), Player.gender.asc().nulls_last())
    )
    rows = (await session.execute(q)).all()

    breakdown = [{"level": row.level, "gender": row.gender, "count": row.count} for row in rows]
    total = sum(b["count"] for b in breakdown)

    return {"total": total, "breakdown": breakdown}


# ---------------------------------------------------------------------------
# Saved courts ("My Courts")
#
# Backed by the shared ``player_home_courts`` table: a player's saved courts ARE
# their home courts (the same set surfaced publicly on the web profile). These
# helpers power the mobile "My Courts" feature and the ``is_saved`` flag embedded
# on court list/detail responses.
# ---------------------------------------------------------------------------


async def get_player_id_for_user(session: AsyncSession, user: Optional[Dict]) -> Optional[int]:
    """
    Resolve the non-placeholder player id for an (optionally authenticated) user.

    Returns None when ``user`` is None or has no real player profile, so callers
    can pair this with ``get_current_user_optional`` to derive ``is_saved``
    without forcing authentication on otherwise-public endpoints.
    """
    if not user:
        return None
    result = await session.execute(
        select(Player.id).where(
            Player.user_id == user["id"],
            Player.is_placeholder == False,  # noqa: E712
        )
    )
    return result.scalar_one_or_none()


async def save_court(session: AsyncSession, player_id: int, court_id: int) -> Dict:
    """
    Save a court to the player's "My Courts" (idempotent).

    Adds the court to ``player_home_courts`` if not already present, appending it
    after any existing entries.  The insert is atomic and uses ON CONFLICT DO
    NOTHING (against ``uq_player_home_courts_player_court``) so concurrent
    duplicate saves never cause an IntegrityError.

    Only approved, active courts may be saved.  A pending, rejected, or
    deactivated court raises ValueError with the same message as a missing court
    to avoid leaking internal status.

    Args:
        session: Database session.
        player_id: The saving player's id.
        court_id: Court to save.

    Returns:
        ``{"court_id": court_id, "saved": True}``.

    Raises:
        ValueError: If the court does not exist or is not publicly available.
    """
    court = await session.get(Court, court_id)
    if not court or court.status != "approved" or not court.is_active:
        raise ValueError(f"Court {court_id} not found")

    await lock_player_for_court_update(session, player_id)
    max_pos = (
        await session.execute(
            select(func.max(PlayerHomeCourt.position)).where(
                PlayerHomeCourt.player_id == player_id
            )
        )
    ).scalar()
    next_pos = (max_pos if max_pos is not None else -1) + 1

    stmt = (
        pg_insert(PlayerHomeCourt)
        .values(player_id=player_id, court_id=court_id, position=next_pos)
        .on_conflict_do_nothing(constraint="uq_player_home_courts_player_court")
    )
    await session.execute(stmt)
    await session.commit()
    return {"court_id": court_id, "saved": True}


async def unsave_court(session: AsyncSession, player_id: int, court_id: int) -> Dict:
    """
    Remove a court from the player's "My Courts" (idempotent).

    Returns ``{"court_id": court_id, "saved": False}`` whether or not a row was
    actually deleted, so the toggle endpoint is safe to call repeatedly.
    """
    await lock_player_for_court_update(session, player_id)
    await session.execute(
        delete(PlayerHomeCourt).where(
            and_(
                PlayerHomeCourt.player_id == player_id,
                PlayerHomeCourt.court_id == court_id,
            )
        )
    )
    await session.commit()
    return {"court_id": court_id, "saved": False}


async def get_saved_court_ids(
    session: AsyncSession,
    player_id: int,
    court_ids: Optional[List[int]] = None,
) -> Set[int]:
    """
    Return the set of court ids the player has saved.

    When ``court_ids`` is provided, the result is restricted to that subset (used
    to flag ``is_saved`` on a page of list results without scanning the player's
    entire saved set).
    """
    q = select(PlayerHomeCourt.court_id).where(PlayerHomeCourt.player_id == player_id)
    if court_ids is not None:
        if not court_ids:
            return set()
        q = q.where(PlayerHomeCourt.court_id.in_(court_ids))
    result = await session.execute(q)
    return {row[0] for row in result.all()}


async def is_court_saved(session: AsyncSession, player_id: int, court_id: int) -> bool:
    """Return True if the player has saved the given court."""
    result = await session.execute(
        select(PlayerHomeCourt.id).where(
            and_(
                PlayerHomeCourt.player_id == player_id,
                PlayerHomeCourt.court_id == court_id,
            )
        )
    )
    return result.scalar_one_or_none() is not None


async def get_saved_court_cards(session: AsyncSession, player_id: int) -> List[Dict]:
    """
    Return the player's saved courts as court cards, ordered by saved position.

    Each card mirrors the shape produced by :func:`list_courts_public` (rating,
    top tags, thumbnail, location) with ``is_saved`` set to True, so the mobile
    "My Courts" list can reuse the same row component.
    """
    rows = (
        await session.execute(
            select(
                PlayerHomeCourt.position,
                Court,
                Location.name.label("location_name"),
                Location.slug.label("location_slug"),
                Location.city.label("city"),
                Location.state.label("state"),
            )
            .join(Court, Court.id == PlayerHomeCourt.court_id)
            .outerjoin(Location, Court.location_id == Location.id)
            .where(
                and_(
                    PlayerHomeCourt.player_id == player_id,
                    Court.status == "approved",
                    Court.is_active == True,  # noqa: E712
                )
            )
            .order_by(PlayerHomeCourt.position.asc(), Court.name.asc())
        )
    ).all()

    court_ids = [row[1].id for row in rows]
    tags_map = await _batch_get_top_tags(session, court_ids, limit=3)
    photos_map = await _batch_get_thumbnails(session, court_ids)

    cards = []
    for _position, court, loc_name, loc_slug, loc_city, loc_state in rows:
        cards.append(
            {
                "id": court.id,
                "name": court.name,
                "slug": court.slug or "",
                "address": court.address,
                "location_id": court.location_id,
                "location_name": loc_name,
                "location_slug": loc_slug,
                "city": loc_city,
                "state": loc_state,
                "court_count": court.court_count,
                "surface_type": court.surface_type,
                "is_free": court.is_free,
                "has_lights": court.has_lights,
                "nets_provided": court.nets_provided,
                "latitude": court.latitude,
                "longitude": court.longitude,
                "average_rating": court.average_rating,
                "review_count": court.review_count or 0,
                "top_tags": tags_map.get(court.id, []),
                "photo_url": photos_map.get(court.id),
                "is_saved": True,
            }
        )
    return cards


# ---------------------------------------------------------------------------
# Leagues at court
# ---------------------------------------------------------------------------


async def get_leagues_at_court(
    session: AsyncSession,
    court_id: int,
) -> List[Dict]:
    """
    Get public leagues that have this court as a home court.

    Returns list of leagues with member counts.
    """
    member_count_sq = (
        select(
            LeagueMember.league_id,
            func.count(LeagueMember.id).label("member_count"),
        )
        .group_by(LeagueMember.league_id)
        .subquery()
    )

    q = (
        select(
            League.id,
            League.name,
            League.gender,
            League.level,
            func.coalesce(member_count_sq.c.member_count, 0).label("member_count"),
        )
        .join(LeagueHomeCourt, LeagueHomeCourt.league_id == League.id)
        .outerjoin(member_count_sq, League.id == member_count_sq.c.league_id)
        .where(
            and_(
                LeagueHomeCourt.court_id == court_id,
                League.is_public == True,  # noqa: E712
            )
        )
        .order_by(League.name)
    )

    rows = (await session.execute(q)).all()
    return [
        {
            "id": league_id,
            "name": name,
            "slug": None,  # Leagues use id-based routes
            "gender": gender,
            "level": level,
            "member_count": member_count,
        }
        for league_id, name, gender, level, member_count in rows
    ]
