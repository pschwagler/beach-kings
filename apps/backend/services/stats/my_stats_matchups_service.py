"""Records and game history for the viewer's own matchups."""

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import and_, case, false, func, or_, select, Subquery, tuple_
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
    MyStatsSharedGame,
    MyStatsSharedHistory,
    MyStatsSharedRecord,
)
from backend.services.players.player_lifecycle import historical_id, historical_name
from backend.services.stats.my_stats_dates import session_day_key
from backend.services.stats.my_stats_service import (
    _SUBMITTED_STATUSES,
    _days_to_cutoff,
    has_opponent_aggregate,
    has_ranked_tournament_games,
)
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

    def summary(self, *, aggregate_precision: bool = False) -> MyStatsSharedRecord:
        games = self.wins + self.losses + self.ties
        win_ratio = self.wins / games if games else 0
        if aggregate_precision:
            # Lifetime aggregate rows store the ratio to three decimal places.
            win_ratio = round(win_ratio, 3)
        return MyStatsSharedRecord(
            games_played=games,
            wins=self.wins,
            losses=self.losses,
            ties=self.ties,
            win_rate=round(win_ratio * 100, 1),
        )

    def stats(self) -> MyStatsMatchupRecord:
        summary = self.summary()
        games = summary.games_played
        return MyStatsMatchupRecord(
            **summary.model_dump(),
            avg_point_diff=round(self.point_diff / games, 1) if games else 0,
        )


def _player(player_id: int, name: str | None, deleted_at: object | None) -> MyStatsMatchupPlayer:
    return MyStatsMatchupPlayer(
        player_id=historical_id(player_id, deleted_at),
        name=historical_name(name, deleted_at).strip() or f"Player {player_id}",
    )


_TEAM1 = (Match.team1_player1_id, Match.team1_player2_id)
_TEAM2 = (Match.team2_player1_id, Match.team2_player2_id)


def _match_relationship(player_id: int, peer_id: int, against: bool):
    on_team1 = or_(*[position == player_id for position in _TEAM1])
    on_team2 = or_(*[position == player_id for position in _TEAM2])
    peer_on_team1 = or_(*[position == peer_id for position in _TEAM1])
    peer_on_team2 = or_(*[position == peer_id for position in _TEAM2])
    if against:
        relationship = or_(and_(on_team1, peer_on_team2), and_(on_team2, peer_on_team1))
    else:
        on_team1 = and_(on_team1, peer_on_team1)
        relationship = or_(on_team1, and_(on_team2, peer_on_team2))
    return on_team1, relationship


def _shared_games(
    player_id: int,
    peer_id: int,
    league_id: int | None,
    days: int | None,
    include_tournaments: bool,
    *,
    against: bool = False,
) -> Subquery:
    team1, team2 = _TEAM1, _TEAM2
    on_team1, relationship = _match_relationship(player_id, peer_id, against)

    teammate_id = case(
        (team1[0] == player_id, team1[1]),
        (team1[1] == player_id, team1[0]),
        (team2[0] == player_id, team2[1]),
        else_=team2[0],
    ).label("teammate_id")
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
            Match.session_id,
            session_day.label("session_date"),
            teammate_id,
            first_id,
            second_id,
            case((on_team1, Match.team1_score), else_=Match.team2_score).label("my_score"),
            case((on_team1, Match.team2_score), else_=Match.team1_score).label("opponent_score"),
            result,
        )
        .select_from(Match)
        .outerjoin(Session, Match.session_id == Session.id)
        .where(relationship, *scope)
    )
    if league_id is not None:
        query = query.where(Session.league_id == league_id)
    if not include_tournaments:
        query = query.where(~tournament_for_session(Match.session_id).exists())
    return query.subquery()


async def _has_visible_shared_game(
    session: AsyncSession,
    player_id: int,
    peer_id: int,
    league_id: int | None,
    against: bool,
    include_tournaments: bool,
) -> bool:
    """Confirm the viewer can identify an active peer outside the selected range."""
    _, relationship = _match_relationship(player_id, peer_id, against)
    query = (
        select(Match.id)
        .outerjoin(Session, Match.session_id == Session.id)
        .where(
            relationship,
            or_(
                Session.status.in_(_SUBMITTED_STATUSES),
                and_(Session.id.is_(None), Match.ranked_intent.is_(True)),
            ),
        )
    )
    if league_id is not None:
        query = query.where(Session.league_id == league_id)
    if not include_tournaments:
        query = query.where(~tournament_for_session(Match.session_id).exists())
    return await session.scalar(query.limit(1)) is not None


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


async def _active_peer(
    session: AsyncSession, player_id: int, peer_id: int
) -> MyStatsMatchupPlayer | None:
    if player_id == peer_id:
        return None
    row = (
        await session.execute(
            select(Player.full_name).where(Player.id == peer_id, Player.deleted_at.is_(None))
        )
    ).one_or_none()
    return _player(peer_id, row.full_name, None) if row is not None else None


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
    partner = await _active_peer(session, player_id, partner_id)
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
    partner = await _active_peer(session, player_id, partner_id)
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
    query = select(labeled).where(matches_opponent)
    rows = await _history_page(session, query, labeled, before, limit)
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
        next_cursor=_next_cursor(games, len(rows) > limit),
    )


async def _history_page(session, query, games, before, limit):
    date_key = func.coalesce(games.c.session_date, "")
    if before is not None:
        query = query.where(
            tuple_(date_key, games.c.id) < tuple_(before.session_date or "", before.id)
        )
    return (
        await session.execute(query.order_by(date_key.desc(), games.c.id.desc()).limit(limit + 1))
    ).all()


def _next_cursor(games, has_more: bool) -> MyStatsMatchupCursor | None:
    if has_more:
        return MyStatsMatchupCursor(session_date=games[-1].session_date, id=games[-1].id)
    return None


async def get_shared_history(
    session: AsyncSession,
    player_id: int,
    peer_id: int,
    *,
    against: bool,
    league_id: int | None = None,
    days: int | None = None,
    before: MyStatsMatchupCursor | None = None,
    limit: int = 30,
    include_tournaments: bool = False,
) -> MyStatsSharedHistory | None:
    """Read the viewer's games with or against a player in the selected scope."""
    peer = await _active_peer(session, player_id, peer_id)
    if peer is None:
        return None

    # My Stats opponent records count tournament results. Partner history agrees
    # with the existing partner matchup drill-down's visible-game scope.
    games = _shared_games(
        player_id, peer_id, league_id, days, include_tournaments or against, against=against
    )
    hidden = (
        tournament_for_session(games.c.session_id).exists()
        if against and not include_tournaments
        else false()
    )
    counts = select(
        func.count().filter(games.c.result == "W").label("wins"),
        func.count().filter(games.c.result == "L").label("losses"),
        func.count().filter(games.c.result == "D").label("ties"),
        (func.count().filter(hidden) > 0).label("has_hidden_games"),
    ).select_from(games)
    record = (await session.execute(counts)).one()
    if not (record.wins or record.losses or record.ties):
        if before is not None:
            return None
        # My Stats already identifies opponents in viewer-scoped aggregates,
        # even when their underlying tournament games are restricted.
        known_opponent = against and await has_opponent_aggregate(
            session, player_id, peer_id, league_id
        )
        if not known_opponent and not await _has_visible_shared_game(
            session, player_id, peer_id, league_id, against, include_tournaments
        ):
            return None
        return MyStatsSharedHistory(
            player=peer,
            record=_Record().summary(),
            has_hidden_games=False,
            games=[],
            next_cursor=None,
        )

    teammate = aliased(Player)
    details = (
        _with_opponents(games)
        .add_columns(
            teammate.full_name.label("teammate_name"),
            teammate.deleted_at.label("teammate_deleted_at"),
        )
        .join(teammate, games.c.teammate_id == teammate.id)
    )
    details = details.where(~hidden)
    rows = await _history_page(session, details, games, before, limit)
    page = [
        MyStatsSharedGame(
            id=row.id,
            session_date=row.session_date,
            my_score=row.my_score,
            opponent_score=row.opponent_score,
            result=row.result,
            opponents=_opponent_pair(row),
            teammate=_player(row.teammate_id, row.teammate_name, row.teammate_deleted_at),
        )
        for row in rows[:limit]
    ]
    aggregate_precision = days is None
    if aggregate_precision and not against and not include_tournaments and league_id is None:
        # This is the one lifetime breakdown computed directly from raw games.
        aggregate_precision = not await has_ranked_tournament_games(session, player_id)
    return MyStatsSharedHistory(
        player=peer,
        record=_Record(record.wins, record.losses, record.ties).summary(
            aggregate_precision=aggregate_precision
        ),
        has_hidden_games=record.has_hidden_games,
        games=page,
        next_cursor=_next_cursor(page, len(rows) > limit),
    )
