import { useMemo, useState } from 'react';
import type { MyStatsPayload, MyStatsRelationStat } from '@beach-kings/shared';

export type BreakdownTab = 'partners' | 'opponents';
type SortField = 'name' | 'games_played' | 'wins' | 'win_rate';
type GameFilter = '0' | '5' | '10';

interface BrowseState {
  readonly search: string;
  readonly minimum: GameFilter;
  readonly field: SortField;
  readonly ascending: boolean;
}

const DEFAULT_STATE: BrowseState = {
  search: '',
  minimum: '0',
  field: 'games_played',
  ascending: false,
};
const EMPTY_ROWS: readonly MyStatsRelationStat[] = [];

function playerName(row: MyStatsRelationStat): string {
  return row.full_name?.trim() || row.display_name.trim() || `Player ${row.player_id}`;
}

function searchText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

export function useBreakdownBrowse(stats: MyStatsPayload | null) {
  const [tab, setTab] = useState<BreakdownTab>('partners');
  const [preferences, setPreferences] = useState({ partners: DEFAULT_STATE, opponents: DEFAULT_STATE });
  const state = preferences[tab];
  const source = stats?.[tab] ?? EMPTY_ROWS;

  const rows = useMemo(() => {
    const query = searchText(state.search.trim());
    const minimum = Number(state.minimum);
    return source
      .map((row) => ({ ...row, name: playerName(row) }))
      .filter((row) => row.games_played >= minimum && (
        searchText(row.name).includes(query) || searchText(row.display_name).includes(query)
      ))
      .sort((a, b) => {
        const byName = a.name.localeCompare(b.name);
        const primary = state.field === 'name' ? byName : a[state.field] - b[state.field];
        return (state.ascending ? primary : -primary) || b.games_played - a.games_played
          || byName || a.player_id - b.player_id;
      });
  }, [source, state]);

  function update(change: Partial<BrowseState>) {
    setPreferences((current) => ({ ...current, [tab]: { ...current[tab], ...change } }));
  }

  return { tab, setTab, state, rows, hasData: source.length > 0, update };
}

export type BreakdownBrowse = ReturnType<typeof useBreakdownBrowse>;
