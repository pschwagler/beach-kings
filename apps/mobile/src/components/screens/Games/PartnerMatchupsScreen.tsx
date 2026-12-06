import React, { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MyStatsMatchupRecord } from '@beach-kings/shared';
import SectionError from '@/components/home/SectionError';
import RefreshScrollView from '@/components/refresh/RefreshScrollView';
import AppText from '@/components/ui/AppText';
import EmptyState from '@/components/ui/EmptyState';
import LoadingSkeleton from '@/components/ui/LoadingSkeleton';
import SegmentControl from '@/components/ui/SegmentControl';
import TopNav from '@/components/ui/TopNav';
import { ChevronRightIcon } from '@/components/ui/icons';
import { pluralize } from '@/lib/formatters';
import { routes } from '@/lib/navigation';
import { usePaletteColors } from '@/theme/usePaletteColors';
import { matchupPeriodLabel } from './partnerMatchupParams';
import { usePartnerMatchupsScreen } from './usePartnerMatchupsScreen';

const VIEWS = [
  { value: 'teams', label: 'Teams' },
  { value: 'opponents', label: 'Individuals' },
] as const;
type MatchupView = typeof VIEWS[number]['value'];

function recordLabel({ wins, losses, ties }: MyStatsMatchupRecord): string {
  return `${wins}W · ${losses}L${ties > 0 ? ` · ${ties}T` : ''}`;
}

function recordSummary(record: MyStatsMatchupRecord): string {
  return `${pluralize(record.games_played, 'game')} · ${record.win_rate}% win rate`;
}

function marginLabel(margin: number): string {
  return `${margin > 0 ? '+' : ''}${margin} pts/game`;
}

function RecordLine({ record }: { readonly record: MyStatsMatchupRecord }): React.ReactNode {
  return (
    <View className="gap-1">
      <View className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1">
        <AppText className="font-bold text-default">{recordLabel(record)}</AppText>
        <AppText className="text-[13px] text-muted">{recordSummary(record)}</AppText>
      </View>
      <AppText className="text-[13px] text-muted">
        Avg. margin <AppText className="font-semibold text-default">{marginLabel(record.avg_point_diff)}</AppText>
      </AppText>
    </View>
  );
}

export default function PartnerMatchupsScreen({ partnerId, days, leagueId }: {
  readonly partnerId: number;
  readonly days: number | null;
  readonly leagueId: number | null;
}): React.ReactNode {
  const filters = { days, league_id: leagueId };
  const query = usePartnerMatchupsScreen(partnerId, filters);
  const router = useRouter();
  const palette = usePaletteColors();
  const { fontScale, width } = useWindowDimensions();
  const stackRecord = fontScale >= 1.3 || width < 340;
  const [view, setView] = useState<MatchupView>('teams');
  const onRefresh = () => query.refetch({ cancelRefetch: false });
  const data = query.data;

  let content: React.ReactNode;
  if (partnerId === 0 || data === null) {
    content = <EmptyState title="No shared games" description="There are no games with this partner in this period." />;
  } else if (data === undefined && query.isError) {
    content = (
      <EmptyState
        title="Could not load matchups"
        primaryAction={{ label: 'Try again', onPress: onRefresh }}
      />
    );
  } else if (data === undefined) {
    content = (
      <View testID="partner-matchups-loading" className="gap-3 px-4 py-5">
        <LoadingSkeleton width="60%" height={26} borderRadius={6} />
        <LoadingSkeleton width="100%" height={72} borderRadius={10} />
        <LoadingSkeleton width="100%" height={108} borderRadius={10} />
      </View>
    );
  } else {
    content = (
      <RefreshScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-8 pt-5"
        onRefresh={onRefresh}
        refreshScope={JSON.stringify([partnerId, days, leagueId])}
        refreshLabel="matchups"
      >
        {query.isError && <SectionError message="Your matchup stats may be out of date." onRetry={onRefresh} />}
        <View className="gap-2">
          <AppText className="text-[13px] font-semibold text-muted">{matchupPeriodLabel(days)}</AppText>
          <AppText accessibilityRole="header" family="display" weight="bold" className="text-2xl text-default">
            You and {data.partner.name}
          </AppText>
          <RecordLine record={data.record} />
        </View>

        <View className="gap-2">
          <AppText accessibilityRole="header" className="text-[15px] font-bold text-default">Played against</AppText>
          <SegmentControl
            items={VIEWS}
            value={view}
            onValueChange={setView}
            compact
            accessibilityLabel="Matchup breakdown"
            segmentTestIDPrefix="matchup-view"
          />
          {view === 'opponents' && (
            <AppText className="text-[13px] text-muted">
              A game counts for each opponent on the other side.
            </AppText>
          )}
          <View>
            {!stackRecord && (
              <View className="flex-row gap-2 border-b border-divider px-2 py-2" accessible={false}>
                <AppText className="flex-1 text-[13px] font-semibold text-muted">Opponent</AppText>
                <AppText className="w-[104px] text-right text-[13px] font-semibold text-muted">Record</AppText>
                <View className="w-4" />
              </View>
            )}
            {data[view].map((row) => {
              const opponentIds = row.players.map((player) => player.player_id ?? 0);
              const name = row.players.map((player) => player.name).join(' / ');
              const score = recordLabel(row);
              const summary = recordSummary(row);
              const margin = marginLabel(row.avg_point_diff);
              return (
                <Pressable
                  key={opponentIds.join('/')}
                  className="min-h-touch flex-row items-center gap-2 border-b border-divider px-2 py-3 active:bg-elevated"
                  accessibilityRole="button"
                  accessibilityLabel={`${name}, ${score}, ${summary}, average margin ${margin}`}
                  accessibilityHint="View game scores and dates"
                  onPress={() => router.push(routes.myStatsPartnerGames(partnerId, opponentIds[0], opponentIds[1], filters))}
                >
                  <View className={`min-w-0 flex-1 gap-1 ${stackRecord ? '' : 'flex-row items-start gap-x-2'}`}>
                    <View className={stackRecord ? 'gap-1' : 'min-w-0 flex-1 gap-1'}>
                      <AppText className="font-bold text-default">{name}</AppText>
                      <AppText className="text-[13px] text-muted">{summary}</AppText>
                    </View>
                    <View className={stackRecord ? 'flex-row flex-wrap items-baseline gap-x-2' : 'w-[104px] items-end gap-1'}>
                      <AppText className="font-bold text-default">{score}</AppText>
                      <AppText className="text-[13px] text-muted">{margin}</AppText>
                    </View>
                  </View>
                  <ChevronRightIcon size={16} color={palette.textMuted} />
                </Pressable>
              );
            })}
          </View>
        </View>
      </RefreshScrollView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="partner-matchups-screen">
      <TopNav title="Partner Matchups" showBack />
      {content}
    </SafeAreaView>
  );
}
