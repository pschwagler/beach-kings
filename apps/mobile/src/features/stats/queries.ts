import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { MyStatsMatchupCursor, MyStatsPayload, MyStatsRelationship } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { statsKeys, type MatchupOpponentFilter, type MyStatsFilters } from './keys';

const STATS_STALE_TIME_MS = 30_000;

export const statsQueries = {
  my: (userId: number, filters: MyStatsFilters = {}, enabled = true) =>
    queryOptions({
      queryKey: statsKeys.my(userId, filters),
      queryFn: ({ signal }): Promise<MyStatsPayload> => api.getMyStats({
        league_id: filters.league_id ?? null,
        days: filters.days ?? null,
      }, { signal }),
      enabled: enabled && userId > 0,
      staleTime: STATS_STALE_TIME_MS,
    }),
  partner: (userId: number, partnerId: number, filters: MyStatsFilters = {}) =>
    queryOptions({
      queryKey: statsKeys.partner(userId, partnerId, filters),
      queryFn: ({ signal }) => api.getMyStatsPartnerMatchups(partnerId, filters, { signal }),
      enabled: userId > 0 && Number.isSafeInteger(partnerId) && partnerId > 0,
      staleTime: STATS_STALE_TIME_MS,
    }),
  partnerGames: (
    userId: number, partnerId: number, opponent: MatchupOpponentFilter | null, filters: MyStatsFilters,
  ) =>
    infiniteQueryOptions({
      queryKey: statsKeys.partnerGames(userId, partnerId, opponent, filters),
      queryFn: ({ signal, pageParam }) => {
        if (opponent == null) throw new Error('Missing matchup opponent');
        return api.getMyStatsPartnerGames(partnerId, {
          ...filters,
          ...opponent,
          before_date: pageParam?.session_date,
          before_id: pageParam?.id,
        }, { signal });
      },
      initialPageParam: null as MyStatsMatchupCursor | null,
      getNextPageParam: (lastPage) => lastPage?.next_cursor ?? undefined,
      enabled: userId > 0 && partnerId > 0 && opponent != null,
      staleTime: STATS_STALE_TIME_MS,
    }),
  sharedHistory: (userId: number, relationship: MyStatsRelationship | null, playerId: number, filters: MyStatsFilters) =>
    infiniteQueryOptions({
      queryKey: statsKeys.sharedHistory(userId, relationship, playerId, filters),
      queryFn: ({ signal, pageParam }) => {
        if (relationship == null) throw new Error('Missing stats relationship');
        return api.getMyStatsSharedHistory(relationship, playerId, {
          ...filters,
          before_date: pageParam?.session_date,
          before_id: pageParam?.id,
        }, { signal });
      },
      initialPageParam: null as MyStatsMatchupCursor | null,
      getNextPageParam: (lastPage) => lastPage?.next_cursor ?? undefined,
      enabled: userId > 0 && relationship != null && Number.isSafeInteger(playerId) && playerId > 0,
      staleTime: STATS_STALE_TIME_MS,
    }),
} as const;
