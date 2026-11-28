import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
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
import { routes } from '@/lib/navigation';
import { usePaletteColors } from '@/theme/usePaletteColors';
import { matchupPeriodLabel } from './partnerMatchupParams';
import { usePartnerMatchupsScreen } from './usePartnerMatchupsScreen';

const VIEWS = [
  { value: 'teams', label: 'Teams' },
  { value: 'opponents', label: 'Individuals' },
] as const;
type MatchupView = typeof VIEWS[number]['value'];

function RecordLine({ record }: { readonly record: MyStatsMatchupRecord }): React.ReactNode {
  const gamesLabel = record.games_played === 1 ? 'game' : 'games';
  const margin = record.avg_point_diff;
  const signedMargin = margin > 0 ? `+${margin}` : String(margin);
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1">
      <AppText className="font-bold text-default">
        {record.wins}W · {record.losses}L{record.ties > 0 ? ` · ${record.ties}T` : ''}
      </AppText>
      <AppText className="text-[13px] text-muted">
        {record.games_played} {gamesLabel} · {record.win_rate}% win rate
      </AppText>
      {margin != null && (
        <AppText className="text-[13px] text-muted">
          Avg. margin <AppText className="font-semibold text-default">{signedMargin} pts/game</AppText>
        </AppText>
      )}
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
          <AppText accessibilityRole="header" className="text-2xl font-bold text-default">
            You &amp; {data.partner.name}
          </AppText>
          <RecordLine record={data.record} />
        </View>

        <View className="gap-2">
          <AppText accessibilityRole="header" className="text-[15px] font-bold text-default">Played against</AppText>
          <SegmentControl items={VIEWS} value={view} onValueChange={setView} compact segmentTestIDPrefix="matchup-view" />
          {view === 'opponents' && (
            <AppText className="text-[13px] text-muted">
              A game counts for each opponent on the other side.
            </AppText>
          )}
          <View className="overflow-hidden rounded-lg border border-divider bg-surface">
            {data[view].map((row, index) => {
              const opponentIds = row.players.map((player) => player.player_id ?? 0);
              return (
                <Pressable
                  key={opponentIds.join('/')}
                  className={`min-h-touch flex-row items-center gap-3 px-3 py-3 active:bg-elevated ${index === 0 ? '' : 'border-t border-divider'}`}
                  accessibilityRole="button"
                  accessibilityHint="View game scores and dates"
                  onPress={() => router.push(routes.myStatsPartnerGames(partnerId, opponentIds[0], opponentIds[1], filters))}
                >
                  <View className="min-w-0 flex-1 gap-1">
                    <AppText className="font-bold text-default">
                      {row.players.map((player) => player.name).join(' / ')}
                    </AppText>
                    <RecordLine record={row} />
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
