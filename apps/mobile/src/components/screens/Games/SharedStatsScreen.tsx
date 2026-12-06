import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MyStatsRelationship } from '@beach-kings/shared';
import RefreshFlatList from '@/components/refresh/RefreshFlatList';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import LoadingSkeleton from '@/components/ui/LoadingSkeleton';
import SegmentControl from '@/components/ui/SegmentControl';
import TopNav from '@/components/ui/TopNav';
import { routes } from '@/lib/navigation';
import MatchupGameCard from './MatchupGameCard';
import SharedStatsHeader from './SharedStatsHeader';
import { matchupPeriodLabel } from './partnerMatchupParams';
import { useSharedStatsScreen } from './useSharedStatsScreen';

const RANGES = [
  { value: 'all', label: 'All time', days: null },
  { value: '30d', label: '30D', accessibilityLabel: 'Past 30 days', days: 30 },
  { value: '90d', label: '90D', accessibilityLabel: 'Past 90 days', days: 90 },
  { value: '1y', label: '1Y', accessibilityLabel: 'Past year', days: 365 },
] as const;

export default function SharedStatsScreen({ relationship, playerId, days, leagueId, onDaysChange }: {
  readonly relationship: MyStatsRelationship | null;
  readonly playerId: number;
  readonly days: number | null;
  readonly leagueId: number | null;
  readonly onDaysChange: (days: number | null) => void;
}): React.ReactNode {
  const router = useRouter();
  const filters = { days, league_id: leagueId };
  const {
    query, history, games, profilePlayer, friendStatusLabel, onRefresh,
  } = useSharedStatsScreen(relationship, playerId, filters);
  const isPartner = relationship === 'partner';
  const range = RANGES.find((option) => option.days === days)?.value ?? 'custom';
  const scope = JSON.stringify([relationship, playerId, days, leagueId]);
  const validScope = relationship != null && playerId > 0;
  const hasGames = history != null && history.record.games_played > 0;
  const header = history == null ? null : (
    <SharedStatsHeader
      isPartner={isPartner}
      name={history.player.name}
      avatarUrl={profilePlayer?.profile_picture_url}
      record={hasGames ? history.record : undefined}
      friendStatusLabel={friendStatusLabel}
      onProfile={profilePlayer == null ? undefined : () => router.push(routes.player(playerId))}
      onExplore={isPartner && hasGames ? () => router.push(routes.myStatsPartner(playerId, filters)) : undefined}
    />
  );

  let emptyContent: React.ReactNode;
  if (!validScope || history === null || history?.record.games_played === 0) {
    emptyContent = (
      <EmptyState
        title="No shared games"
        description={days == null ? 'All time shows ranked games. Select a shorter range to check recent games.'
          : 'There are no shared games available in this period.'}
      />
    );
  } else if (history === undefined && (query.isError || query.isPaused)) {
    emptyContent = (
      <EmptyState
        title="Could not load shared stats"
        primaryAction={{ label: 'Try again', onPress: () => { void onRefresh().catch(() => undefined); } }}
      />
    );
  } else if (history === undefined) {
    emptyContent = (
      <View className="gap-3">
        <LoadingSkeleton width="70%" height={26} borderRadius={6} />
        <LoadingSkeleton width="100%" height={100} borderRadius={10} />
      </View>
    );
  } else {
    emptyContent = <EmptyState title="No game details available" />;
  }

  const title = relationship == null ? 'Shared Stats' : isPartner ? 'Partner Stats' : 'Opponent Stats';
  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="shared-stats-screen">
      <TopNav title={title} showBack />
      {validScope && (
        <View className="gap-1 px-4 pt-3">
          <SegmentControl
            items={RANGES}
            value={range}
            onValueChange={(value) => {
              const selected = RANGES.find((option) => option.value === value);
              if (selected != null && selected.days !== days) onDaysChange(selected.days);
            }}
            compact
            minSegmentWidth={60}
            accessibilityLabel="Shared stats time range"
            segmentTestIDPrefix="shared-stats-range"
          />
          {range === 'custom' && (
            <AppText className="text-[13px] font-semibold text-muted">{matchupPeriodLabel(days)}</AppText>
          )}
        </View>
      )}
      <RefreshFlatList
        key={scope}
        data={hasGames ? games : []}
        keyExtractor={(game) => String(game.id)}
        renderItem={({ item }) => <MatchupGameCard game={item} teammate={isPartner ? undefined : item.teammate.name} />}
        ItemSeparatorComponent={() => <View className="h-2" />}
        contentContainerClassName="grow px-4 pb-8 pt-5"
        onRefresh={validScope ? onRefresh : undefined}
        refreshLabel="shared stats and games"
        refreshScope={scope}
        ListHeaderComponent={header == null ? null : (
          <View className="gap-4 pb-3">
            {header}
            {hasGames && (
              <View className="gap-1">
                <AppText accessibilityRole="header" className="text-[15px] font-bold text-default">Game History</AppText>
                {games.length > 0 && <AppText className="text-[13px] text-muted">Your score first</AppText>}
                {history?.has_hidden_games && (
                  <AppText className="text-[13px] text-muted">Some games are included in the record but their details are unavailable.</AppText>
                )}
              </View>
            )}
          </View>
        )}
        ListEmptyComponent={<View className="grow">{emptyContent}</View>}
        ListFooterComponent={hasGames && query.hasNextPage ? (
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
    </SafeAreaView>
  );
}
