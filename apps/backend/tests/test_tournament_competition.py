"""The public competition shape must be deterministic before API integration."""

from itertools import combinations

import pytest

from backend.services.tournaments.competition import (
    PoolResult,
    assign_pools,
    build_pool_schedule,
    pool_is_complete,
    pool_standings,
    validate_single_set,
    standing_groups,
)


@pytest.mark.parametrize("field_size", range(4, 11))
@pytest.mark.parametrize("court_count", (1, 2, 3))
def test_pool_schedule_covers_every_pair_without_wave_conflicts(field_size, court_count):
    teams = list(range(1, field_size + 1))
    pools = assign_pools(teams)
    matches = build_pool_schedule(teams, court_count)
    expected = {
        (pool_number, frozenset(pair))
        for pool_number, pool_teams in enumerate(pools, start=1)
        for pair in combinations(pool_teams, 2)
    }
    assert {(m.pool, frozenset((m.team1_id, m.team2_id))) for m in matches} == expected
    assert len(matches) == len(expected)
    for wave in {match.wave_number for match in matches}:
        simultaneous = [match for match in matches if match.wave_number == wave]
        assert len(simultaneous) <= court_count
        assert len({match.court_number for match in simultaneous}) == len(simultaneous)
        participating = [
            team for match in simultaneous for team in (match.team1_id, match.team2_id)
        ]
        assert len(participating) == len(set(participating))


def test_eight_team_seed_distribution_and_match_count():
    assert assign_pools(list(range(1, 9))) == ((1, 4, 5, 8), (2, 3, 6, 7))
    assert len(build_pool_schedule(list(range(1, 9)), 3)) == 12


@pytest.mark.parametrize(
    ("score1", "score2", "valid"),
    (
        (21, 19, True),
        (22, 20, True),
        (23, 22, True),
        (21, 20, False),
        (20, 18, False),
        (24, 20, False),
        (22, 0, False),
        (23, 19, False),
        (0, 0, False),
    ),
)
def test_capped_set_rules(score1, score2, valid):
    if valid:
        assert validate_single_set(score1, score2, cap=23) == 1
    else:
        with pytest.raises(ValueError):
            validate_single_set(score1, score2, cap=23)


def test_standings_are_visible_but_never_implicitly_advance():
    teams = (1, 2, 3, 4)
    results = [
        PoolResult(1, 1, 2, 21, 16),
        PoolResult(1, 1, 3, 21, 15),
        PoolResult(1, 1, 4, 21, 18),
        PoolResult(1, 2, 3, 21, 19),
        PoolResult(1, 2, 4, 21, 17),
        PoolResult(1, 3, 4, 21, 19),
    ]
    assert not pool_is_complete(teams, results[:-1], 1)
    assert pool_is_complete(teams, results, 1)
    assert [row.team_id for row in pool_standings(1, teams, results)] == list(teams)
    assert [row.wins for row in pool_standings(1, teams, results)] == [3, 2, 1, 0]


def test_duplicate_results_and_unknown_teams_are_rejected():
    result = PoolResult(1, 1, 2, 21, 19)
    with pytest.raises(ValueError, match="one pool result"):
        pool_standings(1, (1, 2, 3, 4), (result, result))
    with pytest.raises(ValueError, match="outside this pool"):
        pool_standings(1, (1, 2, 3, 4), (PoolResult(1, 1, 5, 21, 19),))


def test_forfeit_advances_standings_without_fabricating_ranked_points():
    standings = pool_standings(
        1,
        (1, 2, 3, 4),
        (PoolResult(1, 1, 2, forfeit_winner_id=2),),
    )
    assert standings[0].team_id == 2
    assert standings[0].wins == 1
    assert standings[0].points_for == 0
    assert standings[0].points_against == 0
    with pytest.raises(ValueError, match="no invented score"):
        pool_standings(1, (1, 2, 3, 4), (PoolResult(1, 1, 2, 21, 0, 1),))


def test_two_way_tie_uses_head_to_head_before_overall_point_difference():
    results = [
        PoolResult(1, 1, 2, 19, 21),
        PoolResult(1, 1, 3, 21, 0),
        PoolResult(1, 1, 4, 21, 0),
        PoolResult(1, 2, 3, 19, 21),
        PoolResult(1, 2, 4, 21, 19),
        PoolResult(1, 3, 4, 19, 21),
    ]
    assert [row.team_id for row in pool_standings(1, (1, 2, 3, 4), results)] == [2, 1, 4, 3]
    assert [row.team_id for row in pool_standings(1, (4, 3, 2, 1), results)] == [2, 1, 4, 3]


def test_identical_three_way_cycle_remains_unresolved_without_seed_tiebreak():
    results = [
        PoolResult(1, 1, 2, 21, 19),
        PoolResult(1, 2, 3, 21, 19),
        PoolResult(1, 3, 1, 21, 19),
    ]
    rows = pool_standings(1, (1, 2, 3), results)
    assert len(standing_groups(rows, results)) == 1
    assert {row.team_id for row in standing_groups(rows, results)[0]} == {1, 2, 3}


def test_ten_team_pools_and_match_count():
    teams = list(range(1, 11))
    assert assign_pools(teams) == ((1, 4, 5, 8, 9), (2, 3, 6, 7, 10))
    assert len(build_pool_schedule(teams, 3)) == 20
    with pytest.raises(ValueError, match="4 to 10"):
        assign_pools(list(range(1, 12)))
