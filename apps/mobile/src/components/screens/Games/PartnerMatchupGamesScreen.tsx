import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MyStatsMatchupGame } from '@beach-kings/shared';
import SectionError from '@/components/home/SectionError';
import RefreshFlatList from '@/components/refresh/RefreshFlatList';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import LoadingSkeleton from '@/components/ui/LoadingSkeleton';
import TopNav from '@/components/ui/TopNav';
import { historySessionDate } from '@/features/matches/historyPresentation';
import type { MatchupOpponentFilter } from '@/features/stats';
import { formatGameScore } from '@/lib/formatters';
import { ResultBadge } from './GameRow';
import { matchupPeriodLabel } from './partnerMatchupParams';
import { usePartnerMatchupGamesScreen } from './usePartnerMatchupGamesScreen';

function MatchupGame({ game }: { readonly game: MyStatsMatchupGame }): React.ReactNode {
  return (
    <View className="gap-2 rounded-lg border border-divider bg-surface px-3 py-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <AppText className="text-[13px] text-muted">{historySessionDate(game.session_date)}</AppText>
        <ResultBadge result={game.result} />
      </View>
      <AppText className="text-xl font-bold text-default">
        {formatGameScore(game.my_score, game.opponent_score)}
      </AppText>
      <AppText className="text-[13px] text-muted">
        vs {game.opponents.map((player) => player.name).join(' / ')}
      </AppText>
    </View>
  );
}

export default function PartnerMatchupGamesScreen({ partnerId, opponent, days, leagueId }: {
  readonly partnerId: number;
  readonly opponent: MatchupOpponentFilter | null;
  readonly days: number | null;
  readonly leagueId: number | null;
}): React.ReactNode {
  const { query, history, games } = usePartnerMatchupGamesScreen(partnerId, opponent, { days, league_id: leagueId });
  const onRefresh = () => query.refetch({ cancelRefetch: false });

  let content: React.ReactNode;
  if (opponent == null || partnerId === 0 || history === null) {
    content = <EmptyState title="No games for this matchup" />;
  } else if (history === undefined && query.isError) {
    content = (
      <EmptyState
        title="Could not load game history"
        primaryAction={{ label: 'Try again', onPress: onRefresh }}
      />
    );
  } else if (history === undefined) {
    content = (
      <View testID="matchup-games-loading" className="gap-3 px-4 py-5">
        <LoadingSkeleton width="70%" height={26} borderRadius={6} />
        <LoadingSkeleton width="100%" height={100} borderRadius={10} />
      </View>
    );
  } else {
    content = (
      <RefreshFlatList
        data={games}
        keyExtractor={(game) => String(game.id)}
        renderItem={({ item }) => <MatchupGame game={item} />}
        ItemSeparatorComponent={() => <View className="h-2" />}
        contentContainerClassName="px-4 pb-8 pt-5"
        onRefresh={onRefresh}
        refreshLabel="games"
        refreshScope={JSON.stringify([partnerId, opponent, days, leagueId])}
        ListHeaderComponent={(
          <View className="gap-1 pb-4">
            {query.isRefetchError && (
              <SectionError message="Your game history may be out of date." onRetry={onRefresh} />
            )}
            <AppText className="text-[13px] font-semibold text-muted">
              {matchupPeriodLabel(days)}
            </AppText>
            <AppText accessibilityRole="header" className="text-2xl font-bold text-default">
              vs {history.opponents.map((player) => player.name).join(' / ')}
            </AppText>
            <AppText className="text-[13px] text-muted">You &amp; {history.partner.name} · Your score first</AppText>
          </View>
        )}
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

  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="partner-matchup-games-screen">
      <TopNav title="Game History" showBack />
      {content}
    </SafeAreaView>
  );
}
