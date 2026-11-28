import {
  playoffTies, poolRankLabel, poolsWithPlayoffTies, showAdvancementCutoff, tieStakes, tournamentFaq,
} from '@beach-kings/shared';
import { organizerProgress } from '@/features/tournaments/organizer';
import { tournamentFixture } from '../../../test-support/tournamentFixture';

const event = tournamentFixture({ state: 'POOL_REVIEW', pool_complete: { '1': true } });

it('keeps equal ranks across a contested cutoff in a legacy snapshot', () => {
  const tied = { ...event, unresolved_pool_ties: { '1': [[2, 3, 4]] } };
  expect(playoffTies(tied, 1)).toEqual([{ team_ids: [2, 3, 4], first_place: 2, spots: 1 }]);
  expect(poolRankLabel(tied, 1, 4)).toBe('T2');
  expect(showAdvancementCutoff(tied, 1)).toBe(false);
  expect(tieStakes(playoffTies(tied, 1)[0])).toBe('1 playoff spot for 3 teams');
});

it('distinguishes a seed decision from a qualification decision', () => {
  const tied = { ...event, unresolved_pool_ties: { '1': [[1, 2]] } };
  expect(tieStakes(playoffTies(tied, 1)[0])).toBe('Both teams advance · playoff order pending');
  expect(showAdvancementCutoff(tied, 1)).toBe(true);
  expect(showAdvancementCutoff({ ...tied, pool_complete: { '1': false } }, 1)).toBe(false);
});

it('starts playoffs even when lower finishers share a place', () => {
  const tied = { ...event, unresolved_pool_ties: { '1': [[3, 4]] }, playoff_ties: {} };
  expect(poolsWithPlayoffTies(tied)).toEqual([]);
  expect(poolRankLabel(tied, 1, 4)).toBe('T3');
  expect(showAdvancementCutoff(tied, 1)).toBe(true);
  expect(organizerProgress(tied).action).toBe('playoffs');
});

it('explains the scoring format for the actual pool sizes', () => {
  expect(tournamentFaq(event)[0].answer).toContain('one win or loss');
  const single = { kind: 'single_set' as const, targets: [28], win_by: 2 as const, cap: null };
  const two = { ...single, kind: 'two_sets' as const, targets: [21, 21] };
  expect(tournamentFaq({ ...event, stage_formats: { pool: single, playoff: single, pool_by_size: { '4': two } } })[0].answer).toContain('split a two-game matchup');
});

it('shows live tied ranks without opening an organizer decision', () => {
  const live = { ...event, state: 'POOL_PLAY' as const, pool_complete: { '1': false }, standing_ties: { '1': [[2, 3]] } };
  expect(poolRankLabel(live, 1, 3)).toBe('T2');
  expect(playoffTies(live, 1)).toEqual([]);
  expect(showAdvancementCutoff(live, 1)).toBe(false);
});
