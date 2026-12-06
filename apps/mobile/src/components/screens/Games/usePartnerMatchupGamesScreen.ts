import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { statsQueries, type MatchupOpponentFilter, type MyStatsFilters } from '@/features/stats';
import { mergeMatchupGames } from '@/features/stats/matchupGames';

export function usePartnerMatchupGamesScreen(
  partnerId: number,
  opponent: MatchupOpponentFilter | null,
  filters: MyStatsFilters,
) {
  const { user } = useAuth();
  const query = useInfiniteQuery(statsQueries.partnerGames(user?.id ?? 0, partnerId, opponent, filters));
  const history = query.data?.pages[0];
  const games = useMemo(() => mergeMatchupGames(query.data?.pages), [query.data]);
  return { query, history, games };
}
