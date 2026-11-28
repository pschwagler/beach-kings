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
  myScope: (userId: number, period: 'lifetime' | 'windowed') => [...statsKeys.myRoot(userId), period] as const,
  partnersRoot: (userId: number) => [...statsKeys.root(userId), 'partner'] as const,
  my: (userId: number, filters: MyStatsFilters = {}) => [
    ...statsKeys.myScope(userId, filters.days == null ? 'lifetime' : 'windowed'),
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
} as const;
