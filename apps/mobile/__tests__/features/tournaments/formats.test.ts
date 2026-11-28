import { poolScoringLabel } from '@/features/tournaments/formats';

it.each([
  [5, 5, 'Pool A · 5 teams'],
  [7, 3, 'Pool A · 3 teams'],
  [7, 4, 'Pool B · 4 teams'],
  [9, 5, 'Pool A · 5 teams'],
  [9, 4, 'Pool B · 4 teams'],
  [10, 5, 'Pools A & B · 5 teams each'],
])('names the pools affected by scoring for %i teams and size %i', (teams, size, label) => {
  expect(poolScoringLabel(teams, size)).toBe(label);
});
