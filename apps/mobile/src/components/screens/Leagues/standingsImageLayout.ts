import type { LeagueStanding } from '@beach-kings/shared';

export interface StandingsImageInput {
  readonly standings: readonly LeagueStanding[];
  readonly leagueName: string;
  readonly seasonName: string;
  readonly isSeasonView: boolean;
}

const TEXT_SIZE = 14;
const TITLE_SIZE = 24;
const ROW_HEIGHT = 30;
const ROW_LINE_HEIGHT = 18;
const PADDING = 18;
const MAX_EDGE = 16000;
// Cap bitmap memory before passing dimensions to the native PNG renderer.
const MAX_PIXELS = 12_000_000;
const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined;

export const standingsImageStyle = { TEXT_SIZE, TITLE_SIZE, ROW_LINE_HEIGHT, PADDING };

interface Column {
  readonly label: string;
  readonly minWidth: number;
  readonly value: (row: LeagueStanding) => string;
}

function rounded(value: number | null): string {
  return value == null ? '—' : String(Math.round(value));
}

function columns(isSeasonView: boolean): readonly Column[] {
  const rating: Column = {
    label: isSeasonView ? 'PTS' : 'Rating',
    minWidth: 70,
    value: (row) => rounded(row.rating),
  };
  return [
    { label: '#', minWidth: 48, value: (row) => String(row.rank) },
    ...(isSeasonView ? [rating] : []),
    { label: 'W-L', minWidth: 60, value: (row) => `${row.wins}-${row.losses}` },
    { label: 'Win%', minWidth: 64, value: (row) => `${row.win_rate}%` },
    ...(!isSeasonView ? [rating] : []),
    { label: 'Games', minWidth: 66, value: (row) => String(row.games_played) },
    isSeasonView
      ? { label: 'Global rating', minWidth: 108, value: (row) => rounded(row.global_rating) }
      : { label: 'Change', minWidth: 75, value: (row) => row.rating_delta == null
        ? '—' : `${row.rating_delta >= 0 ? '+' : ''}${Math.round(row.rating_delta)}` },
  ];
}

function textWidth(text: string, size: number): number {
  // Leave space for bold glyphs and full-width fallback fonts.
  let units = 0;
  for (const char of text) {
    if (char === ' ') units += 0.4;
    else if (/^[a-z0-9]$/i.test(char) && !/[MWmw]/.test(char)) units += 0.8;
    else units += 1.2;
  }
  return Math.ceil(units * size);
}

function wrap(text: string, width: number, size: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    if (textWidth(word, size) <= width) {
      line = word;
      continue;
    }
    const graphemes = graphemeSegmenter
      ? Array.from(graphemeSegmenter.segment(word), ({ segment }) => segment)
      : Array.from(word);
    for (const grapheme of graphemes) {
      if (line && textWidth(line + grapheme, size) > width) {
        lines.push(line);
        line = '';
      }
      line += grapheme;
    }
  }
  return [...lines, line];
}

export class StandingsImageTooLarge extends Error {}

export function layoutStandingsImage(input: StandingsImageInput) {
  if (input.standings.length > Math.floor(MAX_EDGE / ROW_HEIGHT)) {
    throw new StandingsImageTooLarge();
  }

  const metrics = columns(input.isSeasonView);
  const values = input.standings.map((row) => metrics.map((column) => column.value(row)));
  const widths = metrics.map((column, index) => {
    const labelWidth = textWidth(column.label, TEXT_SIZE);
    const widest = values.reduce((max, row) => Math.max(max, textWidth(row[index]!, TEXT_SIZE)), labelWidth);
    return Math.max(column.minWidth, widest + 16);
  });
  // Insert the name between rank and the first metric.
  const nameWidth = 236;
  const headers = [metrics[0]!.label, 'Player', ...metrics.slice(1).map((column) => column.label)];
  widths.splice(1, 0, nameWidth);
  let width = PADDING;
  const cells = widths.map((cellWidth) => {
    const x = width + cellWidth / 2;
    width += cellWidth;
    return x;
  });
  width += PADDING;

  const title = wrap(input.leagueName, width - 2 * PADDING, TITLE_SIZE);
  const context = wrap(`${input.seasonName} · League standings`, width - 2 * PADDING, TEXT_SIZE);
  const headerTop = PADDING * 2 + title.length * 30 + context.length * ROW_LINE_HEIGHT;
  const headerHeight = 34;
  let y = headerTop + headerHeight;
  const rows = input.standings.map((standing, index) => {
    const name = wrap(standing.display_name, nameWidth - 20, TEXT_SIZE);
    const rowHeight = Math.max(ROW_HEIGHT, name.length * ROW_LINE_HEIGHT + 12);
    const row = { id: standing.player_id, name, metrics: values[index]!, y, height: rowHeight };
    y += rowHeight;
    return row;
  });
  const height = y + PADDING;

  // Keep text at least as large as the design's logical sizes, even in tall images.
  const scale = Math.min(2, Math.sqrt(MAX_PIXELS / (width * height)), MAX_EDGE / Math.max(width, height));
  if (scale < 1) throw new StandingsImageTooLarge();

  return { width, height, scale, title, context, headers, cells, headerTop, headerHeight, rows };
}

export type StandingsImageLayout = ReturnType<typeof layoutStandingsImage>;
