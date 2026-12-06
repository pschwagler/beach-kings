import { useMemo } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { MyStatsRelationship } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { moderationQueries } from '@/features/moderation';
import { presentRelationship, socialQueries, useFriendshipMutations } from '@/features/social';
import { statsQueries, type MyStatsFilters } from '@/features/stats';
import { mergeMatchupGames } from '@/features/stats/matchupGames';
import { isAccessRevokedError } from '@/lib/apiError';

export function useSharedStatsScreen(
  relationship: MyStatsRelationship | null, playerId: number, filters: MyStatsFilters,
) {
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id ?? 0;
  const query = useInfiniteQuery(statsQueries.sharedHistory(userId, relationship, playerId, filters));
  const history = isAccessRevokedError(query.error) ? null : query.data?.pages[0];
  const games = useMemo(() => mergeMatchupGames(query.data?.pages), [query.data]);

  const profileOptions = socialQueries.profile(userId, playerId, isAuthenticated && history != null);
  const profile = useQuery(profileOptions);
  const player = isAccessRevokedError(profile.error) ? null : profile.data?.player;
  const canViewProfile = history != null && player != null;
  const canCheckFriendship = canViewProfile && player.is_placeholder !== true;
  const friendOptions = socialQueries.relationship(userId, playerId, canCheckFriendship);
  const friend = useQuery(friendOptions);
  const safetyOptions = moderationQueries.capabilities(userId, canCheckFriendship ? [playerId] : []);
  const safety = useQuery(safetyOptions);
  const { send } = useFriendshipMutations();

  const capability = safety.data?.[String(playerId)];
  const status = friend.data?.status;
  const friendAction = canCheckFriendship && !friend.isError && !safety.isError && status != null
    && capability?.actions.friend_request && capability.actions.direct_message
    ? presentRelationship(status) : null;

  const onRefresh = () => Promise.all([
    query.refetch({ cancelRefetch: false }),
    profileOptions.enabled && profile.refetch({ cancelRefetch: false }),
    friendOptions.enabled && friend.refetch({ cancelRefetch: false }),
    safetyOptions.enabled && safety.refetch({ cancelRefetch: false }),
  ]);

  return {
    query,
    history,
    games,
    canViewProfile,
    friendAction,
    onRefresh,
    sendFriendRequest: () => { if (friendAction?.canAdd && !send.isPending) send.mutate(playerId); },
    isSending: send.isPending,
    sendFailed: send.isError,
  };
}
