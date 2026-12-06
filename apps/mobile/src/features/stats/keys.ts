import type { QueryFilters } from '@tanstack/react-query';
import type { MyStatsRelationship } from '@beach-kings/shared';
import { privateKeys } from '@/infrastructure/query/keys';

export interface MyStatsFilters {
  readonly league_id?: number | null;
  readonly days?: number | null;
}

export interface MatchupOpponentFilter {
  readonly opponent_id: number;
  readonly second_opponent_id: number | null;
}

function filterKey(filters: MyStatsFilters) {
  return {
    league_id: filters.league_id ?? 'all',
    days: filters.days ?? 'all',
  } as const;
}

export const statsKeys = {
  root: (userId: number) => [...privateKeys.user(userId), 'stats'] as const,
  myRoot: (userId: number) => [...statsKeys.root(userId), 'me'] as const,
  partnersRoot: (userId: number) => [...statsKeys.root(userId), 'partner'] as const,
  sharedHistoryRoot: (userId: number) => [...statsKeys.root(userId), 'shared-history'] as const,
  my: (userId: number, filters: MyStatsFilters = {}) => [
    ...statsKeys.myRoot(userId),
    filterKey(filters),
  ] as const,
  partner: (userId: number, partnerId: number, filters: MyStatsFilters = {}) => [
    ...statsKeys.partnersRoot(userId),
    partnerId,
    filterKey(filters),
  ] as const,
  partnerGames: (
    userId: number, partnerId: number, opponent: MatchupOpponentFilter | null, filters: MyStatsFilters,
  ) => [
    ...statsKeys.partner(userId, partnerId, filters),
    'games',
    opponent,
  ] as const,
  sharedHistory: (userId: number, relationship: MyStatsRelationship | null, playerId: number, filters: MyStatsFilters) => [
    ...statsKeys.sharedHistoryRoot(userId),
    relationship,
    playerId,
    filterKey(filters),
  ] as const,
} as const;

/** Match raw date-window reads or pre-aggregated lifetime/league reads. */
export function myStatsPeriodFilter(userId: number, period: 'lifetime' | 'windowed'): QueryFilters {
  const queryKey = statsKeys.myRoot(userId);
  return {
    queryKey,
    predicate: (query) => {
      const filters = query.queryKey[queryKey.length];
      if (filters == null || typeof filters !== 'object' || !('days' in filters)) return false;
      return period === 'windowed' ? typeof filters.days === 'number' : filters.days === 'all';
    },
  };
}
