import { useEffect, useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MyStatsRelationship } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { moderationQueries } from '@/features/moderation';
import { presentRelationship, socialQueries } from '@/features/social';
import { statsQueries, type MyStatsFilters } from '@/features/stats';
import { mergeMatchupGames } from '@/features/stats/matchupGames';
import { isAccessRevokedError } from '@/lib/apiError';
import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import { sameSharedHistoryRecord } from '@/features/stats/queries';

export function useSharedStatsScreen(
  relationship: MyStatsRelationship | null, playerId: number, filters: MyStatsFilters,
) {
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id ?? 0;
  const queryClient = useQueryClient();
  const options = statsQueries.sharedHistory(userId, relationship, playerId, filters);
  const query = useInfiniteQuery(options);
  const pages = query.data?.pages;
  const firstPage = pages?.[0];
  const inconsistentPages = firstPage != null && pages?.slice(1).some((page) => (
    page == null || !sameSharedHistoryRecord(firstPage, page)
  )) === true;
  const { isError, isFetching } = query;
  const { queryKey } = options;
  useEffect(() => {
    // A later page can reflect changed access or deleted games. Discard the
    // cached history and restart from a current first page.
    if (inconsistentPages && !isError && !isFetching) void queryClient.resetQueries({ queryKey, exact: true });
  }, [inconsistentPages, isError, isFetching, queryClient, queryKey]);

  const accessRevoked = isAccessRevokedError(query.error);
  const history = accessRevoked ? null
    : inconsistentPages || shouldShowQueryError(query) ? undefined : firstPage;
  const games = useMemo(() => mergeMatchupGames(pages), [pages]);

  const profileOptions = socialQueries.profile(userId, playerId, isAuthenticated && !accessRevoked
    && firstPage != null);
  const profile = useQuery(profileOptions);
  const profilePlayer = history == null || isAccessRevokedError(profile.error) ? null : profile.data?.player;
  const canCheckFriendship = profilePlayer != null && profilePlayer.is_placeholder !== true;
  const friendOptions = socialQueries.relationship(userId, playerId, canCheckFriendship);
  const friend = useQuery(friendOptions);
  const safetyOptions = moderationQueries.capabilities(userId, canCheckFriendship ? [playerId] : []);
  const safety = useQuery(safetyOptions);
  const capability = safety.data?.[String(playerId)];
  const status = friend.data?.status;
  const relationshipPresentation = canCheckFriendship && !friend.isError && !safety.isError
    && status != null && status !== 'none'
    && capability?.actions.friend_request && capability.actions.direct_message
    ? presentRelationship(status) : null;

  const onRefresh = () => Promise.all([
    // Cancel an in-flight next page and restart using fresh server cursors.
    query.refetch({ cancelRefetch: true, throwOnError: true }),
    profileOptions.enabled && profile.refetch({ cancelRefetch: false }),
    friendOptions.enabled && friend.refetch({ cancelRefetch: false }),
    safetyOptions.enabled && safety.refetch({ cancelRefetch: false }),
  ]);

  return {
    query,
    history,
    games,
    profilePlayer,
    friendStatusLabel: relationshipPresentation?.canRespond
      ? 'Request received' : relationshipPresentation?.profileLabel,
    onRefresh,
  };
}
