import { hasUsableQueryData } from '@/infrastructure/query/retryPolicy';
import { useCallback, useMemo } from 'react';
import { onlineManager, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type {
  Player,
  League,
  Session,
  Court,
  FriendRequest,
  MatchRecord,
  MyStatsPayload,
} from '@beach-kings/shared';
import { api } from '@/lib/api';
import { useCurrentPlayer, currentPlayerKeys } from '@/hooks/useCurrentPlayer';
import { useResolvedUserLocation } from '@/hooks/useResolvedUserLocation';
import { useAuth } from '@/contexts/AuthContext';
import { socialKeys } from '@/features/social/keys';
import { socialQueries } from '@/features/social/queries';
import { privateKeys } from '@/infrastructure/query/keys';
import { leagueKeys } from '@/components/screens/Leagues/leagueKeys';
import { sessionKeys, sessionQueries } from '@/features/sessions';
import { matchKeys } from '@/features/matches';
import { courtKeys, courtQueries, type CourtQueryCoords } from '@/features/courts';
import { statsKeys, statsQueries } from '@/features/stats';

export const dashboardKeys = {
  root: (userId: number) =>
    [...privateKeys.user(userId), 'dashboard'] as const,
  /** The current player is centralized in {@link useCurrentPlayer}. */
  player: (userId: number) => currentPlayerKeys.me(userId),
  leagues: (userId: number) => leagueKeys.userLeagues(userId),
  activeSession: (userId: number) => sessionKeys.open(userId),
  friendRequests: (userId: number) => socialKeys.requests(userId, 'incoming'),
  courts: (
    userId: number,
    coords: CourtQueryCoords | null,
    locationId: string | null,
  ) => courtKeys.nearby(
    userId,
    coords?.latitude ?? null,
    coords?.longitude ?? null,
    coords == null ? locationId : null,
  ),
  matches: (userId: number, playerId: number | null | undefined) =>
    matchKeys.history(userId, playerId),
  stats: (userId: number) => statsKeys.my(userId),
};

export interface DashboardSections {
  readonly player: UseQueryResult<Player | null, Error>;
  readonly leagues: UseQueryResult<readonly League[], Error>;
  readonly activeSession: UseQueryResult<Session | null, Error>;
  readonly friendRequests: UseQueryResult<readonly FriendRequest[], Error>;
  readonly courts: UseQueryResult<readonly Court[], Error>;
  readonly matches: UseQueryResult<readonly MatchRecord[], Error>;
  readonly stats: UseQueryResult<MyStatsPayload, Error>;
}

export interface UseDashboardResult extends DashboardSections {
  readonly isInitialLoading: boolean;
  readonly isRefreshing: boolean;
  readonly refetchAll: () => Promise<void>;
  readonly cancelRefresh: () => Promise<void>;
}

export function useDashboard(): UseDashboardResult {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id ?? 0;

  const player = useCurrentPlayer();

  const playerId = player.data?.id ?? null;
  const locationId = player.data?.location_id ?? null;

  // Resolve the user's location without prompting for GPS on the home screen.
  // Use precise coordinates (device/city/home court) for distance-sorted
  // courts; fall back to the location_id filter for the hub-only case.
  const { coords, source } = useResolvedUserLocation({ skipDevice: true });
  const usePreciseCoords = coords != null && source !== 'hub';
  const nearbyCoords = usePreciseCoords ? coords : null;

  const leagues = useQuery({
    queryKey: dashboardKeys.leagues(userId),
    queryFn: async ({ signal }): Promise<readonly League[]> => {
      const result = await api.getUserLeagues({ signal });
      return result ?? [];
    },
    enabled: userId > 0,
  });

  const activeSession = useQuery({
    ...sessionQueries.open(userId),
    select: (sessions): Session | null => sessions[0] ?? null,
  });

  const friendRequests = useQuery(socialQueries.requests(userId, 'incoming'));

  const courts = useQuery(
    courtQueries.nearby(userId, nearbyCoords, locationId, hasUsableQueryData(player)),
  );

  const matches = useQuery({
    queryKey: dashboardKeys.matches(userId, playerId),
    queryFn: async ({ signal }): Promise<readonly MatchRecord[]> => {
      if (playerId == null) return [];
      const result = await api.getPlayerMatchHistory(playerId, { signal });
      return result ?? [];
    },
    enabled: hasUsableQueryData(player) && playerId != null,
  });

  const stats = useQuery(statsQueries.my(userId));

  const refreshPlayer = player.refetch;
  const refreshLeagues = leagues.refetch;
  const refreshActiveSession = activeSession.refetch;
  const refreshFriendRequests = friendRequests.refetch;
  const refreshCourts = courts.refetch;
  const refreshMatches = matches.refetch;
  const refreshStats = stats.refetch;

  const refetchAll = useCallback(async () => {
    if (!onlineManager.isOnline()) throw new Error('You are offline. Reconnect and try again.');
    const results = await Promise.allSettled([
      refreshPlayer({ cancelRefetch: false }),
      refreshLeagues({ cancelRefetch: false }),
      refreshActiveSession({ cancelRefetch: false }),
      refreshFriendRequests({ cancelRefetch: false }),
      refreshCourts({ cancelRefetch: false }),
      refreshMatches({ cancelRefetch: false }),
      refreshStats({ cancelRefetch: false }),
    ]);
    if (results.some(result => result.status === 'rejected'
      || result.value.isError || result.value.fetchStatus === 'paused')) {
      throw new Error('Some sections could not refresh. Please try again.');
    }
  }, [
    refreshActiveSession,
    refreshCourts,
    refreshFriendRequests,
    refreshLeagues,
    refreshMatches,
    refreshPlayer,
    refreshStats,
  ]);

  const cancelRefresh = useCallback(async () => {
    const keys = [
      dashboardKeys.player(userId), dashboardKeys.leagues(userId),
      dashboardKeys.activeSession(userId), dashboardKeys.friendRequests(userId),
      dashboardKeys.courts(userId, nearbyCoords, locationId),
      dashboardKeys.matches(userId, playerId), dashboardKeys.stats(userId),
    ];
    await Promise.all(keys.map(queryKey => queryClient.cancelQueries({ queryKey, exact: true })));
  }, [queryClient, userId, nearbyCoords, locationId, playerId]);

  // Only an uncached player fetch is identity-critical. Independent Home
  // sections own their pending/error UI, and disabled dependent queries remain
  // `pending` + `idle` in TanStack Query, so they must never gate the screen.
  const isInitialLoading =
    player.data === undefined && player.isPending && player.isFetching;

  const isRefreshing =
    player.isFetching ||
    leagues.isFetching ||
    activeSession.isFetching ||
    friendRequests.isFetching ||
    courts.isFetching ||
    matches.isFetching ||
    stats.isFetching;

  return useMemo<UseDashboardResult>(
    () => ({
      player,
      leagues,
      activeSession,
      friendRequests,
      courts,
      matches,
      stats,
      isInitialLoading,
      isRefreshing,
      refetchAll,
      cancelRefresh,
    }),
    [
      player,
      leagues,
      activeSession,
      friendRequests,
      courts,
      matches,
      stats,
      isInitialLoading,
      isRefreshing,
      refetchAll,
      cancelRefresh,
    ],
  );
}
