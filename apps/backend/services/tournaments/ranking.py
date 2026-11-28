"""Pool standings and organizer decisions for tied playoff spots."""

import secrets
from dataclasses import dataclass, field, replace

from sqlalchemy.ext.asyncio import AsyncSession

from backend.database.models import TeamTournament
from backend.models.schemas.team_tournaments import TournamentTieResolutionInput
from backend.services.tournaments import planning
from backend.services.tournaments.competition import (
    PoolResult,
    Standing,
    pool_standings,
    standing_groups,
)


def pool_results(event: TeamTournament, pool: int) -> list[PoolResult]:
    rules = planning.stage_rule(event, "POOL", pool)
    return [
        PoolResult(
            pool=pool,
            team1_id=fixture.team1_id,
            team2_id=fixture.team2_id,
            team1_score=game.team1_score,
            team2_score=game.team2_score,
            forfeit_winner_id=game.winner_team_id if game.status == "FORFEIT" else None,
            game_number=game.game_number,
            target=rules["targets"][game.game_number - 1],
            score_cap=rules["cap"],
        )
        for fixture in event.fixtures
        if fixture.phase == "POOL" and fixture.pool_number == pool
        for game in fixture.games
        if game.status != "SCHEDULED"
    ]


def pool_groups(event: TeamTournament, pool: int, results: list[PoolResult] | None = None):
    if results is None:
        results = pool_results(event, pool)
    rows = pool_standings(
        pool,
        [
            team.id
            for team in sorted(event.teams, key=lambda row: row.seed)
            if team.pool_number == pool
        ],
        results,
        target=event.pool_score_target,
        cap=event.pool_score_cap,
    )
    return standing_groups(rows, results)


def tie_positions(groups: list[list[Standing]]) -> set[tuple[int, tuple[int, ...]]]:
    """A decision is valid only for the same candidates occupying the same places."""
    positions = set()
    place = 1
    for group in groups:
        if len(group) > 1:
            positions.add((place, tuple(row.team_id for row in group)))
        place += len(group)
    return positions


def reconcile_score_correction(
    event, fixture, game_number: int, team1_score: int, team2_score: int
) -> None:
    """Check the proposed standings before writing any part of the corrected result."""
    from backend.services.tournaments.service import TournamentConflict

    pool = fixture.pool_number
    orders = event.pool_tiebreaks or {}
    if fixture.phase != "POOL" or not orders.get(str(pool)):
        return

    results = pool_results(event, pool)
    proposed = [
        replace(row, team1_score=team1_score, team2_score=team2_score)
        if (row.team1_id, row.team2_id, row.game_number)
        == (fixture.team1_id, fixture.team2_id, game_number)
        else row
        for row in results
    ]
    positions = tie_positions(pool_groups(event, pool, proposed))
    for decision in rankings_for_event(event)[pool].resolutions:
        candidates = decision["team_ids"]
        if (
            decision["method"] == "random"
            and len(candidates) == 2
            and (decision["first_place"], tuple(candidates)) not in positions
        ):
            raise TournamentConflict(
                "This correction would change a playoff place locked by a coin toss."
            )
    unchanged = positions & tie_positions(pool_groups(event, pool, results))
    eligible_ids = {team_id for _, group in unchanged for team_id in group}
    remaining = [team_id for team_id in orders[str(pool)] if team_id in eligible_ids]
    if remaining != orders[str(pool)]:
        updated = dict(orders)
        if remaining:
            updated[str(pool)] = remaining
        else:
            del updated[str(pool)]
        event.pool_tiebreaks = updated


@dataclass
class PoolRanking:
    complete: bool
    standings: list[Standing] = field(default_factory=list)
    standing_ties: list[list[int]] = field(default_factory=list)
    playoff_ties: list[dict] = field(default_factory=list)
    resolutions: list[dict] = field(default_factory=list)

    @property
    def unresolved(self) -> list[list[int]]:
        return self.standing_ties if self.complete else []


def rankings_for_event(event: TeamTournament) -> dict[int, PoolRanking]:
    # The event stores the active selections. Audit entries also keep superseded decisions.
    # Its audit entry supplies the decision method; pre-feature orders were random draws.
    methods = {
        (
            action.details["pool"],
            tuple(action.details["team_ids"]),
            tuple(action.details["selected_team_ids"]),
            action.details["first_place"],
        ): action.details["method"]
        for action in sorted(event.actions, key=lambda action: action.id)
        if action.action in ("POOL_TIE_RESOLVED", "POOL_TIE_DRAWN") and "method" in action.details
    }
    rankings = {}
    for pool in sorted({team.pool_number for team in event.teams}):
        fixtures = [
            row for row in event.fixtures if row.phase == "POOL" and row.pool_number == pool
        ]
        complete = bool(fixtures) and all(row.status != "SCHEDULED" for row in fixtures)
        result = PoolRanking(complete)
        rankings[pool] = result
        active_order = (event.pool_tiebreaks or {}).get(str(pool), [])
        groups = pool_groups(event, pool)
        started = any(row.played for group in groups for row in group)
        for group in groups:
            by_id = {row.team_id: row for row in group}
            team_ids = list(by_id)
            selected = [team_id for team_id in active_order if team_id in by_id]
            remaining = [team_id for team_id in team_ids if team_id not in selected]
            first_place = len(result.standings) + 1
            spots = min(len(group), max(0, 3 - first_place))
            result.standings.extend(by_id[team_id] for team_id in [*selected, *remaining])
            if started and len(remaining) > 1:
                result.standing_ties.append(remaining)
            if not complete or len(group) < 2:
                continue
            if spots and not selected:
                result.playoff_ties.append(
                    dict(team_ids=team_ids, first_place=first_place, spots=spots)
                )
            if selected and spots:
                chosen = selected[:spots]
                result.resolutions.append(
                    dict(
                        team_ids=team_ids,
                        selected_team_ids=chosen,
                        method=methods.get(
                            (pool, tuple(team_ids), tuple(chosen), first_place), "random"
                        ),
                        first_place=first_place,
                    )
                )
    return rankings


def standings_for_event(event: TeamTournament) -> dict[int, list]:
    return {pool: ranking.standings for pool, ranking in rankings_for_event(event).items()}


def unresolved_ties_for_event(event: TeamTournament) -> dict[str, list[list[int]]]:
    return {
        str(pool): ranking.unresolved
        for pool, ranking in rankings_for_event(event).items()
        if ranking.unresolved
    }


async def resolve_pool_tie(
    session: AsyncSession,
    tournament_id: int,
    pool: int,
    actor_player_id: int,
    payload: TournamentTieResolutionInput | None = None,
):
    from backend.services.tournaments.service import (
        TournamentConflict,
        _record,
        _require_director,
        load_tournament,
    )

    event = await load_tournament(session, tournament_id, lock=True)
    _require_director(event, actor_player_id)
    if event.state not in ("POOL_PLAY", "POOL_REVIEW"):
        raise TournamentConflict(
            "Playoff ties can be resolved after pool games and before playoffs."
        )
    ranking = rankings_for_event(event).get(pool)
    if ranking is None or not ranking.complete:
        raise TournamentConflict("Finish this pool before resolving a playoff tie.")
    if not ranking.playoff_ties:
        raise TournamentConflict("This pool has no unresolved playoff tie.")
    # /draw predates the group-specific endpoint. It resolves one required group.
    tie = (
        ranking.playoff_ties[0]
        if payload is None
        else next(
            (tie for tie in ranking.playoff_ties if tie["team_ids"] == payload.team_ids), None
        )
    )
    if tie is None or (
        payload
        and (
            (payload.first_place is not None and payload.first_place != tie["first_place"])
            or (payload.spots is not None and payload.spots != tie["spots"])
        )
    ):
        raise TournamentConflict(
            "The tied teams or playoff spots changed. Review the updated standings."
        )
    method = payload.method if payload else "random"
    if method == "manual":
        selected = payload.selected_team_ids
        if (
            selected is None
            or len(selected) != tie["spots"]
            or len(set(selected)) != len(selected)
            or not set(selected).issubset(tie["team_ids"])
        ):
            raise ValueError(
                "Choose one distinct tied team for each open playoff spot, in seed order."
            )
    else:
        if payload and payload.selected_team_ids is not None:
            raise ValueError("A random draw selects the teams on the server.")
        selected = secrets.SystemRandom().sample(tie["team_ids"], tie["spots"])
    orders = event.pool_tiebreaks or {}
    event.pool_tiebreaks = {**orders, str(pool): [*orders.get(str(pool), []), *selected]}
    _record(
        event,
        actor_player_id,
        "POOL_TIE_DRAWN" if method == "random" else "POOL_TIE_RESOLVED",
        pool=pool,
        **tie,
        method=method,
        selected_team_ids=selected,
        team_order=selected,
    )
    await session.commit()
    return await load_tournament(session, tournament_id)


async def draw_pool_tie(
    session: AsyncSession, tournament_id: int, pool: int, actor_player_id: int
):
    return await resolve_pool_tie(session, tournament_id, pool, actor_player_id)
