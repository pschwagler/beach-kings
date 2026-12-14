import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
/**
 * Data hook for the League Matches (Games) tab.
 *
 * Supports two views:
 *   - mode='mine': games where the current user played (My Games)
 *   - mode='all':  every game across every session in the league (All Games)
 *
 * Both views return SessionGroup[]. In 'mine' mode each group carries
 * user-relative game rows (W/L, your team perspective). In 'all' mode the
 * rows are team-neutral (team1 vs team2). The shared shape lets the card
 * render the right thing based on the SessionGroup.mode discriminator.
 */

import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { parseCalendarDate } from '@/lib/calendarDate';
import type {
  GameHistoryEntry,
  LeagueGameEntry,
  LeagueSessionSummary,
  SessionStatus,
} from '@beach-kings/shared';
import { leagueQueries, leagueKeys } from '@/features/leagues';
import { useAuth } from '@/contexts/AuthContext';

export type LeagueMatchesMode = 'mine' | 'all';

/**
 * The subset of SessionStatus the "mine" view can represent. The /me/games
 * endpoint only exposes a `session_submitted` boolean, so we can distinguish
 * live (ACTIVE) from finalized (SUBMITTED) but not SUBMITTED vs EDITED — both
 * finalized states collapse to 'SUBMITTED'. See deriveStatusFromMyGames.
 */
type MineSessionStatus = Extract<SessionStatus, 'ACTIVE' | 'SUBMITTED'>;

/** Common per-session card data. `mode` selects how rows are rendered. */
export interface SessionGroup {
  readonly session_id: number;
  /** Play date (user-editable), ISO or legacy US format. Shown as the card header. */
  readonly session_date: string | null;
  readonly session_status: SessionStatus;
  readonly mode: LeagueMatchesMode;
  /** When mode='mine' these are user-relative GameHistoryEntry rows. */
  readonly myGames: readonly GameHistoryEntry[];
  /** When mode='all' these are team-neutral LeagueGameEntry rows. */
  readonly allGames: readonly LeagueGameEntry[];
  readonly userWins: number;
  readonly userLosses: number;
  /** Sum of rating_change across user games; 0 when mode='all'. */
  readonly ratingChange: number;
  /** Session-wide game count. In mine mode this is the user's game count. */
  readonly gameCount: number;
  /** Session-wide unique player count. Used by the all-sessions footer. */
  readonly playerCount: number;
}

export interface UseLeagueMatchesTabResult {
  readonly mode: LeagueMatchesMode;
  readonly setMode: (mode: LeagueMatchesMode) => void;
  readonly sessions: readonly SessionGroup[];
  /** Number of the current user's games in the league (My Games badge). */
  readonly myGameCount: number;
  /** Number of games across the whole league (All Games badge). */
  readonly allGameCount: number;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly onRetry: () => void;
}

// ---------------------------------------------------------------------------
// Shared grouping + sorting
// ---------------------------------------------------------------------------

/**
 * Bucket a flat list of games into per-session arrays, preserving the input
 * order within each bucket. Shared by both the 'mine' and 'all' groupers.
 */
function groupBySessionId<T extends { readonly session_id: number }>(
  games: readonly T[],
): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const g of games) {
    const existing = map.get(g.session_id);
    if (existing) {
      existing.push(g);
    } else {
      map.set(g.session_id, [g]);
    }
  }
  return map;
}

function sessionDateSortKey(date: string | null): number {
  return (date != null ? parseCalendarDate(date)?.getTime() : undefined) ??
    Number.NEGATIVE_INFINITY;
}

/** Active sessions first, then newest play date and descending ID. */
function sortSessionsActiveFirstThenNewest(
  groups: readonly SessionGroup[],
): SessionGroup[] {
  return groups
    .map((group) => ({ group, dateKey: sessionDateSortKey(group.session_date) }))
    .sort((a, b) => {
      const aActive = a.group.session_status === 'ACTIVE';
      const bActive = b.group.session_status === 'ACTIVE';
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.dateKey !== b.dateKey) return a.dateKey > b.dateKey ? -1 : 1;
      return b.group.session_id - a.group.session_id;
    })
    .map(({ group }) => group);
}

// ---------------------------------------------------------------------------
// 'mine' mode grouping
// ---------------------------------------------------------------------------

function deriveStatusFromMyGames(
  games: readonly GameHistoryEntry[],
): MineSessionStatus {
  // The /me/games endpoint only exposes session_submitted (boolean), which the
  // backend sets true for every non-ACTIVE session (see my_games_service.py).
  // So any game still flagged not-submitted means the whole session is live.
  return games.some((g) => !g.session_submitted) ? 'ACTIVE' : 'SUBMITTED';
}

function groupMyGamesBySessions(
  games: readonly GameHistoryEntry[],
): SessionGroup[] {
  const groups: SessionGroup[] = Array.from(
    groupBySessionId(games).entries(),
  ).map(([sessionId, sessionGames]) => {
    const userWins = sessionGames.filter((g) => g.result === 'W').length;
    const userLosses = sessionGames.filter((g) => g.result === 'L').length;
    const ratingChange = sessionGames.reduce(
      (acc, g) => acc + (g.rating_change ?? 0),
      0,
    );
    return {
      session_id: sessionId,
      session_date: sessionGames[0]?.session_date ?? null,
      session_status: deriveStatusFromMyGames(sessionGames),
      mode: 'mine' as const,
      myGames: sessionGames,
      allGames: [],
      userWins,
      userLosses,
      ratingChange,
      gameCount: sessionGames.length,
      playerCount: 0,
    };
  });

  return sortSessionsActiveFirstThenNewest(groups);
}

// ---------------------------------------------------------------------------
// 'all' mode grouping
// ---------------------------------------------------------------------------

function groupAllGamesBySessions(
  games: readonly LeagueGameEntry[],
  leagueSessions: readonly LeagueSessionSummary[],
): SessionGroup[] {
  const gamesBySession = groupBySessionId(games);
  const groups: SessionGroup[] = leagueSessions.map((session) => {
    const sessionGames = gamesBySession.get(session.id) ?? [];
    // The session summary can reflect a date edit before the game pages refresh.
    const date = session.date != null && parseCalendarDate(session.date) != null
      ? session.date
      : sessionGames[0]?.session_date ?? null;
    return {
      session_id: session.id,
      session_date: date,
      session_status: session.status ?? 'SUBMITTED',
      mode: 'all',
      myGames: [],
      allGames: sessionGames,
      userWins: 0,
      userLosses: 0,
      ratingChange: 0,
      gameCount: session.game_count,
      playerCount: session.player_count,
    };
  });

  return sortSessionsActiveFirstThenNewest(groups);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Returns sessions for the league Games tab in the selected mode, plus game
 * counts for both modes so the toggle can show "My Games · N" / "All Games · N".
 */
export function useLeagueMatchesTab(
  leagueId: number | string,
): UseLeagueMatchesTabResult {
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const [mode, setMode] = useState<LeagueMatchesMode>('all');

  const myGamesQuery = useQuery({
    queryKey: leagueKeys.myGames(userId, leagueId),
    queryFn: async () => {
      const response = await api.getMyGames({ league_id: Number(leagueId) });
      return response.games;
    },
    enabled: userId > 0,
  });

  // All Games is the default; pause paginated history when viewing My Games.
  const allModeEnabled = userId > 0 && mode === 'all';
  const leagueSessionsQuery = useQuery(
    leagueQueries.sessions(userId, leagueId, allModeEnabled),
  );
  const allGamesQuery = useInfiniteQuery(
    leagueQueries.allGames(userId, leagueId, allModeEnabled),
  );
  const hasNextAllGamesPage = allGamesQuery.hasNextPage;
  const isFetchingNextAllGamesPage = allGamesQuery.isFetchingNextPage;
  const nextPageFailed = allGamesQuery.isFetchNextPageError;
  const fetchNextAllGamesPage = allGamesQuery.fetchNextPage;

  // The UI promises a complete session history. Continue through the
  // league-games pages before revealing the cards so no session is truncated.
  useEffect(() => {
    if (
      allModeEnabled &&
      hasNextAllGamesPage &&
      !isFetchingNextAllGamesPage &&
      !nextPageFailed
    ) {
      void fetchNextAllGamesPage();
    }
  }, [
    allModeEnabled,
    fetchNextAllGamesPage,
    hasNextAllGamesPage,
    isFetchingNextAllGamesPage,
    nextPageFailed,
  ]);

  const mineGroups = useMemo(
    () => (myGamesQuery.data != null ? groupMyGamesBySessions(myGamesQuery.data) : []),
    [myGamesQuery.data],
  );
  const allGroups = useMemo(
    () =>
      allGamesQuery.data != null && leagueSessionsQuery.data != null
        ? groupAllGamesBySessions(
            allGamesQuery.data.pages.flatMap((page) => page.games),
            leagueSessionsQuery.data,
          )
        : [],
    [allGamesQuery.data, leagueSessionsQuery.data],
  );

  const sessions = mode === 'mine' ? mineGroups : allGroups;
  const myGameCount = myGamesQuery.data?.length ?? 0;
  const allGameCount = allGamesQuery.data?.pages[0]?.total ?? 0;

  // Loading: the active query is the one that gates the UI.
  const isLoading =
    mode === 'mine'
      ? myGamesQuery.isLoading
      : allGamesQuery.isLoading ||
        leagueSessionsQuery.isLoading ||
        (allGamesQuery.hasNextPage && !nextPageFailed) ||
        allGamesQuery.isFetchingNextPage;
  const isError =
    mode === 'mine'
      ? shouldShowQueryError(myGamesQuery)
      : shouldShowQueryError(allGamesQuery) || shouldShowQueryError(leagueSessionsQuery) || nextPageFailed;

  return {
    mode,
    setMode,
    sessions,
    myGameCount,
    allGameCount,
    isLoading,
    isError,
    onRetry: () => {
      if (mode === 'mine') void myGamesQuery.refetch();
      else {
        void leagueSessionsQuery.refetch();
        if (nextPageFailed) void fetchNextAllGamesPage();
        else void allGamesQuery.refetch();
      }
    },
  };
}
