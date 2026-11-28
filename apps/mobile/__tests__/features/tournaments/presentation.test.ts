import { isFixtureOpen, playerWaitingState, poolMatchSummary, serializeTournamentStart, tournamentPhaseTimes, tournamentPlan } from '@/features/tournaments/presentation';
import { tournamentFixture } from '../../../test-support/tournamentFixture';

it.each([[4, '6 matches per pool'], [10, '10 matches per pool'], [9, '6–10 matches per pool']])(
  'summarizes matches per pool for %i teams', (teams, label) => {
    expect(poolMatchSummary(teams as number)).toBe(label);
  },
);

it('breaks the schedule into pool play and playoff time ranges', () => {
  const start = new Date(2026, 9, 25, 8, 0);
  const end = new Date(2026, 9, 25, 14, 0);
  expect(tournamentPhaseTimes(start, 270, end.toISOString())).toEqual({
    poolPlay: '8:00 AM–12:30 PM', playoffs: '12:30 PM–2:00 PM',
  });
});

it('retains the local event date across a UTC day boundary', () => {
  const value = new Date('2026-10-25T06:30:00Z');
  Object.assign(value, {
    getFullYear: () => 2026, getMonth: () => 9, getDate: () => 24,
    getHours: () => 23, getMinutes: () => 30, getSeconds: () => 0,
    getTimezoneOffset: () => 420,
  });
  expect(serializeTournamentStart(value)).toBe('2026-10-24T23:30:00-07:00');
  expect(Date.parse(serializeTournamentStart(value))).toBe(value.getTime());
});

it.each([
  [4, 2, 6, 3, 160], [5, 2, 10, 4, 240], [6, 2, 6, 2, 200],
  [7, 2, 9, 2, 320], [8, 3, 12, 3, 320], [8, 1, 12, 3, 600],
])('previews %i teams on %i areas without overstating minimum play', (teams, areas, games, minimum, duration) => {
  expect(tournamentPlan(teams, areas, 40)).toMatchObject({ poolMatches: games, minimumPoolMatches: minimum, durationMinutes: duration });
});

it('closes score entry when the fixture stage has advanced', () => {
  const event = tournamentFixture();
  const pool = event.fixtures[0];
  expect(isFixtureOpen(event, pool)).toBe(false);
  expect(isFixtureOpen({ ...event, state: 'POOL_PLAY' }, pool)).toBe(true);
  expect(isFixtureOpen({ ...event, state: 'PLAYOFFS' }, pool)).toBe(false);
  const semi = { ...pool, phase: 'SEMIFINAL' as const };
  const final = { ...pool, id: 99, phase: 'FINAL' as const };
  expect(isFixtureOpen({ ...event, state: 'PLAYOFFS', fixtures: [semi] }, semi)).toBe(true);
  expect(isFixtureOpen({ ...event, state: 'PLAYOFFS', fixtures: [semi, final] }, semi)).toBe(true);
  expect(isFixtureOpen({ ...event, state: 'PLAYOFFS', fixtures: [semi, { ...final, status: 'FORFEIT' }] }, semi)).toBe(false);
  expect(isFixtureOpen({ ...event, state: 'COMPLETE', fixtures: [final] }, final)).toBe(false);
});

it('distinguishes a finished pool, qualifier review, a finalist waiting and elimination', () => {
  const event = tournamentFixture({ state: 'POOL_PLAY' });
  expect(playerWaitingState(event, 1).title).toBe('Your pool matches are finished');
  expect(playerWaitingState({ ...event, state: 'POOL_REVIEW' }, 1).title).toBe('Waiting for playoff matchups');
  const semi = { ...event.fixtures[0], phase: 'SEMIFINAL' as const, status: 'PLAYED' as const, winner_team_id: 1 };
  const playoffs = { ...event, state: 'PLAYOFFS' as const, fixtures: [semi] };
  expect(playerWaitingState(playoffs, 1).title).toBe('You’re through to the final');
  expect(playerWaitingState(playoffs, 2).title).toBe('Your matches are finished');
  const final = { ...semi, id: 99, phase: 'FINAL' as const };
  expect(playerWaitingState({ ...playoffs, fixtures: [semi, final] }, 1).title).toBe('Waiting for final results');
});
