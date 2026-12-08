import type { LeagueStanding } from '@beach-kings/shared';
import { layoutStandingsImage, StandingsImageTooLarge } from '@/components/screens/Leagues/standingsImageLayout';

function standing(rank: number, name = `Demo Player ${rank}`): LeagueStanding {
  return {
    rank, player_id: rank, display_name: name, initials: 'DP', wins: 8, losses: 2,
    win_rate: 80, rating: 1550, global_rating: rank === 1 ? 1611.7 : null,
    rating_delta: -7, games_played: 10,
  };
}

const base = { leagueName: 'Demo Beach League', seasonName: 'Demo Season', isSeasonView: true };

it('exports every season row in input order with PTS first and Global rating last', () => {
  const standings = Array.from({ length: 40 }, (_, index) => standing(40 - index));
  const image = layoutStandingsImage({ ...base, standings });

  expect(image.headers).toEqual(['#', 'Player', 'PTS', 'W-L', 'Win%', 'Games', 'Global rating']);
  expect(image.rows).toHaveLength(40);
  expect(image.rows[0]?.metrics).toEqual(['40', '1550', '8-2', '80%', '10', '—']);
  expect(image.rows.at(-1)?.metrics).toEqual(['1', '1550', '8-2', '80%', '10', '1612']);
  expect(image.title).toEqual(['Demo Beach League']);
  expect(image.context).toEqual(['Demo Season · League standings']);
  expect(image.width).toBeGreaterThan(390);
  expect(image.height).toBeGreaterThan(844);
});

it('uses the all-time columns and preserves all text in a wrapped name', () => {
  const name = 'Demo UnbrokenSyntheticNameWithManyCharacters';
  const image = layoutStandingsImage({
    ...base, seasonName: 'All time', isSeasonView: false, standings: [standing(1, name)],
  });

  expect(image.headers).toEqual(['#', 'Player', 'W-L', 'Win%', 'Rating', 'Games', 'Change']);
  expect(image.rows[0]?.metrics).toEqual(['1', '8-2', '80%', '1550', '10', '-7']);
  expect(image.rows[0]?.name.length).toBeGreaterThan(1);
  expect(image.rows[0]?.name.join('').replaceAll(' ', '')).toBe(name.replaceAll(' ', ''));
  expect(image.rows[0]?.height).toBeGreaterThan(30);
});

it('keeps long exports within both native pixel limits and rejects a table that cannot fit', () => {
  const standings = Array.from({ length: 450 }, (_, index) => standing(index + 1));
  const image = layoutStandingsImage({ ...base, standings });
  expect(image.rows).toHaveLength(450);
  expect(image.width * image.height * image.scale ** 2).toBeLessThanOrEqual(12_000_001);
  expect(image.height * image.scale).toBeLessThanOrEqual(16000);
  expect(image.scale).toBeGreaterThanOrEqual(1);
  expect(() => layoutStandingsImage({ ...base, standings: [...standings, ...standings] }))
    .toThrow(StandingsImageTooLarge);
});
