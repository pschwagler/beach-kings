import React from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import AppText from '@/components/ui/AppText';
import Avatar from '@/components/ui/Avatar';
import FilterChipBar from '@/components/ui/FilterChipBar';
import Input from '@/components/ui/Input';
import SegmentControl from '@/components/ui/SegmentControl';
import { ChevronRightIcon } from '@/components/ui/icons';
import { pluralize } from '@/lib/formatters';
import { usePaletteColors } from '@/theme/usePaletteColors';
import type { BreakdownBrowse } from './useBreakdownBrowse';

function breakdownColumns(showTies: boolean) {
  return [
    { field: 'name', label: 'Name', sortLabel: 'Name', width: 'flex-1' },
    { field: 'games_played', label: 'G', sortLabel: 'Games', width: 'w-[44px]' },
    { field: 'wins', label: showTies ? 'W-L-T' : 'W-L', sortLabel: 'Wins', width: showTies ? 'w-[68px]' : 'w-[48px]' },
    { field: 'win_rate', label: 'W%', sortLabel: 'Win percentage', width: 'w-[48px]' },
  ] as const;
}

const GAME_FILTERS = [
  { value: '0', label: 'Any game count' },
  { value: '5', label: '5+ games' },
  { value: '10', label: '10+ games' },
] as const;

function DataRow({ row, stacked, showTies, columns, onPress }: {
  readonly row: BreakdownBrowse['rows'][number];
  readonly stacked: boolean;
  readonly showTies: boolean;
  readonly columns: ReturnType<typeof breakdownColumns>;
  readonly onPress?: () => void;
}): React.ReactNode {
  const palette = usePaletteColors();
  const name = row.name;
  const ties = row.ties ?? 0;
  const record = showTies ? `${row.wins}-${row.losses}-${ties}` : `${row.wins}-${row.losses}`;
  const tieLabel = ties > 0 ? `, ${pluralize(ties, 'tie')}` : '';
  const resultLabel = `${pluralize(row.wins, 'win')}, ${pluralize(row.losses, 'loss', 'losses')}${tieLabel}`;
  const metrics = [row.games_played, record, `${row.win_rate}%`];
  const chevron = onPress == null ? null : (
    <View className="w-4 items-end" accessibilityElementsHidden importantForAccessibility="no">
      <ChevronRightIcon size={14} color={palette.textMuted} />
    </View>
  );

  const content = (
    <>
      <View className={`min-w-0 flex-row items-center gap-2 ${stacked ? 'w-full' : 'flex-1 pr-xs'}`}>
        <Avatar imageUrl={row.avatar_url} name={name} size={28} colorSeed={row.player_id} accessible={false} />
        <AppText
          testID={`breakdown-name-${row.player_id}`}
          className="flex-1 min-w-0 text-[13px] font-bold text-default"
          numberOfLines={stacked ? undefined : 1}
          ellipsizeMode="tail"
          accessibilityLabel={name}
        >
          {name}
        </AppText>
        {stacked && chevron}
      </View>
      <View className={`flex-row items-center ${stacked ? 'w-full flex-wrap gap-x-3' : ''}`}>
        {columns.slice(1).map((column, index) => (
          <AppText
            key={column.field}
            className={`text-[12px] text-muted ${stacked ? '' : `${column.width} text-center`}`}
          >
            {stacked ? `${column.label} ` : ''}{metrics[index]}
          </AppText>
        ))}
      </View>
      {!stacked && chevron}
    </>
  );
  const className = `min-h-touch px-3 py-2 ${stacked ? 'gap-1' : 'flex-row items-center'}`;
  const testID = `breakdown-row-${row.player_id}`;

  return onPress == null ? (
    <View className={className} testID={testID}>{content}</View>
  ) : (
    <Pressable
      className={`${className} active:bg-elevated`}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${pluralize(row.games_played, 'game')}, ${resultLabel}, ${row.win_rate}% win rate`}
      accessibilityHint="View your stats together"
    >
      {content}
    </Pressable>
  );
}

interface BreakdownTableProps {
  readonly browse: BreakdownBrowse;
  readonly onPressPartner: (partnerId: number) => void;
}

export default function BreakdownTable({
  browse,
  onPressPartner,
}: BreakdownTableProps): React.ReactNode {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.5;
  const { tab, setTab, rows, hasData, state, update } = browse;
  const showTies = rows.some((row) => (row.ties ?? 0) > 0);
  const columns = breakdownColumns(showTies);

  return (
    <View testID="breakdown-table" className="gap-2">
      <SegmentControl
        testID="breakdown-toggle"
        compact
        value={tab}
        onValueChange={setTab}
        items={[
          { value: 'partners', label: 'Partners', testID: 'toggle-partners' },
          { value: 'opponents', label: 'Opponents', testID: 'toggle-opponents' },
        ]}
      />

      {hasData && (
        <>
          <Input
            testID="breakdown-search"
            value={state.search}
            onChangeText={(search) => update({ search })}
            placeholder={tab === 'partners' ? 'Search partners' : 'Search opponents'}
            autoCapitalize="none"
            returnKeyType="search"
          />
          <FilterChipBar
            items={GAME_FILTERS}
            value={state.minimum}
            onValueChange={(minimum) => update({ minimum })}
            accessibilityLabel="Filter by games played"
            chipTestIDPrefix="breakdown-minimum"
            contentClassName="px-0"
          />
        </>
      )}

      {rows.length === 0 ? (
        <AppText accessibilityLiveRegion="polite" className="py-4 text-center text-[13px] text-muted">
          {hasData ? 'No players match these filters.' : 'No data for this period.'}
        </AppText>
      ) : (
        <View className="overflow-hidden rounded-lg border border-divider bg-surface">
          <View className={`flex-row bg-page px-3 ${stacked ? 'flex-wrap gap-x-3' : ''}`}>
            {columns.map(({ field, label, sortLabel, width }) => {
              const selected = state.field === field;
              return (
                <Pressable
                  key={field}
                  testID={`breakdown-sort-${field}`}
                  onPress={() => update({
                    field,
                    ascending: selected ? !state.ascending : field === 'name',
                  })}
                  className={`min-h-touch min-w-touch justify-center ${stacked ? '' : width}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort by ${sortLabel}`}
                  accessibilityState={{ selected }}
                  accessibilityValue={selected ? { text: state.ascending ? 'Ascending' : 'Descending' } : undefined}
                >
                  <AppText className={`text-[11px] font-bold ${selected ? 'text-default' : 'text-muted'} ${field === 'name' ? '' : 'text-center'}`}>
                    {stacked ? sortLabel : label}{selected ? (state.ascending ? ' ↑' : ' ↓') : ''}
                  </AppText>
                </Pressable>
              );
            })}
            {tab === 'partners' && !stacked && <View className="w-4" />}
          </View>
          {rows.map((row) => (
            <View key={row.player_id} className="border-t border-divider">
              <DataRow
                row={row}
                stacked={stacked}
                showTies={showTies}
                columns={columns}
                onPress={tab === 'partners' ? () => onPressPartner(row.player_id) : undefined}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
