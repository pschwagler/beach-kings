import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MyStatsRelationship } from '@beach-kings/shared';
import SectionError from '@/components/home/SectionError';
import RefreshFlatList from '@/components/refresh/RefreshFlatList';
import AppText from '@/components/ui/AppText';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import LoadingSkeleton from '@/components/ui/LoadingSkeleton';
import TopNav from '@/components/ui/TopNav';
import { pluralize } from '@/lib/formatters';
import { routes } from '@/lib/navigation';
import MatchupGameCard from './MatchupGameCard';
import { matchupPeriodLabel } from './partnerMatchupParams';
import { useSharedStatsScreen } from './useSharedStatsScreen';

export default function SharedStatsScreen({ relationship, playerId, days, leagueId }: {
  readonly relationship: MyStatsRelationship | null;
  readonly playerId: number;
  readonly days: number | null;
  readonly leagueId: number | null;
}): React.ReactNode {
  const router = useRouter();
  const filters = { days, league_id: leagueId };
  const {
    query, history, games, canViewProfile, friendAction, onRefresh, sendFriendRequest, isSending, sendFailed,
  } = useSharedStatsScreen(relationship, playerId, filters);
  const isPartner = relationship === 'partner';

  let content: React.ReactNode;
  if (relationship == null || playerId === 0 || history === null) {
    content = <EmptyState title="No shared games" description="There are no shared games available in this period." />;
  } else if (history === undefined && query.isError) {
    content = <EmptyState title="Could not load shared stats" primaryAction={{ label: 'Try again', onPress: onRefresh }} />;
  } else if (history === undefined) {
    content = (
      <View className="gap-3 px-4 py-5">
        <LoadingSkeleton width="70%" height={26} borderRadius={6} />
        <LoadingSkeleton width="100%" height={100} borderRadius={10} />
      </View>
    );
  } else {
    const { record } = history;
    const statusLabel = friendAction?.canRespond ? 'Request received' : friendAction?.profileLabel;
    content = (
      <RefreshFlatList
        data={games}
        keyExtractor={(game) => String(game.id)}
        renderItem={({ item }) => <MatchupGameCard game={item} teammate={isPartner ? undefined : item.teammate.name} />}
        ItemSeparatorComponent={() => <View className="h-2" />}
        contentContainerClassName="px-4 pb-8 pt-5"
        onRefresh={onRefresh}
        refreshLabel="shared stats and games"
        refreshScope={JSON.stringify([relationship, playerId, days, leagueId])}
        ListHeaderComponent={(
          <View className="gap-4 pb-3">
            {query.isRefetchError && <SectionError message="Your shared stats may be out of date." onRetry={onRefresh} />}
            <View className="gap-1">
              <AppText className="text-[13px] font-semibold text-muted">{matchupPeriodLabel(days)}</AppText>
              <AppText accessibilityRole="header" className="text-2xl font-bold text-default">
                {isPartner ? 'You & ' : 'You vs '}{history.player.name}
              </AppText>
              <View className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1">
                <AppText className="font-bold text-default">
                  {record.wins}W · {record.losses}L{record.ties > 0 ? ` · ${record.ties}T` : ''}
                </AppText>
                <AppText className="text-[13px] text-muted">
                  {pluralize(record.games_played, 'game')} · {record.win_rate}% win rate
                </AppText>
              </View>
            </View>
            {(canViewProfile || isPartner) && (
              <View className="flex-row flex-wrap items-center gap-2">
                {friendAction?.canAdd || isSending ? (
                  <Button title="Add Friend" onPress={sendFriendRequest} loading={isSending} />
                ) : statusLabel != null ? <Badge label={statusLabel} variant="info" /> : null}
                {canViewProfile && (
                  <Button title="View Profile" variant="outline" onPress={() => router.push(routes.player(playerId))} />
                )}
                {isPartner && (
                  <Button
                    title="Explore Matchups"
                    variant="outline"
                    onPress={() => router.push(routes.myStatsPartner(playerId, filters))}
                  />
                )}
              </View>
            )}
            {sendFailed && friendAction?.canAdd && (
              <AppText accessibilityRole="alert" className="text-sm text-danger">Could not send the friend request. Try again.</AppText>
            )}
            <View className="gap-1">
              <AppText accessibilityRole="header" className="text-[15px] font-bold text-default">Game History</AppText>
              {games.length > 0 && <AppText className="text-[13px] text-muted">Your score first</AppText>}
              {history.has_hidden_games && (
                <AppText className="text-[13px] text-muted">Some games are included in the record but their details are unavailable.</AppText>
              )}
            </View>
          </View>
        )}
        ListEmptyComponent={<EmptyState title="No game details available" />}
        ListFooterComponent={query.hasNextPage ? (
          <View className="pt-3">
            <Button
              title={query.isFetchNextPageError ? 'Retry loading more games' : 'Load more games'}
              variant="outline"
              loading={query.isFetchingNextPage}
              disabled={query.isFetching}
              onPress={() => { void query.fetchNextPage({ cancelRefetch: false }); }}
            />
          </View>
        ) : null}
      />
    );
  }

  const title = relationship == null ? 'Shared Stats' : isPartner ? 'Partner Stats' : 'Opponent Stats';
  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="shared-stats-screen">
      <TopNav title={title} showBack />
      {content}
    </SafeAreaView>
  );
}
