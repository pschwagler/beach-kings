"""Pure scheduling and standings rules for the first fixed-team tournament format.

The persisted event owns teams, matches and phase transitions. These helpers do
not mutate a tournament or advance it as a side effect of reading standings.
"""

from dataclasses import dataclass
from itertools import combinations, groupby
from typing import Iterable, Sequence

MIN_TEAMS = 4
MAX_TEAMS = 10


@dataclass(frozen=True)
class PoolMatch:
    pool: int
    round_number: int
    wave_number: int
    court_number: int
    team1_id: int
    team2_id: int


@dataclass(frozen=True)
class PoolResult:
    pool: int
    team1_id: int
    team2_id: int
    team1_score: int | None = None
    team2_score: int | None = None
    forfeit_winner_id: int | None = None
    game_number: int = 1
    target: int | None = None
    score_cap: int | None = None


@dataclass(frozen=True)
class Standing:
    team_id: int
    seed: int
    played: int
    wins: int
    losses: int
    points_for: int
    points_against: int

    @property
    def point_difference(self) -> int:
        return self.points_for - self.points_against


def assign_pools(team_ids: Sequence[int]) -> tuple[tuple[int, ...], ...]:
    """Snake seeds into one or two pools while keeping seeded order stable."""
    if not MIN_TEAMS <= len(team_ids) <= MAX_TEAMS:
        raise ValueError("A tournament needs 4 to 10 teams.")
    if len(set(team_ids)) != len(team_ids) or any(team_id <= 0 for team_id in team_ids):
        raise ValueError("Each team must have a distinct valid ID.")
    if len(team_ids) <= 5:
        return (tuple(team_ids),)
    pools: list[list[int]] = [[], []]
    for index, team_id in enumerate(team_ids):
        # 1/4/5/8 in A, 2/3/6/7 in B for an eight-team field.
        pool = index % 4 in (0, 3)
        pools[0 if pool else 1].append(team_id)
    return tuple(tuple(pool) for pool in pools)


def _round_robin(pool: Sequence[int]) -> list[list[tuple[int, int]]]:
    ring: list[int | None] = list(pool)
    if len(ring) % 2:
        ring.append(None)
    rounds: list[list[tuple[int, int]]] = []
    for _ in range(len(ring) - 1):
        current: list[tuple[int, int]] = []
        for left, right in zip(ring[: len(ring) // 2], reversed(ring[len(ring) // 2 :])):
            if left is not None and right is not None:
                current.append((left, right))
        rounds.append(current)
        ring = [ring[0], ring[-1], *ring[1:-1]]
    return rounds


def build_pool_schedule(team_ids: Sequence[int], court_count: int) -> list[PoolMatch]:
    """Generate conflict-free pool waves with 1–3 numbered play areas.

    Court numbers are local labels, not database Court IDs. Different pools may
    share a wave; no team or court appears twice within that wave.
    """
    if not 1 <= court_count <= 3:
        raise ValueError("Choose 1 to 3 play areas.")
    pools = assign_pools(team_ids)
    rounds = [_round_robin(pool) for pool in pools]
    matches: list[PoolMatch] = []
    wave_number = 0
    for round_index in range(max(map(len, rounds))):
        pending = [
            (pool_index + 1, team1, team2)
            for pool_index, pool_rounds in enumerate(rounds)
            if round_index < len(pool_rounds)
            for team1, team2 in pool_rounds[round_index]
        ]
        while pending:
            wave_number += 1
            for court_number, (pool, team1, team2) in enumerate(pending[:court_count], start=1):
                matches.append(
                    PoolMatch(
                        pool=pool,
                        round_number=round_index + 1,
                        wave_number=wave_number,
                        court_number=court_number,
                        team1_id=team1,
                        team2_id=team2,
                    )
                )
            pending = pending[court_count:]
    return matches


def validate_single_set(
    team1_score: int,
    team2_score: int,
    *,
    target: int = 21,
    win_by: int = 2,
    cap: int | None = None,
) -> int:
    """Return winning side (1 or 2) only for a completed volleyball set."""
    if target < 1 or win_by < 1 or (cap is not None and cap < target):
        raise ValueError("Invalid scoring rules.")
    if team1_score < 0 or team2_score < 0 or team1_score == team2_score:
        raise ValueError("Enter two non-negative scores with a winner.")
    winner = 1 if team1_score > team2_score else 2
    high, low = sorted((team1_score, team2_score), reverse=True)
    if cap is not None and high > cap:
        raise ValueError("A score cannot exceed the set cap.")
    if high < target or (high - low < win_by and high != cap):
        raise ValueError("The winning score must reach the target and win-by rule.")
    if high > target and high - low > win_by:
        raise ValueError("The set would have ended before that winning score.")
    return winner


def pool_standings(
    pool: int,
    seeded_team_ids: Sequence[int],
    results: Iterable[PoolResult],
    *,
    target: int = 21,
    win_by: int = 2,
    cap: int | None = None,
) -> list[Standing]:
    """Rank by record and volleyball tiebreaks; exact ties stay grouped.

    Input order is only a stable display order for unresolved ties. It must
    never decide playoff qualification.
    """
    results = list(results)
    if len(set(seeded_team_ids)) != len(seeded_team_ids):
        raise ValueError("Pool teams must be distinct.")
    records = {
        team_id: {"played": 0, "wins": 0, "losses": 0, "for": 0, "against": 0}
        for team_id in seeded_team_ids
    }
    seen: set[tuple[frozenset[int], int]] = set()
    for result in results:
        if result.pool != pool:
            continue
        if result.team1_id not in records or result.team2_id not in records:
            raise ValueError("A result contains a team outside this pool.")
        pair = frozenset((result.team1_id, result.team2_id))
        key = (pair, result.game_number)
        if len(pair) != 2 or key in seen:
            raise ValueError("Each pair may have only one pool result per game.")
        seen.add(key)
        if result.forfeit_winner_id is not None:
            if (
                result.forfeit_winner_id not in pair
                or result.team1_score is not None
                or result.team2_score is not None
            ):
                raise ValueError(
                    "A forfeit needs one of the two teams as winner and no invented score."
                )
            winner = 1 if result.forfeit_winner_id == result.team1_id else 2
        else:
            if result.team1_score is None or result.team2_score is None:
                raise ValueError("A played result needs both scores.")
            winner = validate_single_set(
                result.team1_score,
                result.team2_score,
                target=result.target if result.target is not None else target,
                win_by=win_by,
                cap=result.score_cap if result.target is not None else cap,
            )
        first = records[result.team1_id]
        second = records[result.team2_id]
        first["played"] += 1
        second["played"] += 1
        if result.forfeit_winner_id is None:
            first["for"] += result.team1_score
            first["against"] += result.team2_score
            second["for"] += result.team2_score
            second["against"] += result.team1_score
        records[result.team1_id if winner == 1 else result.team2_id]["wins"] += 1
        records[result.team2_id if winner == 1 else result.team1_id]["losses"] += 1
    standings = [
        Standing(
            team_id=team_id,
            seed=seed,
            played=records[team_id]["played"],
            wins=records[team_id]["wins"],
            losses=records[team_id]["losses"],
            points_for=records[team_id]["for"],
            points_against=records[team_id]["against"],
        )
        for seed, team_id in enumerate(seeded_team_ids, start=1)
    ]
    return [row for group in standing_groups(standings, results) for row in group]


def standing_groups(
    rows: Sequence[Standing], results: Sequence[PoolResult]
) -> list[list[Standing]]:
    """Return ordered groups, keeping teams tied when volleyball criteria are equal.

    Game differential uses played games among tied teams. Forfeits count
    toward the overall record and head-to-head wins without adding points.
    Reapply head-to-head whenever a criterion reduces a group to two teams.
    """

    def rank(group: list[Standing], criterion: int = 0) -> list[list[Standing]]:
        if len(group) <= 1:
            return [group]
        ids = {row.team_id for row in group}
        relevant = [
            result for result in results if result.team1_id in ids and result.team2_id in ids
        ]
        if len(group) == 2:
            head_wins = {row.team_id: 0 for row in group}
            for result in relevant:
                winner = result.forfeit_winner_id
                if (
                    winner is None
                    and result.team1_score is not None
                    and result.team2_score is not None
                ):
                    winner = (
                        result.team1_id
                        if result.team1_score > result.team2_score
                        else result.team2_id
                    )
                if winner is not None:
                    head_wins[winner] += 1
            if len(set(head_wins.values())) > 1:
                return [[row] for row in sorted(group, key=lambda row: -head_wins[row.team_id])]
        if criterion >= 3:
            return [group]
        values = {row.team_id: 0 for row in group}
        if criterion == 2:
            values = {row.team_id: row.point_difference for row in group}
        else:
            for result in relevant:
                if result.team1_score is None or result.team2_score is None:
                    continue
                difference = result.team1_score - result.team2_score
                amount = (1 if difference > 0 else -1) if criterion == 0 else difference
                values[result.team1_id] += amount
                values[result.team2_id] -= amount
        ordered = sorted(group, key=lambda row: -values[row.team_id])
        return [
            part
            for _, subgroup in groupby(ordered, key=lambda row: values[row.team_id])
            for part in rank(list(subgroup), criterion + 1)
        ]

    ordered = sorted(rows, key=lambda row: -(row.wins / row.played if row.played else 0))
    return [
        part
        for _, group in groupby(
            ordered, key=lambda row: row.wins / row.played if row.played else 0
        )
        for part in rank(list(group))
    ]


def pool_is_complete(team_ids: Sequence[int], results: Iterable[PoolResult], pool: int) -> bool:
    expected = {frozenset(pair) for pair in combinations(team_ids, 2)}
    recorded = {
        frozenset((result.team1_id, result.team2_id)) for result in results if result.pool == pool
    }
    return expected == recorded
