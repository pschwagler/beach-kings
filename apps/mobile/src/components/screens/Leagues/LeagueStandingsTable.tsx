import React, { useRef } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { LeagueStanding } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Avatar from '@/components/ui/Avatar';
import { hapticLight } from '@/utils/haptics';

export type StandingsSortField = 'rank' | 'name' | 'wins' | 'win_rate' | 'rating' | 'games_played' | 'global_rating';
type SortField = StandingsSortField;
type SortDir = 'asc' | 'desc';

interface Props {
  readonly standings: readonly LeagueStanding[];
  readonly isSeasonView: boolean;
  readonly sortField: SortField | null;
  readonly sortDir: SortDir;
  readonly onSort: (field: SortField) => void;
  readonly onPressPlayer: (playerId: number) => void;
}

interface HeaderProps {
  readonly field: SortField;
  readonly label: string;
  readonly testID: string;
  readonly width: number;
  readonly sortField: SortField | null;
  readonly sortDir: SortDir;
  readonly onSort: (field: SortField) => void;
}

function SortHeader({ field, label, testID, width, sortField, sortDir, onSort }: HeaderProps) {
  const selected = sortField === field;
  return (
    <Pressable
      testID={testID}
      style={{ width }}
      onPress={() => onSort(field)}
      accessibilityRole="button"
      accessibilityLabel={`Sort by ${label}`}
      accessibilityState={{ selected }}
      accessibilityHint={selected
        ? `Currently sorted ${sortDir === 'desc' ? 'descending' : 'ascending'}. Tap to reverse.`
        : 'Tap to sort by this column.'}
      className="h-full flex-row items-center justify-center px-1 active:opacity-70"
    >
      <AppText className={`text-[12px] font-semibold ${selected ? 'text-default' : 'text-muted'}`}>
        {label}{selected ? (sortDir === 'desc' ? ' ▼' : ' ▲') : ''}
      </AppText>
    </Pressable>
  );
}

function PlayerLink({ standing, onPressPlayer, pinned = false, children }: {
  standing: LeagueStanding;
  onPressPlayer: Props['onPressPlayer'];
  pinned?: boolean;
  children: React.ReactNode;
}) {
  const start = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  // The avatar exposes the profile action, name, and rank at every scroll position.
  return (
    <Pressable
      testID={`standings-${pinned ? 'player' : 'identity'}-${standing.player_id}`}
      accessible={pinned}
      accessibilityElementsHidden={!pinned}
      importantForAccessibility={pinned ? 'auto' : 'no-hide-descendants'}
      accessibilityRole={pinned ? 'button' : undefined}
      accessibilityLabel={pinned ? `View ${standing.display_name}, rank ${standing.rank}` : undefined}
      onPressIn={(event) => {
        start.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        moved.current = false;
      }}
      onTouchMove={(event) => {
        if (Math.abs(event.nativeEvent.pageX - start.current.x) > 8
          || Math.abs(event.nativeEvent.pageY - start.current.y) > 8) moved.current = true;
      }}
      onPress={() => {
        if (moved.current) return;
        void hapticLight();
        onPressPlayer(standing.player_id);
      }}
      className={`h-full flex-row items-center active:opacity-70 ${pinned ? 'justify-center' : ''}`}
    >
      {children}
    </Pressable>
  );
}

function Metric({ value, width = 76, testID }: { value: string | number; width?: number; testID?: string }) {
  return (
    <View testID={testID} style={{ width }} className="items-center justify-center px-1">
      <AppText className="text-[13px] text-default text-center">{value}</AppText>
    </View>
  );
}

const AVATAR_COLUMN_WIDTH = 48;
const RANK_COLUMN_WIDTH = 44;
const RATING_COLUMN_WIDTH = 84;

/** The pinned avatar and scrollable rows use the same header and row heights. */
export default function LeagueStandingsTable(props: Props): React.ReactNode {
  const { standings, isSeasonView, onPressPlayer } = props;
  const { width, fontScale } = useWindowDimensions();
  const rowHeight = Math.ceil(64 * Math.max(1, fontScale));
  const headerHeight = Math.ceil(44 * Math.max(1, fontScale));
  const nameWidth = Math.min(140, Math.round(width * 0.32));
  const headerProps = { sortField: props.sortField, sortDir: props.sortDir, onSort: props.onSort };
  const ratingHeader = (
    <SortHeader {...headerProps} testID="sort-by-rating" field="rating"
      label={isSeasonView ? 'PTS' : 'Rating'} width={RATING_COLUMN_WIDTH} />
  );
  return (
    <>
      <AppText className="px-3 py-2 text-[11px] text-muted">
        Swipe the table for more · Tap a player for details
      </AppText>
      <View className="flex-row">
        <View testID="standings-player-column" style={{ width: AVATAR_COLUMN_WIDTH }}
          className="border-r border-divider">
          <View style={{ height: headerHeight }} className="bg-elevated border-b border-divider" />
          {standings.map((standing) => (
            <View key={standing.player_id} testID={`standings-row-${standing.player_id}`}
              style={{ height: rowHeight }} className="border-b border-divider bg-surface">
              <PlayerLink standing={standing} onPressPlayer={onPressPlayer} pinned>
                <Avatar imageUrl={standing.avatar_url} name={standing.display_name}
                  size="sm" colorSeed={standing.player_id} accessible={false} />
              </PlayerLink>
            </View>
          ))}
        </View>
        <ScrollView testID="standings-metrics-scroll" horizontal directionalLockEnabled
          showsHorizontalScrollIndicator className="flex-1">
          <View>
            <View style={{ height: headerHeight }} className="flex-row bg-elevated border-b border-divider">
              <SortHeader {...headerProps} testID="sort-by-rank" field="rank" label="#" width={RANK_COLUMN_WIDTH} />
              <SortHeader {...headerProps} testID="sort-by-name" field="name" label="Player" width={nameWidth} />
              {isSeasonView && ratingHeader}
              <SortHeader {...headerProps} testID="sort-by-wins" field="wins" label="W-L" width={76} />
              <SortHeader {...headerProps} testID="sort-by-win-rate" field="win_rate" label="Win%" width={76} />
              {!isSeasonView && ratingHeader}
              <SortHeader {...headerProps} testID="sort-by-games" field="games_played" label="Games" width={76} />
              {!isSeasonView && (
                <View style={{ width: 84 }} className="items-center justify-center">
                  <AppText className="text-[12px] font-semibold text-muted">Change</AppText>
                </View>
              )}
              {isSeasonView && (
                <SortHeader {...headerProps} testID="standings-global-rating-header" field="global_rating" label="Global rating" width={112} />
              )}
            </View>
            {standings.map((standing) => {
              const rating = standing.rating != null ? Math.round(standing.rating) : 'unavailable';
              const ratingCell = <Metric value={rating === 'unavailable' ? '—' : rating} width={RATING_COLUMN_WIDTH} />;
              const record = `${standing.wins} wins, ${standing.losses} losses, ${standing.win_rate}% win rate`;
              const ratingSummary = isSeasonView ? `points ${rating}, ${record}` : `${record}, rating ${rating}`;
              const extraSummary = isSeasonView
                ? `, global rating ${standing.global_rating != null ? Math.round(standing.global_rating) : 'unavailable'}`
                : standing.rating_delta != null ? `, rating change ${Math.round(standing.rating_delta)}` : '';

              return (
                <View key={standing.player_id} style={{ height: rowHeight }}
                  className="flex-row bg-surface border-b border-divider">
                  <PlayerLink standing={standing} onPressPlayer={onPressPlayer}>
                    <View style={{ width: RANK_COLUMN_WIDTH }} className="items-center justify-center">
                      <AppText className="text-[11px] text-muted">#{standing.rank}</AppText>
                    </View>
                    <View style={{ width: nameWidth }} className="px-1">
                      <AppText numberOfLines={1} className="text-center text-[13px] font-semibold text-default">
                        {standing.display_name}
                      </AppText>
                    </View>
                  </PlayerLink>
                  <View testID={`standings-metrics-${standing.player_id}`} accessible
                    accessibilityLabel={`${standing.display_name}: ${ratingSummary}, ${standing.games_played} games${extraSummary}`}
                    className="flex-row">
                    {isSeasonView && ratingCell}
                    <Metric value={`${standing.wins}-${standing.losses}`} />
                    <Metric value={`${standing.win_rate}%`} />
                    {!isSeasonView && ratingCell}
                    <Metric value={standing.games_played} />
                    {!isSeasonView && <Metric width={84} value={standing.rating_delta != null
                      ? `${standing.rating_delta >= 0 ? '+' : ''}${Math.round(standing.rating_delta)}` : '—'} />}
                    {isSeasonView && <Metric testID={`standings-global-rating-${standing.player_id}`} width={112}
                      value={standing.global_rating != null ? Math.round(standing.global_rating) : '—'} />}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </>
  );
}
