import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { MyStatsMatchupGame } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { statsQueries, type MatchupOpponentFilter, type MyStatsFilters } from '@/features/stats';

export function usePartnerMatchupGamesScreen(
  partnerId: number,
  opponent: MatchupOpponentFilter | null,
  filters: MyStatsFilters,
) {
  const { user } = useAuth();
  const query = useInfiniteQuery(statsQueries.partnerGames(user?.id ?? 0, partnerId, opponent, filters));
  const history = query.data?.pages[0];
  const games = useMemo(() => {
    const byId = new Map<number, MyStatsMatchupGame>();
    for (const page of query.data?.pages ?? []) {
      for (const game of page?.games ?? []) {
        if (!byId.has(game.id)) byId.set(game.id, game);
      }
    }
    return [...byId.values()];
  }, [query.data]);
  return { query, history, games };
}
