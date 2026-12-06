"""
My Stats service — composes per-player stats for the authenticated user's
stats dashboard (GET /api/users/me/stats).

Aggregates:
- Player identity (name, city, level)
- Overall stats (wins, losses, rating, peak_rating, current_streak, etc.)
- Trophies (placement awards only — gold/silver/bronze)
- Partners and opponents breakdown
- ELO timeline (per-player date/rating pairs)

Three computation paths:
1. Fast path — no filters: read from pre-aggregated tables (PlayerSeasonStats,
   PartnershipStats, OpponentStats).
2. League-only path — ``league_id`` set, ``days`` not set: read from
   league-scoped aggregate tables (PlayerLeagueStats, PartnershipStatsLeague,
   OpponentStatsLeague) and constrain elo timeline / streak by the league's
   seasons.
3. Recompute path — ``days`` set (with or without ``league_id``): recompute
   overall / partners / opponents / elo timeline from raw Match rows joined to
   Session for the time window. Trophies are not windowed by ``days``; they
   reflect lifetime (or league-only) placements.
"""

from __future__ import annotations

import logging
from collections import Counter
from datetime import date, timedelta
from typing import Dict, List, Literal, Optional, Tuple

from sqlalchemy import Select, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from backend.database.models import (
    EloHistory,
    Match,
    OpponentStats,
    OpponentStatsLeague,
    PartnershipStats,
    PartnershipStatsLeague,
    Player,
    PlayerGlobalStats,
    PlayerLeagueStats,
    Session,
    SessionStatus,
)
from backend.services.players.player_data import generate_player_initials
from backend.services.leagues.season_awards_service import get_player_awards
from backend.services.stats.calculation_service import calculate_points
from backend.services.stats.my_stats_dates import session_day_key
from backend.services.stats.stats_calc_data import stat_eligible_match_conditions
from backend.services.tournaments.visibility import tournament_for_session
from backend.utils.constants import INITIAL_ELO

logger = logging.getLogger(__name__)

_SUBMITTED_STATUSES = (SessionStatus.SUBMITTED, SessionStatus.EDITED)


def _signed_diff_for_row(row, player_id: int) -> int:
    """Signed point diff for `player_id` from a Core ``Row`` of Match columns."""
    on_team1 = player_id in (row.team1_player1_id, row.team1_player2_id)
    return (row.team1_score - row.team2_score) if on_team1 else (row.team2_score - row.team1_score)


async def get_my_stats(
    session: AsyncSession,
    player_id: int,
    *,
    league_id: Optional[int] = None,
    days: Optional[int] = None,
    include_tournament_partners: bool = True,
) -> Optional[Dict]:
    """
    Build the full MyStatsPayload for a player.

    Args:
        session: Async database session.
        player_id: ID of the authenticated player.
        league_id: Optional league filter. When set, every aggregate is
            restricted to matches/seasons in this league.
        days: Optional time window. When set, overall/partners/opponents/
            elo_timeline are recomputed from raw match rows whose session
            date falls in the last ``days`` days.
        include_tournament_partners: Include tournament games in the partner
            rows that link to matchup details.

    Returns:
        Dict matching ``MyStatsPayload`` schema, or ``None`` if the player
        does not exist.
    """
    # --- Player identity ---------------------------------------------------
    result = await session.execute(select(Player).where(Player.id == player_id))
    player = result.scalar_one_or_none()
    if not player:
        return None

    player_name = player.full_name or player.nickname or f"Player {player_id}"
    player_avatar_url = player.profile_picture_url
    player_city = getattr(player, "city", None)
    player_level = player.level

    # --- Global rating (always lifetime) ----------------------------------
    result = await session.execute(
        select(PlayerGlobalStats).where(PlayerGlobalStats.player_id == player_id)
    )
    global_stats = result.scalar_one_or_none()
    current_rating = round(global_stats.current_rating) if global_stats else INITIAL_ELO

    date_cutoff = _days_to_cutoff(days)

    # --- Overall + peak + partners + opponents (path-dependent) -----------
    if days is None:
        overall = await _overall_from_aggregates(session, player_id, league_id)
        peak_rating = await _peak_rating_from_aggregates(session, player_id, league_id)
        partner_ties, opponent_ties = await _ranked_relation_ties(session, player_id, league_id)
        partners = None
        if not include_tournament_partners and league_id is None:
            partners = await _lifetime_partners_without_tournaments(session, player_id)
        if partners is None:
            partners = await _partners_from_aggregates(session, player_id, league_id, partner_ties)
        opponents = await _opponents_from_aggregates(session, player_id, league_id, opponent_ties)
    else:
        match_ids, overall = await _overall_from_matches(
            session, player_id, league_id, date_cutoff
        )
        peak_rating = await _peak_rating_from_match_ids(session, player_id, match_ids)
        partners = await _relations_from_matches(
            session,
            player_id,
            match_ids,
            "partner",
            include_tournaments=include_tournament_partners,
        )
        opponents = await _relations_from_matches(session, player_id, match_ids, "opponent")

    if peak_rating is None:
        peak_rating = current_rating

    # --- Streak (always bounded by filters when set) ----------------------
    current_streak = await _compute_current_streak(
        session, player_id, league_id=league_id, date_cutoff=date_cutoff
    )

    # --- ELO timeline (path-dependent) ------------------------------------
    if days is None:
        elo_timeline = await _elo_timeline_full(session, player_id, league_id)
    else:
        elo_timeline = await _elo_timeline_for_match_ids(session, player_id, match_ids)

    # --- Trophies ---------------------------------------------------------
    # Trophies are not windowed by ``days`` — they always reflect lifetime
    # (or league-scoped) placement awards. Documented in the P3.5 plan.
    all_awards = await get_player_awards(session, player_id)
    trophies = [
        {
            "league_id": a["league_id"],
            "league_name": a.get("league_name", ""),
            "season_name": a.get("season_name", ""),
            "place": a["rank"],
        }
        for a in all_awards
        if a.get("award_type") == "placement"
        and a.get("rank") is not None
        and (league_id is None or a.get("league_id") == league_id)
    ]

    return {
        "player_name": player_name,
        "player_avatar_url": player_avatar_url,
        "player_city": player_city,
        "player_level": player_level,
        "overall": {
            **overall,
            "rating": current_rating,
            "peak_rating": peak_rating,
            "current_streak": current_streak,
        },
        "trophies": trophies,
        "partners": partners,
        "opponents": opponents,
        "elo_timeline": elo_timeline,
    }


# ---------------------------------------------------------------------------
# Filter helpers
# ---------------------------------------------------------------------------


def _days_to_cutoff(days: Optional[int]) -> Optional[str]:
    """Translate a positive ``days`` window into an inclusive YYYY-MM-DD cutoff."""
    if days is None:
        return None
    return (date.today() - timedelta(days=days)).isoformat()


def _player_team_clause(player_id: int):
    """Boolean clause matching matches where ``player_id`` is on either team."""
    return (
        (Match.team1_player1_id == player_id)
        | (Match.team1_player2_id == player_id)
        | (Match.team2_player1_id == player_id)
        | (Match.team2_player2_id == player_id)
    )


# ---------------------------------------------------------------------------
# Aggregate-table paths (no ``days``)
# ---------------------------------------------------------------------------


async def _overall_from_aggregates(
    session: AsyncSession, player_id: int, league_id: Optional[int]
) -> Dict:
    """Build the overall block from pre-aggregated tables.

    Lifetime (``league_id is None``) reads ``PlayerGlobalStats`` — a single row
    holding true cross-league totals. League-scoped reads from
    ``PlayerLeagueStats``.
    """
    if league_id is None:
        result = await session.execute(
            select(PlayerGlobalStats).where(PlayerGlobalStats.player_id == player_id)
        )
        row = result.scalar_one_or_none()
        games_played = row.total_games if row else 0
        wins = row.total_wins if row else 0
        win_rate = (wins / games_played * 100) if games_played else 0.0
        avg_point_diff = float(row.avg_point_diff) if row else 0.0
        return {
            "wins": wins,
            "losses": games_played - wins,
            "games_played": games_played,
            "win_rate": round(win_rate, 1),
            "avg_point_diff": round(avg_point_diff, 1),
        }

    result = await session.execute(
        select(PlayerLeagueStats).where(
            PlayerLeagueStats.player_id == player_id,
            PlayerLeagueStats.league_id == league_id,
        )
    )
    row = result.scalar_one_or_none()
    games_played = row.games if row else 0
    wins = row.wins if row else 0
    win_rate = (wins / games_played * 100) if games_played else 0.0
    avg_point_diff = float(row.avg_point_diff) if row else 0.0
    return {
        "wins": wins,
        "losses": games_played - wins,
        "games_played": games_played,
        "win_rate": round(win_rate, 1),
        "avg_point_diff": round(avg_point_diff, 1),
    }


async def _peak_rating_from_aggregates(
    session: AsyncSession, player_id: int, league_id: Optional[int]
) -> Optional[int]:
    """Peak ``elo_after`` for a player, optionally constrained to a league.

    Uses ``Session.league_id == league_id`` so that gap-game sessions
    (league_id set, season_id NULL) are included.  The former
    ``Season.id``-subquery excluded gap games because their season_id is NULL.
    """
    query = select(func.max(EloHistory.elo_after)).where(EloHistory.player_id == player_id)
    if league_id is not None:
        query = (
            query.join(Match, EloHistory.match_id == Match.id)
            .join(Session, Match.session_id == Session.id)
            .where(Session.league_id == league_id)
        )
    result = await session.execute(query)
    peak = result.scalar()
    return round(peak) if peak is not None else None


async def _ranked_relation_ties(
    session: AsyncSession, player_id: int, league_id: Optional[int]
) -> tuple[Counter[int], Counter[int]]:
    """Count legacy draws separately from the pre-aggregated wins and games."""
    query = (
        select(
            Match.team1_player1_id,
            Match.team1_player2_id,
            Match.team2_player1_id,
            Match.team2_player2_id,
        )
        .outerjoin(Session, Match.session_id == Session.id)
        .where(
            _player_team_clause(player_id),
            Match.team1_score == Match.team2_score,
            *stat_eligible_match_conditions(),
        )
    )
    if league_id is not None:
        query = query.where(Session.league_id == league_id)
    partners: Counter[int] = Counter()
    opponents: Counter[int] = Counter()
    for row in (await session.execute(query)).all():
        team1 = (row.team1_player1_id, row.team1_player2_id)
        team2 = (row.team2_player1_id, row.team2_player2_id)
        own, other = (team1, team2) if player_id in team1 else (team2, team1)
        partners.update(pid for pid in own if pid != player_id)
        opponents.update(other)
    return partners, opponents


async def _partners_from_aggregates(
    session: AsyncSession, player_id: int, league_id: Optional[int], ties: Counter[int]
) -> List[Dict]:
    """Partners breakdown from PartnershipStats / PartnershipStatsLeague."""
    PartnerPlayer = aliased(Player)
    if league_id is None:
        query = (
            select(
                PartnershipStats,
                PartnerPlayer.id.label("partner_player_id"),
                PartnerPlayer.full_name.label("partner_name"),
                PartnerPlayer.profile_picture_url.label("partner_avatar_url"),
            )
            .join(PartnerPlayer, PartnershipStats.partner_id == PartnerPlayer.id)
            .where(PartnershipStats.player_id == player_id, PartnerPlayer.deleted_at.is_(None))
            .order_by(PartnershipStats.points.desc(), PartnershipStats.win_rate.desc())
        )
    else:
        query = (
            select(
                PartnershipStatsLeague,
                PartnerPlayer.id.label("partner_player_id"),
                PartnerPlayer.full_name.label("partner_name"),
                PartnerPlayer.profile_picture_url.label("partner_avatar_url"),
            )
            .join(PartnerPlayer, PartnershipStatsLeague.partner_id == PartnerPlayer.id)
            .where(
                PartnershipStatsLeague.player_id == player_id,
                PartnershipStatsLeague.league_id == league_id,
                PartnerPlayer.deleted_at.is_(None),
            )
            .order_by(
                PartnershipStatsLeague.points.desc(),
                PartnershipStatsLeague.win_rate.desc(),
            )
        )
    result = await session.execute(query)
    return [
        _build_relation_row(
            player_id=row.partner_player_id,
            full_name=row.partner_name,
            avatar_url=row.partner_avatar_url,
            games=row[0].games,
            wins=row[0].wins,
            ties=ties[row.partner_player_id],
            # Stored win_rate is canonically 0-1; the payload contract is 0-100
            # (the days-windowed path computes wins/games*100 directly).
            win_rate=row[0].win_rate * 100,
        )
        for row in result.all()
    ]


async def _lifetime_partners_without_tournaments(
    session: AsyncSession, player_id: int
) -> List[Dict] | None:
    """Use the aggregate fast path unless this player has pilot games in it."""
    tournament = tournament_for_session(Match.session_id).exists()
    if not await has_ranked_tournament_games(session, player_id):
        return None

    return await _relations_from_matches(
        session, player_id, _ranked_games(player_id).where(~tournament), "partner", lifetime=True
    )


def _ranked_games(player_id: int):
    return (
        select(Match.id)
        .outerjoin(Session, Match.session_id == Session.id)
        .where(_player_team_clause(player_id), *stat_eligible_match_conditions())
    )


async def has_ranked_tournament_games(session: AsyncSession, player_id: int) -> bool:
    tournament = tournament_for_session(Match.session_id).exists()
    return await session.scalar(_ranked_games(player_id).where(tournament).limit(1)) is not None


async def _opponents_from_aggregates(
    session: AsyncSession, player_id: int, league_id: Optional[int], ties: Counter[int]
) -> List[Dict]:
    """Opponents breakdown from OpponentStats / OpponentStatsLeague."""
    OpponentPlayer = aliased(Player)
    if league_id is None:
        query = (
            select(
                OpponentStats,
                OpponentPlayer.id.label("opponent_player_id"),
                OpponentPlayer.full_name.label("opponent_name"),
                OpponentPlayer.profile_picture_url.label("opponent_avatar_url"),
            )
            .join(OpponentPlayer, OpponentStats.opponent_id == OpponentPlayer.id)
            .where(OpponentStats.player_id == player_id, OpponentPlayer.deleted_at.is_(None))
            .order_by(OpponentStats.points.desc(), OpponentStats.win_rate.desc())
        )
    else:
        query = (
            select(
                OpponentStatsLeague,
                OpponentPlayer.id.label("opponent_player_id"),
                OpponentPlayer.full_name.label("opponent_name"),
                OpponentPlayer.profile_picture_url.label("opponent_avatar_url"),
            )
            .join(OpponentPlayer, OpponentStatsLeague.opponent_id == OpponentPlayer.id)
            .where(
                OpponentStatsLeague.player_id == player_id,
                OpponentStatsLeague.league_id == league_id,
                OpponentPlayer.deleted_at.is_(None),
            )
            .order_by(
                OpponentStatsLeague.points.desc(),
                OpponentStatsLeague.win_rate.desc(),
            )
        )
    result = await session.execute(query)
    return [
        _build_relation_row(
            player_id=row.opponent_player_id,
            full_name=row.opponent_name,
            avatar_url=row.opponent_avatar_url,
            games=row[0].games,
            wins=row[0].wins,
            ties=ties[row.opponent_player_id],
            # Stored win_rate is canonically 0-1; the payload contract is 0-100
            # (the days-windowed path computes wins/games*100 directly).
            win_rate=row[0].win_rate * 100,
        )
        for row in result.all()
    ]


async def has_opponent_aggregate(
    session: AsyncSession, player_id: int, opponent_id: int, league_id: int | None
) -> bool:
    """Check whether My Stats already identifies this active opponent to the viewer."""
    stats = OpponentStats if league_id is None else OpponentStatsLeague
    query = select(stats.opponent_id).where(
        stats.player_id == player_id, stats.opponent_id == opponent_id, stats.games > 0
    )
    if league_id is not None:
        query = query.where(OpponentStatsLeague.league_id == league_id)
    return await session.scalar(query.limit(1)) is not None


async def _elo_timeline_full(
    session: AsyncSession, player_id: int, league_id: Optional[int]
) -> List[Dict]:
    """Per-player ELO timeline (lifetime or league-scoped).

    Uses ``Session.league_id == league_id`` so that gap-game sessions
    (league_id set, season_id NULL) are included in the timeline.
    """
    query = (
        select(EloHistory.date, EloHistory.elo_after)
        .where(EloHistory.player_id == player_id)
        .order_by(EloHistory.date.asc(), EloHistory.match_id.asc())
    )
    if league_id is not None:
        query = (
            query.join(Match, EloHistory.match_id == Match.id)
            .join(Session, Match.session_id == Session.id)
            .where(Session.league_id == league_id)
        )
    result = await session.execute(query)
    elo_by_date: Dict[str, float] = {}
    for elo_date, elo_after in result.all():
        elo_by_date[elo_date] = round(elo_after)
    return [{"date": d, "rating": r} for d, r in elo_by_date.items()]


# ---------------------------------------------------------------------------
# Recompute paths (``days`` set)
# ---------------------------------------------------------------------------


async def _overall_from_matches(
    session: AsyncSession,
    player_id: int,
    league_id: Optional[int],
    date_cutoff: Optional[str],
) -> Tuple[List[int], Dict]:
    """Recompute overall stats from raw Match rows in the time window.

    Returns:
        (match_ids, overall_dict). ``match_ids`` is the list of qualifying
        match ids — passed to downstream helpers so they can constrain
        peak / partners / opponents / elo_timeline to the same set.
    """
    query = (
        select(
            Match.id,
            Match.team1_player1_id,
            Match.team1_player2_id,
            Match.team2_player1_id,
            Match.team2_player2_id,
            Match.team1_score,
            Match.team2_score,
            Match.winner,
        )
        .select_from(Match)
        .join(Session, Match.session_id == Session.id)
        .where(
            Session.status.in_(_SUBMITTED_STATUSES),
            _player_team_clause(player_id),
        )
    )
    if date_cutoff is not None:
        query = query.where(session_day_key() >= date_cutoff)
    if league_id is not None:
        # Use Session.league_id directly so gap-game sessions (league_id set,
        # season_id NULL) are included.  The former season-subquery excluded
        # gap games because season_id=NULL is never IN a list of season ids.
        query = query.where(Session.league_id == league_id)

    rows = (await session.execute(query)).all()

    match_ids: List[int] = []
    games_played = 0
    wins = 0
    losses = 0
    point_diff_total = 0

    for row in rows:
        match_ids.append(row.id)
        on_team1 = row.team1_player1_id == player_id or row.team1_player2_id == player_id
        point_diff_total += _signed_diff_for_row(row, player_id)
        if row.winner == -1:
            # Tie — counts toward games_played but not wins/losses.
            games_played += 1
            continue

        games_played += 1
        player_won = (on_team1 and row.winner == 1) or (not on_team1 and row.winner == 2)
        if player_won:
            wins += 1
        else:
            losses += 1

    win_rate = round((wins / games_played) * 100, 1) if games_played else 0.0
    avg_point_diff = round(point_diff_total / games_played, 1) if games_played else 0.0

    return match_ids, {
        "wins": wins,
        "losses": losses,
        "games_played": games_played,
        "win_rate": win_rate,
        "avg_point_diff": avg_point_diff,
    }


async def _peak_rating_from_match_ids(
    session: AsyncSession, player_id: int, match_ids: List[int]
) -> Optional[int]:
    """MAX(elo_after) for a player constrained to a list of match ids."""
    if not match_ids:
        return None
    result = await session.execute(
        select(func.max(EloHistory.elo_after)).where(
            EloHistory.player_id == player_id,
            EloHistory.match_id.in_(match_ids),
        )
    )
    peak = result.scalar()
    return round(peak) if peak is not None else None


async def _relations_from_matches(
    session: AsyncSession,
    player_id: int,
    match_ids: List[int] | Select[tuple[int]],
    role: Literal["partner", "opponent"],
    *,
    include_tournaments: bool = True,
    lifetime: bool = False,
) -> List[Dict]:
    """Aggregate partner/opponent stats from a list of qualifying match ids.

    Walks the relevant rows in Python and resolves player names in one query.
    """
    if isinstance(match_ids, list) and not match_ids:
        return []

    winner = Match.winner
    if lifetime:
        winner = case(
            (Match.team1_score > Match.team2_score, 1),
            (Match.team2_score > Match.team1_score, 2),
            else_=-1,
        )
    query = select(
        Match.team1_player1_id,
        Match.team1_player2_id,
        Match.team2_player1_id,
        Match.team2_player2_id,
        winner.label("winner"),
    ).where(Match.id.in_(match_ids))
    if not include_tournaments:
        query = query.where(~tournament_for_session(Match.session_id).exists())
    rows = (await session.execute(query)).all()

    # other_id -> [games, wins, ties]
    counter: Dict[int, List[int]] = {}
    for row in rows:
        team1 = (row.team1_player1_id, row.team1_player2_id)
        team2 = (row.team2_player1_id, row.team2_player2_id)
        on_team1 = player_id in team1
        my_team = team1 if on_team1 else team2
        their_team = team2 if on_team1 else team1
        won = (on_team1 and row.winner == 1) or (not on_team1 and row.winner == 2)

        if role == "partner":
            others = [pid for pid in my_team if pid != player_id]
        else:
            others = list(their_team)

        for other_id in others:
            entry = counter.setdefault(other_id, [0, 0, 0])
            entry[0] += 1
            if won:
                entry[1] += 1
            elif row.winner == -1:
                entry[2] += 1

    if not counter:
        return []

    other_ids = list(counter.keys())
    name_rows = (
        await session.execute(
            select(Player.id, Player.full_name, Player.profile_picture_url).where(
                Player.id.in_(other_ids), Player.deleted_at.is_(None)
            )
        )
    ).all()
    players = {
        pid: {"name": name, "avatar_url": avatar_url} for pid, name, avatar_url in name_rows
    }

    out: List[Dict] = []
    for other_id, (games, wins, ties) in counter.items():
        if other_id not in players:
            continue
        player = players[other_id]
        win_rate = round((wins / games) * 100, 1) if games else 0.0
        out.append(
            _build_relation_row(
                player_id=other_id,
                full_name=player["name"],
                avatar_url=player["avatar_url"],
                games=games,
                wins=wins,
                ties=ties,
                win_rate=win_rate,
            )
        )
    if lifetime:

        def global_partner_rank(row):
            wins = row["wins"]
            points = calculate_points(wins, row["games_played"] - wins, {})
            return -points, -row["win_rate"]

        out.sort(key=global_partner_rank)
    else:
        out.sort(key=lambda r: (-r["games_played"], -r["win_rate"]))
    return out


async def _elo_timeline_for_match_ids(
    session: AsyncSession, player_id: int, match_ids: List[int]
) -> List[Dict]:
    """ELO timeline restricted to a list of match ids."""
    if not match_ids:
        return []
    result = await session.execute(
        select(EloHistory.date, EloHistory.elo_after)
        .where(
            EloHistory.player_id == player_id,
            EloHistory.match_id.in_(match_ids),
        )
        .order_by(EloHistory.date.asc(), EloHistory.match_id.asc())
    )
    elo_by_date: Dict[str, float] = {}
    for elo_date, elo_after in result.all():
        elo_by_date[elo_date] = round(elo_after)
    return [{"date": d, "rating": r} for d, r in elo_by_date.items()]


# ---------------------------------------------------------------------------
# Streak (shared)
# ---------------------------------------------------------------------------


async def _compute_current_streak(
    session: AsyncSession,
    player_id: int,
    *,
    league_id: Optional[int] = None,
    date_cutoff: Optional[str] = None,
) -> int:
    """Compute the current win/loss streak for a player.

    Walks match results from newest to oldest (submitted sessions only).
    Returns a positive integer for a win streak, negative for a loss streak,
    and 0 when there are no completed matches.

    Args:
        session: Async database session.
        player_id: ID of the player.
        league_id: Restrict to sessions whose season belongs to this league.
        date_cutoff: Inclusive YYYY-MM-DD cutoff on Session.date.

    Returns:
        Integer streak value (positive = wins, negative = losses, 0 = none).
    """
    query = (
        select(Match.winner, Match.team1_player1_id, Match.team1_player2_id)
        .select_from(Match)
        .join(Session, Match.session_id == Session.id)
        .where(
            Session.status.in_(_SUBMITTED_STATUSES),
            _player_team_clause(player_id),
        )
        .order_by(Match.id.desc())
        .limit(50)
    )
    if league_id is not None:
        # Use Session.league_id directly so gap-game sessions (league_id set,
        # season_id NULL) contribute to the league streak.
        query = query.where(Session.league_id == league_id)
    if date_cutoff is not None:
        query = query.where(session_day_key() >= date_cutoff)

    result = await session.execute(query)
    rows = result.all()

    if not rows:
        return 0

    streak = 0
    streak_sign: Optional[int] = None  # +1 for win streak, -1 for loss streak

    for row in rows:
        on_team1 = row.team1_player1_id == player_id or row.team1_player2_id == player_id
        if row.winner == -1:
            # Tie — treat as neutral; stop streak counting
            break
        player_won = (on_team1 and row.winner == 1) or (not on_team1 and row.winner == 2)
        result_sign = 1 if player_won else -1

        if streak_sign is None:
            streak_sign = result_sign
            streak = result_sign
        elif result_sign == streak_sign:
            streak += result_sign
        else:
            break

    return streak


# ---------------------------------------------------------------------------
# Relation row builder (shared)
# ---------------------------------------------------------------------------


def _build_relation_row(
    player_id: int,
    full_name: Optional[str],
    avatar_url: Optional[str],
    games: int,
    wins: int,
    win_rate: float,
    ties: int = 0,
) -> Dict:
    """Build a partner/opponent row dict matching ``MyStatsRelationStat``.

    Args:
        player_id: ID of the partner or opponent player.
        full_name: Full name used to derive display_name and initials.
        avatar_url: Uploaded player profile photo URL, when available.
        games: Total games played together/against.
        wins: Number of wins.
        win_rate: Win rate percentage.
        ties: Drawn games. The aggregate snapshot may still be refreshing.

    Returns:
        Dict with keys matching ``MyStatsRelationStat``.
    """
    normalized_full_name = " ".join((full_name or "").split()) or None
    name = normalized_full_name or f"Player {player_id}"
    initials = generate_player_initials(name)
    parts = name.split()
    if normalized_full_name is not None and len(parts) >= 2:
        display_name = f"{parts[0][0]}. {parts[-1]}"
    else:
        display_name = name

    losses_and_ties = max(games - wins, 0)
    ties = min(ties, losses_and_ties)
    return {
        "player_id": player_id,
        "display_name": display_name,
        "full_name": normalized_full_name,
        "initials": initials,
        "avatar_url": avatar_url,
        "games_played": games,
        "wins": wins,
        "losses": losses_and_ties - ties,
        "ties": ties,
        "win_rate": round(float(win_rate), 1),
    }
