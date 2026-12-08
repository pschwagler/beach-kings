/**
 * Home dashboard — orchestrates the Phase 2 Home screen.
 * Mirrors `mobile-audit/wireframes/home.html` structure.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import type { FriendRequest, Player, Session } from '@beach-kings/shared';
import { normalizePlayerStats } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { useNotifications } from '@/features/notifications';
import { useDashboard } from '@/hooks/useDashboard';
import useRefreshOnFocus from '@/hooks/useRefreshOnFocus';
import HomeRefreshScrollView from '@/components/home/HomeRefreshScrollView';
import { useHomeRefresh } from '@/components/home/useHomeRefresh';
import { routes } from '@/lib/navigation';
import HomeHeader from '@/components/home/HomeHeader';
import QuickStatsRow from '@/components/home/QuickStatsRow';
import SectionHeader from '@/components/home/SectionHeader';
import SectionError from '@/components/home/SectionError';
import HomeLeadAction, { type HomeLeadState } from '@/components/home/HomeLeadAction';
import RecentGamesScroll from '@/components/home/RecentGamesScroll';
import LeaguesScroll from '@/components/home/LeaguesScroll';
import CourtsScroll from '@/components/home/CourtsScroll';
import DashboardSkeleton from '@/components/home/DashboardSkeleton';
import HomeSectionSkeleton from '@/components/home/HomeSectionSkeleton';
import MyStatsWidget from '@/components/home/MyStatsWidget';
import EarlyReleaseFeedback from '@/components/home/EarlyReleaseFeedback';
import TournamentsHomeSection from '@/components/home/TournamentsHomeSection';
import { tournamentQueries } from '@/features/tournaments/queries';
import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import { useFeatureFlag } from '@/features/feature-flags/queries';
import { registerRootTabScroll } from '@/lib/rootTabScroll';

function isActivelyPending(query: {
  readonly isPending: boolean;
  readonly isFetching: boolean;
}): boolean {
  return query.isPending && query.isFetching;
}

function computeProfilePercent(player: Player | null): number {
  if (!player) return 0;
  const fields = [
    player.gender,
    player.level,
    player.city,
    player.state,
    player.location_id,
    player.profile_picture_url,
    player.nickname,
  ];
  const completed = fields.filter((v) => v != null && v !== '').length;
  return Math.round((completed / fields.length) * 100);
}

export function resolveHomeLeadState({
  activeSession,
  activeSessionError,
  friendRequests,
  profileComplete,
  profilePercent,
}: {
  readonly activeSession: Session | null;
  readonly activeSessionError: boolean;
  readonly friendRequests: readonly FriendRequest[];
  readonly profileComplete: boolean;
  readonly profilePercent: number;
}): HomeLeadState {
  if (activeSession != null) {
    return {
      kind: 'active-session',
      session: activeSession,
      refreshFailed: activeSessionError,
    };
  }
  if (activeSessionError) return { kind: 'active-session-error' };
  if (friendRequests.length > 0) {
    return {
      kind: 'friend-request',
      count: friendRequests.length,
      senderName: friendRequests[0]?.sender_name ?? null,
    };
  }
  if (!profileComplete) return { kind: 'profile', percent: profilePercent };
  return { kind: 'record-game' };
}

export default function HomeScreen(): React.ReactNode {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const { profileComplete, user } = useAuth();
  const tournamentFlag = useFeatureFlag('tournaments');
  const tournaments = useQuery({ ...tournamentQueries.mine(user?.id ?? 0), enabled: Boolean(user) && tournamentFlag.enabled });
  const { unreadCount, dmUnreadCount } = useNotifications();

  const dashboard = useDashboard();
  const {
    player,
    leagues,
    activeSession,
    friendRequests,
    courts,
    matches,
    stats,
    isInitialLoading,
    refetchAll,
    cancelRefresh,
  } = dashboard;

  const refetchTournaments = tournaments.refetch;
  const canFetchTournaments = user != null && tournamentFlag.enabled;
  const refreshHome = useCallback(async () => {
    await Promise.all([
      refetchAll(),
      ...(canFetchTournaments ? [refetchTournaments({ cancelRefetch: false, throwOnError: true })] : []),
    ]);
  }, [refetchAll, canFetchTournaments, refetchTournaments]);
  const refresh = useHomeRefresh(refreshHome, cancelRefresh, user?.id);

  const refetchPlayer = player.refetch;
  const refetchActiveSession = activeSession.refetch;
  const refreshCriticalData = useCallback(async () => {
    await Promise.allSettled([
      refetchPlayer({ cancelRefetch: false }),
      refetchActiveSession({ cancelRefetch: false }),
      ...(canFetchTournaments ? [refetchTournaments({ cancelRefetch: false })] : []),
    ]);
  }, [refetchActiveSession, refetchPlayer, refetchTournaments, canFetchTournaments]);
  useRefreshOnFocus(refreshCriticalData, 0);

  useEffect(
    () => registerRootTabScroll('home', () => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }),
    [],
  );

  const playerData = player.data ?? null;
  const leaguesData = leagues.data ?? [];
  const matchesData = matches.data ?? [];
  const courtsData = courts.data ?? [];
  const statsData = stats.data;
  const friendRequestsData = friendRequests.data ?? [];
  const activeSessionData = activeSession.data ?? null;
  const playerDependencyError =
    shouldShowQueryError(player);
  const leadPending =
    isActivelyPending(activeSession) ||
    (activeSession.data !== undefined && !shouldShowQueryError(activeSession) &&
      activeSessionData == null &&
      isActivelyPending(friendRequests));
  const friendRequestError =
    activeSession.data !== undefined && !shouldShowQueryError(activeSession) &&
    activeSessionData == null &&
    shouldShowQueryError(friendRequests);

  const firstName =
    playerData?.first_name ?? playerData?.name?.split(' ')[0] ?? 'Player';
  // `/api/users/me/player` nests the aggregates under `stats` (current_rating,
  // total_games, total_wins) and exposes no `losses` field — derive it. Fall
  // back to any top-level fields for robustness against other player shapes.
  // See normalizePlayerStats for the shared nested-first, flat-fallback logic.
  // This is the caller's OWN player, so wins/losses are never privacy-hidden
  // (`normalizePlayerStats` can return null for a hidden public profile) — the
  // `?? 0` floors are type-satisfiers that never fire here.
  const { rating, wins: winsRaw, losses: lossesRaw } = normalizePlayerStats(playerData);
  const wins = winsRaw ?? 0;
  const losses = lossesRaw ?? 0;
  const openMyStats = () => router.push(routes.myStats());
  const profilePercent = computeProfilePercent(playerData);
  const leadState = resolveHomeLeadState({
    activeSession: activeSessionData,
    activeSessionError: activeSessionData != null ? activeSession.isError : shouldShowQueryError(activeSession),
    friendRequests: friendRequestsData,
    profileComplete,
    profilePercent,
  });

  return (
    <SafeAreaView
      className="flex-1 bg-page"
      edges={['top']}
    >
      <HomeHeader
        userName={playerData?.name ?? firstName}
        avatarUrl={playerData?.profile_picture_url ?? null}
        playerId={playerData?.id ?? null}
        dmUnreadCount={dmUnreadCount}
        notificationUnreadCount={unreadCount}
      />

      <QuickStatsRow
        firstName={firstName}
        rating={rating}
        wins={wins}
        losses={losses}
        onStatsPress={openMyStats}
      />

      <HomeRefreshScrollView
        ref={scrollRef}
        testID="home-scroll"
        className="flex-1"
        refreshing={refresh.refreshing}
        refreshScope={String(user?.id)}
        refreshError={refresh.error}
        onRefresh={refresh.onRefresh}
      >
        <EarlyReleaseFeedback />
        {isInitialLoading ? (
          <DashboardSkeleton />
        ) : (
          <View testID="home-sections" className="px-lg pt-md pb-xxxl">
            {leadPending ? (
              <HomeSectionSkeleton label="next action" wide />
            ) : friendRequestError ? (
              <View className="mb-lg">
                <SectionError
                  message="Could not load friend requests."
                  onRetry={() => void friendRequests.refetch()}
                />
              </View>
            ) : (
              <HomeLeadAction
                state={leadState}
                onRetryActiveSession={() => void activeSession.refetch()}
              />
            )}

            <View className="mb-lg">
              <SectionHeader
                title="Recent Games"
                linkLabel="View All"
                onLinkPress={() => router.push(routes.myGames())}
              />
              {playerDependencyError ? (
                <SectionError
                  message="Could not load recent games because your profile is unavailable."
                  onRetry={() => void player.refetch()}
                />
              ) : isActivelyPending(matches) ? (
                <HomeSectionSkeleton label="recent games" />
              ) : shouldShowQueryError(matches) ? (
                <SectionError
                  message="Could not load your recent games."
                  onRetry={() => void matches.refetch()}
                />
              ) : (
                <RecentGamesScroll matches={matchesData} maxItems={2} />
              )}
            </View>

            <View className="mb-lg">
              <SectionHeader
                title="My Leagues"
                linkLabel="View All"
                onLinkPress={() => router.push(routes.leagues())}
              />
              {isActivelyPending(leagues) ? (
                <HomeSectionSkeleton label="leagues" />
              ) : shouldShowQueryError(leagues) ? (
                <SectionError
                  message="Could not load your leagues."
                  onRetry={() => void leagues.refetch()}
                />
              ) : (
                <LeaguesScroll
                  leagues={leaguesData}
                  maxItems={2}
                />
              )}
            </View>

            {canFetchTournaments && <TournamentsHomeSection
              events={tournaments.data ?? []}
              isPending={tournaments.isPending}
              isError={shouldShowQueryError(tournaments)}
              onRetry={() => { void tournaments.refetch(); }}
              onViewAll={() => router.push(routes.tournaments())}
              onCreate={() => router.push(routes.createTournament())}
              onOpen={(id) => router.push(routes.tournament(id))}
            />}

            <View testID="home-my-stats-section" className="mb-lg">
              <SectionHeader
                title="My Stats"
                linkLabel="View All"
                onLinkPress={openMyStats}
              />
              {isActivelyPending(stats) ? (
                <HomeSectionSkeleton label="my stats" />
              ) : statsData === undefined && stats.isPending ? (
                <SectionError
                  message="Stats are unavailable while offline."
                  onRetry={() => void stats.refetch()}
                />
              ) : statsData === undefined && stats.isError ? (
                <SectionError
                  message="Could not load your stats."
                  onRetry={() => void stats.refetch()}
                />
              ) : statsData != null ? (
                <>
                  <MyStatsWidget
                    stats={statsData}
                    onPress={openMyStats}
                  />
                  {stats.isError ? (
                    <View className="mt-sm">
                      <SectionError
                        message="Your stats may be out of date."
                        onRetry={() => void stats.refetch()}
                      />
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>

            <View testID="home-courts-section" className="mb-lg">
              <SectionHeader
                title="Courts Near You"
                linkLabel="See Map"
                onLinkPress={() => router.push(routes.courts())}
              />
              {playerDependencyError ? (
                <SectionError
                  message="Could not load nearby courts because your profile is unavailable."
                  onRetry={() => void player.refetch()}
                />
              ) : isActivelyPending(courts) ? (
                <HomeSectionSkeleton label="nearby courts" />
              ) : shouldShowQueryError(courts) ? (
                <SectionError
                  message="Could not load nearby courts."
                  onRetry={() => void courts.refetch()}
                />
              ) : (
                <CourtsScroll courts={courtsData} maxItems={3} />
              )}
            </View>
          </View>
        )}
      </HomeRefreshScrollView>
    </SafeAreaView>
  );
}
