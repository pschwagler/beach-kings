import type { MyStatsMatchupGame } from '@beach-kings/shared';

/** Keep the newest occurrence when a game reappears across history pages. */
export function mergeMatchupGames<Game extends MyStatsMatchupGame>(
  pages: readonly ({ readonly games: readonly Game[] } | null)[] = [],
): Game[] {
  const byId = new Map<number, Game>();
  for (const page of pages) {
    for (const game of page?.games ?? []) {
      if (!byId.has(game.id)) byId.set(game.id, game);
    }
  }
  return [...byId.values()];
}
