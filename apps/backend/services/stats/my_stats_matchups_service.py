"""Matchup records for two players who played on the same side."""

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import and_, case, func, or_, select, Subquery, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from backend.database.models import Match, Player, Session
from backend.models.schemas.stats import (
    MyStatsMatchupCursor,
    MyStatsMatchupGame,
    MyStatsMatchupHistory,
    MyStatsMatchupPlayer,
    MyStatsMatchupRecord,
    MyStatsMatchupRow,
    MyStatsPartnerMatchups,
)
from backend.services.players.player_lifecycle import historical_id, historical_name
from backend.services.stats.my_stats_dates import session_day_key
from backend.services.stats.my_stats_service import _SUBMITTED_STATUSES, _days_to_cutoff
from backend.services.stats.stats_calc_data import stat_eligible_match_conditions
from backend.services.tournaments.visibility import tournament_for_session


@dataclass
class _Record:
    wins: int = 0
    losses: int = 0
    ties: int = 0
    point_diff: int = 0

    def add(self, wins: int, losses: int, ties: int, point_diff: int) -> None:
        self.wins += wins
        self.losses += losses
        self.ties += ties
        self.point_diff += point_diff

    def stats(self) -> MyStatsMatchupRecord:
        games = self.wins + self.losses + self.ties
        return MyStatsMatchupRecord(
            games_played=games,
            wins=self.wins,
            losses=self.losses,
            ties=self.ties,
            win_rate=round(self.wins / games * 100, 1) if games else 0,
            avg_point_diff=round(self.point_diff / games, 1) if games else 0,
        )


def _player(player_id: int, name: str | None, deleted_at: object | None) -> MyStatsMatchupPlayer:
    return MyStatsMatchupPlayer(
        player_id=historical_id(player_id, deleted_at),
        name=historical_name(name, deleted_at).strip() or f"Player {player_id}",
    )


def _shared_games(
    player_id: int,
    partner_id: int,
    league_id: int | None,
    days: int | None,
    include_tournaments: bool,
) -> Subquery:
    team1 = (Match.team1_player1_id, Match.team1_player2_id)
    team2 = (Match.team2_player1_id, Match.team2_player2_id)

    def is_partnership(team):
        first, second = team
        return or_(
            and_(first == player_id, second == partner_id),
            and_(first == partner_id, second == player_id),
        )

    on_team1 = is_partnership(team1)
    opponent_a = case((on_team1, team2[0]), else_=team1[0])
    opponent_b = case((on_team1, team2[1]), else_=team1[1])
    first_id = func.least(opponent_a, opponent_b).label("first_id")
    second_id = func.greatest(opponent_a, opponent_b).label("second_id")
    session_day = session_day_key()
    if days is None:
        # Lifetime rows use the same ranked-intent rules as the aggregate tables.
        scope = stat_eligible_match_conditions()
        tie = Match.team1_score == Match.team2_score
        team1_won = Match.team1_score > Match.team2_score
    else:
        scope = (Session.status.in_(_SUBMITTED_STATUSES), session_day >= _days_to_cutoff(days))
        tie = Match.winner == -1
        team1_won = Match.winner == 1

    won = case((on_team1, team1_won), else_=~team1_won)
    result = case((tie, "D"), (won, "W"), else_="L").label("result")
    query = (
        select(
            Match.id,
            session_day.label("session_date"),
            first_id,
            second_id,
            case((on_team1, Match.team1_score), else_=Match.team2_score).label("my_score"),
            case((on_team1, Match.team2_score), else_=Match.team1_score).label("opponent_score"),
            result,
        )
        .select_from(Match)
        .outerjoin(Session, Match.session_id == Session.id)
        .where(or_(on_team1, is_partnership(team2)), *scope)
    )
    if league_id is not None:
        query = query.where(Session.league_id == league_id)
    if not include_tournaments:
        query = query.where(~tournament_for_session(Match.session_id).exists())
    return query.subquery()


def _with_opponents(games: Subquery):
    first, second = aliased(Player), aliased(Player)
    return (
        select(
            games,
            first.full_name.label("first_name"),
            first.deleted_at.label("first_deleted_at"),
            second.full_name.label("second_name"),
            second.deleted_at.label("second_deleted_at"),
            case((first.deleted_at.is_not(None), 0), else_=first.id).label("first_visible_id"),
            case((second.deleted_at.is_not(None), 0), else_=second.id).label("second_visible_id"),
        )
        .join(first, games.c.first_id == first.id)
        .join(second, games.c.second_id == second.id)
    )


def _opponent_pair(row) -> list[MyStatsMatchupPlayer]:
    return sorted(
        (
            _player(row.first_id, row.first_name, row.first_deleted_at),
            _player(row.second_id, row.second_name, row.second_deleted_at),
        ),
        key=lambda player: (player.name.casefold(), player.player_id or 0),
    )


async def _active_partner(
    session: AsyncSession, player_id: int, partner_id: int
) -> MyStatsMatchupPlayer | None:
    if player_id == partner_id:
        return None
    row = (
        await session.execute(
            select(Player.full_name).where(Player.id == partner_id, Player.deleted_at.is_(None))
        )
    ).one_or_none()
    return _player(partner_id, row.full_name, None) if row is not None else None


def _breakdown_rows(
    groups: Mapping[tuple[int | None, ...], _Record],
    players: Mapping[int | None, MyStatsMatchupPlayer],
) -> list[MyStatsMatchupRow]:
    rows = [
        MyStatsMatchupRow(
            players=[players[player_id] for player_id in ids], **record.stats().model_dump()
        )
        for ids, record in groups.items()
    ]
    return sorted(
        rows,
        key=lambda row: (
            -row.games_played,
            -row.win_rate,
            tuple((player.name.casefold(), player.player_id or 0) for player in row.players),
        ),
    )


async def get_partner_matchups(
    session: AsyncSession,
    player_id: int,
    partner_id: int,
    *,
    league_id: int | None = None,
    days: int | None = None,
    include_tournaments: bool = False,
) -> MyStatsPartnerMatchups | None:
    """Return the viewer's shared record and two rollups of the same games."""
    partner = await _active_partner(session, player_id, partner_id)
    if partner is None:
        return None

    games = _shared_games(player_id, partner_id, league_id, days, include_tournaments).c
    counts = (
        select(
            games.first_id,
            games.second_id,
            func.count().filter(games.result == "W").label("wins"),
            func.count().filter(games.result == "L").label("losses"),
            func.count().filter(games.result == "D").label("ties"),
            func.sum(games.my_score - games.opponent_score).label("point_diff"),
        )
        .group_by(games.first_id, games.second_id)
        .subquery()
    )
    rows = (await session.execute(_with_opponents(counts))).all()
    if not rows:
        return None

    total = _Record()
    teams: defaultdict[tuple[int | None, ...], _Record] = defaultdict(_Record)
    opponents: defaultdict[tuple[int | None, ...], _Record] = defaultdict(_Record)
    players: dict[int | None, MyStatsMatchupPlayer] = {}
    for row in rows:
        pair = _opponent_pair(row)
        ids = tuple(player.player_id for player in pair)
        for player in pair:
            players[player.player_id] = player
        values = (row.wins, row.losses, row.ties, row.point_diff)
        total.add(*values)
        teams[ids].add(*values)
        for opponent_id in dict.fromkeys(ids):
            opponents[(opponent_id,)].add(*values)

    return MyStatsPartnerMatchups(
        partner=partner,
        record=total.stats(),
        teams=_breakdown_rows(teams, players),
        opponents=_breakdown_rows(opponents, players),
    )


async def get_partner_matchup_history(
    session: AsyncSession,
    player_id: int,
    partner_id: int,
    opponent_id: int,
    second_opponent_id: int | None,
    *,
    league_id: int | None = None,
    days: int | None = None,
    before: MyStatsMatchupCursor | None = None,
    limit: int = 30,
    include_tournaments: bool = False,
) -> MyStatsMatchupHistory | None:
    """Read the same games as the matchup record, in descending date and ID order."""
    partner = await _active_partner(session, player_id, partner_id)
    if partner is None:
        return None

    labeled = _with_opponents(
        _shared_games(player_id, partner_id, league_id, days, include_tournaments)
    ).subquery()
    first, second = labeled.c.first_visible_id, labeled.c.second_visible_id
    if second_opponent_id is None:
        matches_opponent = or_(first == opponent_id, second == opponent_id)
    else:
        matches_opponent = or_(
            and_(first == opponent_id, second == second_opponent_id),
            and_(first == second_opponent_id, second == opponent_id),
        )

    # Zero represents a deleted player in the filter, so the result never exposes
    # or accepts a retained internal ID for a deleted player.
    date_key = func.coalesce(labeled.c.session_date, "")
    query = select(labeled).where(matches_opponent)
    if before is not None:
        query = query.where(
            tuple_(date_key, labeled.c.id) < tuple_(before.session_date or "", before.id)
        )
    rows = (
        await session.execute(
            query.order_by(date_key.desc(), labeled.c.id.desc()).limit(limit + 1)
        )
    ).all()
    if not rows:
        return None

    games = [
        MyStatsMatchupGame(
            id=row.id,
            session_date=row.session_date,
            my_score=row.my_score,
            opponent_score=row.opponent_score,
            result=row.result,
            opponents=_opponent_pair(row),
        )
        for row in rows[:limit]
    ]
    opponents = games[0].opponents
    if second_opponent_id is None:
        opponents = [player for player in opponents if (player.player_id or 0) == opponent_id][:1]
    return MyStatsMatchupHistory(
        partner=partner,
        opponents=opponents,
        games=games,
        next_cursor=(
            MyStatsMatchupCursor(session_date=games[-1].session_date, id=games[-1].id)
            if len(rows) > limit
            else None
        ),
    )
