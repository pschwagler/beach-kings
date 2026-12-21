import React, { useState } from 'react';
import { Animated, Pressable, View, useWindowDimensions } from 'react-native';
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

interface GameGroup {
  readonly key: string;
  readonly leagueKey: string;
  readonly matches: MatchRecord[];
}

const CARD_WIDTH = 136;
const GROUP_INSET = spacing.xs + 1;
const GROUP_GAP = spacing.sm;

const dateLabelFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const shortDateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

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

/** Split a day's games when the league changes, keeping play order within the day. */
function groupByLeague(matches: readonly MatchRecord[]) {
  const groups: GameGroup[] = [];
  const runsByLeague = new Map<string, number>();
  for (const match of matches) {
    const name = match.league_name?.trim();
    const isLeague = match.league_id != null || Boolean(name);
    const leagueKey = isLeague ? `league:${match.league_id ?? name}` : 'pickup';
    const previous = groups.at(-1);
    if (previous?.leagueKey === leagueKey) {
      previous.matches.push(match);
    } else {
      const run = runsByLeague.get(leagueKey) ?? 0;
      runsByLeague.set(leagueKey, run + 1);
      groups.push({ key: `${leagueKey}:${run}`, leagueKey, matches: [match] });
    }
  }
  return groups;
}

function GroupHeading({ date, dateLabel, leagueLabel, groupWidth, offset, scrollX }: {
  readonly date: Date | null;
  readonly dateLabel: string;
  readonly leagueLabel: string;
  readonly groupWidth?: number;
  readonly offset: number;
  readonly scrollX?: Animated.Value;
}): React.ReactNode {
  const [dateWidth, setDateWidth] = useState(0);
  const contentWidth = groupWidth == null ? 0 : groupWidth - 2 * GROUP_INSET;
  // The group clips the league text at its trailing edge while the date stays pinned.
  const travel = dateWidth > 0 ? contentWidth - dateWidth : 0;

  return (
    <Animated.View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${dateLabel}, ${leagueLabel}`}
      className="self-start pb-xxs pt-xxs"
      style={{
        maxWidth: groupWidth == null ? '100%' : Math.min(contentWidth, 210),
        transform: travel > 0 && scrollX ? [{
          translateX: scrollX.interpolate({
            inputRange: [offset, offset + travel],
            outputRange: [0, travel],
            extrapolate: 'clamp',
          }),
        }] : [],
      }}
    >
      <View className={groupWidth == null ? 'flex-row flex-wrap items-center' : 'flex-row items-center'}>
        <View
          className="pr-xs"
          onLayout={event => setDateWidth(event.nativeEvent.layout.width)}
        >
          <AppText className="text-caption font-bold text-brand-teal">
            {date == null ? 'No date' : shortDateFormat.format(date)}
          </AppText>
        </View>
        <AppText className="min-w-0 shrink text-caption text-muted" numberOfLines={groupWidth == null ? undefined : 1}>
          · {leagueLabel}
        </AppText>
      </View>
    </Animated.View>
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
  const typeLabel = match.league_id != null || match.league_name?.trim() ? 'League game' : 'Pickup game';
  const resultText = outcome === 'pending' ? 'Pending' : outcomeLabel;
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
  const cardClassName = 'min-h-touch rounded-lg border border-divider bg-surface p-sm';
  const cardStyle = stacked ? undefined : { width: CARD_WIDTH };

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
    </>
  );

  if (!hasDestination) {
    return (
      <View className={cardClassName} style={cardStyle}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => router.push(routes.session(sessionId))}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      className={`${cardClassName} active:bg-elevated`}
      style={cardStyle}
    >
      {content}
    </Pressable>
  );
}

function GameGroups({ matches, scrollX }: {
  readonly matches: readonly MatchRecord[];
  readonly scrollX?: Animated.Value;
}): React.ReactNode {
  const stacked = scrollX == null;
  let nextOffset = 0;
  return groupGameDays(matches).flatMap(([key, { date, matches: dayMatches }]) => {
    const dateLabel = date == null ? null : dateLabelFormat.format(date);
    return groupByLeague(dayMatches).map((group) => {
      const namedMatch = group.matches.find(match => match.league_name?.trim());
      const leagueLabel = namedMatch?.league_name?.trim() || (group.leagueKey === 'pickup' ? 'Pickup' : 'League');
      const groupWidth = 2 * GROUP_INSET + group.matches.length * CARD_WIDTH
        + (group.matches.length - 1) * GROUP_GAP;
      const offset = nextOffset;
      nextOffset += groupWidth + GROUP_GAP;
      return (
        <View
          key={`${key}:${group.key}`}
          className="overflow-hidden rounded-card border border-divider bg-info-tint px-xs pb-xs"
          style={stacked ? undefined : { width: groupWidth }}
        >
          <GroupHeading
            date={date}
            dateLabel={dateLabel ?? 'Date unavailable'}
            leagueLabel={leagueLabel}
            groupWidth={stacked ? undefined : groupWidth}
            offset={offset}
            scrollX={scrollX}
          />
          <View className={stacked ? 'gap-sm' : 'flex-1 flex-row gap-sm'}>
            {group.matches.map((match, gameIndex) => (
              <GameCard
                key={match.id == null ? `game-position-${gameIndex}` : `game-${match.id}`}
                match={match}
                dateLabel={dateLabel}
                stacked={stacked}
              />
            ))}
          </View>
        </View>
      );
    });
  });
}

function RecentGamesRail({ matches }: { readonly matches: readonly MatchRecord[] }): React.ReactNode {
  const [scrollX] = useState(() => new Animated.Value(0));
  return (
    <Animated.ScrollView
      testID="recent-games-row"
      horizontal
      alwaysBounceHorizontal={false}
      className="-mx-lg"
      contentContainerStyle={{ gap: GROUP_GAP, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs }}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
      scrollEventThrottle={16}
    >
      <GameGroups matches={matches} scrollX={scrollX} />
    </Animated.ScrollView>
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

  if (stacked) {
    return <View className="gap-sm"><GameGroups matches={visible} /></View>;
  }

  return <RecentGamesRail matches={visible} />;
}
