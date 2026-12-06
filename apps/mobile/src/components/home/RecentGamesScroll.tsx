import React from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import AppText from '@/components/ui/AppText';
import { useRouter } from 'expo-router';
import type { MatchRecord } from '@beach-kings/shared';
import { spacing } from '@beach-kings/shared/tokens/spacing';
import { formatLocalCalendarDate, parseCalendarDate } from '@/lib/calendarDate';
import { routes } from '@/lib/navigation';

interface RecentGamesScrollProps {
  readonly matches: readonly MatchRecord[];
  readonly maxItems?: number;
}

interface GameDay {
  readonly date: Date | null;
  readonly matches: MatchRecord[];
}

const dateLabelFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' });

/** Gather the selected games by play date and keep their original order within each day. */
function groupGameDays(matches: readonly MatchRecord[]) {
  const days = new Map<string, GameDay>();
  for (const match of matches) {
    const value = match.date?.trim() ?? '';
    // Older history can contain timestamps alongside date-only session dates.
    const parsed = parseCalendarDate(value) ?? (value.includes(':') ? new Date(value) : null);
    const date = parsed != null && Number.isFinite(parsed.getTime()) ? parsed : null;
    const key = date == null ? '' : formatLocalCalendarDate(date);
    const day = days.get(key);
    if (day) day.matches.push(match);
    else days.set(key, { date, matches: [match] });
  }
  return [...days.entries()].sort(([left], [right]) => right.localeCompare(left));
}

function GameDateMarker({ date, label, stacked }: {
  readonly date: Date | null;
  readonly label: string;
  readonly stacked: boolean;
}): React.ReactNode {
  if (stacked) {
    return <AppText accessibilityRole="header" className="text-footnote font-semibold text-brand-teal">{label}</AppText>;
  }

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={label}
      className="w-11 shrink-0 items-center justify-center rounded-lg bg-info-tint px-xxs py-xs"
    >
      {date == null ? (
        <AppText className="text-center text-[10px] font-semibold text-brand-teal">No date</AppText>
      ) : (
        <>
          <AppText className="text-caption font-semibold text-brand-teal">{weekdayFormat.format(date)}</AppText>
          <AppText className="text-title3 font-bold text-brand-teal">{date.getDate()}</AppText>
          <AppText className="text-caption font-semibold text-brand-teal">{monthFormat.format(date)}</AppText>
        </>
      )}
    </View>
  );
}

function GameCard({ match, dateLabel, stacked }: {
  readonly match: MatchRecord;
  readonly dateLabel: string | null;
  readonly stacked: boolean;
}): React.ReactNode {
  const router = useRouter();
  const normalizedResult = match.result?.trim().toLowerCase() ?? '';
  const outcome =
    normalizedResult === 'w' || normalizedResult === 'win'
      ? 'win'
      : normalizedResult === 'l' || normalizedResult === 'loss'
        ? 'loss'
        : 'pending';
  const sessionIsOpen =
    match.session_status?.toLowerCase() === 'pending' ||
    match.session_status?.toLowerCase() === 'active';
  const ratingWaitsForAccount =
    match.partner_is_placeholder === true ||
    match.opponent_1_is_placeholder === true ||
    match.opponent_2_is_placeholder === true;
  const sessionId = match.session_id;
  const hasDestination =
    (typeof sessionId === 'number' &&
      Number.isInteger(sessionId) &&
      sessionId > 0) ||
    (typeof sessionId === 'string' && sessionId.trim().length > 0);

  const showSessionStatusInMeta = sessionIsOpen && outcome !== 'pending';

  const outcomeLabel =
    outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : 'Pending game';
  const partnerLabel = match.partner ? `You and ${match.partner}` : null;
  const opponents = [match.opponent_1, match.opponent_2].filter(Boolean).join(' and ');
  const opponentsLabel = opponents ? `versus ${opponents}` : null;
  const statusLabel = sessionIsOpen
    ? 'Session awaiting submission'
    : ratingWaitsForAccount
      ? 'Rating pending until every player has an account'
      : null;
  const typeLabel = match.league_id != null ? 'League game' : 'Pickup game';
  const resultText = outcome === 'pending'
    ? sessionIsOpen ? 'Session open' : 'Pending'
    : outcomeLabel;
  const resultColor = outcome === 'win'
    ? 'text-success'
    : outcome === 'loss'
      ? 'text-danger'
      : 'text-warning';
  const accessibilityLabel = [
    outcomeLabel, match.score, typeLabel, partnerLabel, opponentsLabel, statusLabel,
    dateLabel, match.league_name || match.session_code,
  ]
    .filter(Boolean)
    .join(', ');
  const cardClassName = `min-h-touch rounded-card border border-divider bg-surface p-sm ${stacked ? '' : 'w-[136px] shrink-0'}`;

  const content = (
    <>
      <View className="mb-xs flex-row flex-wrap items-baseline gap-x-sm">
        {match.score != null && match.score !== '' && (
          <AppText className="text-title3 font-bold text-brand-teal">{match.score}</AppText>
        )}
        <AppText className={`text-caption font-semibold ${resultColor}`}>
          {resultText}
        </AppText>
      </View>
      <AppText className="text-caption text-muted" numberOfLines={stacked ? undefined : 2}>
        <AppText className="font-semibold text-default">You</AppText>
        {match.partner ? ' / ' : ''}
        <AppText
          className={match.partner_is_placeholder ? 'italic text-warning' : ''}
        >
          {match.partner ?? ''}
        </AppText>
      </AppText>
      <AppText className="text-caption text-muted" numberOfLines={stacked ? undefined : 2}>
        vs{' '}
        <AppText
          className={
            match.opponent_1_is_placeholder ? 'italic text-warning' : ''
          }
        >
          {match.opponent_1 ?? ''}
        </AppText>
        {match.opponent_2 ? ' / ' : ''}
        <AppText
          className={
            match.opponent_2_is_placeholder ? 'italic text-warning' : ''
          }
        >
          {match.opponent_2 ?? ''}
        </AppText>
      </AppText>
      {showSessionStatusInMeta && (
        <AppText className="mt-xs text-[11px] text-muted">Session open</AppText>
      )}
    </>
  );

  if (!hasDestination) {
    return (
      <View className={cardClassName}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => router.push(routes.session(sessionId))}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      className={cardClassName}
    >
      {content}
    </Pressable>
  );
}

export default function RecentGamesScroll({
  matches,
  maxItems = 8,
}: RecentGamesScrollProps): React.ReactNode {
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.6 || width - 2 * spacing.lg < 300;
  const visible = matches.slice(0, stacked ? Math.min(maxItems, 2) : maxItems);

  if (visible.length === 0) {
    return (
      <View className="bg-surface rounded-card p-md items-center">
        <AppText className="text-footnote text-tertiary">No games yet</AppText>
      </View>
    );
  }

  const days = groupGameDays(visible).map(([key, { date, matches: dayMatches }], index) => {
    const dateLabel = date == null ? null : dateLabelFormat.format(date);
    const groupClassName = stacked
      ? 'gap-sm'
      : `flex-row gap-sm ${index > 0 ? 'border-l border-divider pl-sm' : ''}`;
    return (
      <View key={key} className={groupClassName}>
        <GameDateMarker date={date} label={dateLabel ?? 'Date unavailable'} stacked={stacked} />
        {dayMatches.map((match, gameIndex) => (
          <GameCard
            key={match.id == null ? `game-position-${gameIndex}` : `game-${match.id}`}
            match={match}
            dateLabel={dateLabel}
            stacked={stacked}
          />
        ))}
      </View>
    );
  });

  if (stacked) {
    return <View className="gap-sm">{days}</View>;
  }

  return (
    <ScrollView
      testID="recent-games-row"
      horizontal
      alwaysBounceHorizontal={false}
      className="-mx-lg"
      contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs }}
    >
      {days}
    </ScrollView>
  );
}
