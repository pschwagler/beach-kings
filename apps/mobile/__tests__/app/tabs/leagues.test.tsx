/**
 * Behavior tests for the Leagues tab screen.
 *
 * Tests what the user sees across all states:
 *   - loading skeleton
 *   - populated league cards
 *   - empty state with actionable CTA
 *   - error state with retry
 *   - navigation on league card tap
 *   - pull-to-refresh triggers refetch
 */

import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock('@/utils/haptics', () => ({
  hapticLight: jest.fn().mockResolvedValue(undefined),
  hapticMedium: jest.fn().mockResolvedValue(undefined),
  hapticHeavy: jest.fn().mockResolvedValue(undefined),
  hapticSuccess: jest.fn().mockResolvedValue(undefined),
  hapticError: jest.fn().mockResolvedValue(undefined),
}));

const mockPush = jest.fn();

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 7 }, isAuthenticated: true }),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

// ---------------------------------------------------------------------------
// API mock
// ---------------------------------------------------------------------------

const mockGetUserLeagues = jest.fn();
const mockGetPictureThumbnails = jest.fn();
const mockGetCurrentUserPlayer = jest.fn();
const mockGetReceivedLeagueInvites = jest.fn();
const mockAcceptLeagueInvite = jest.fn();
const mockDeclineLeagueInvite = jest.fn();

jest.mock('@/lib/api', () => ({
  api: {
    getLeaguePictureThumbnails: (...args: unknown[]) => mockGetPictureThumbnails(...args),
    getUserLeagues: (...args: unknown[]) => mockGetUserLeagues(...args),
    getCurrentUserPlayer: (...args: unknown[]) =>
      mockGetCurrentUserPlayer(...args),
    getReceivedLeagueInvites: (...args: unknown[]) =>
      mockGetReceivedLeagueInvites(...args),
    acceptLeagueInvite: (...args: unknown[]) =>
      mockAcceptLeagueInvite(...args),
    declineLeagueInvite: (...args: unknown[]) =>
      mockDeclineLeagueInvite(...args),
  },
}));

// React Query — real cache with short retry=0 so failures are instant
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });
}

function renderWithQuery(ui: React.ReactElement) {
  const client = makeQueryClient();
  const rendered = render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
  return { ...rendered, client };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PLAYER_FIXTURE = {
  id: 1,
  name: 'Test Player',
  first_name: 'Test',
  last_name: 'Player',
  wins: 34,
  losses: 13,
  current_rating: 1520,
};

const LEAGUE_FIXTURE = {
  id: 101,
  name: 'QBK Open Men - Mornings',
  location_name: 'Queens, NY',
  member_count: 27,
  games_played: 47,
  last_game_date: '2026-11-21',
  current_season: { name: 'Spring 2025', is_active: true },
  standings: [
    {
      player_id: 1,
      name: 'Test Player',
      elo: 1600,
      points: 120,
      games: 47,
      wins: 34,
      losses: 13,
      win_rate: 0.72,
      avg_pt_diff: 3.5,
      season_rank: 1,
    },
  ],
};

const SECOND_LEAGUE_FIXTURE = {
  id: 202,
  name: 'NYC Fun League',
  location_name: 'New York City Metro',
  member_count: 2,
  games_played: 12,
  current_season: { name: 'Spring 2025', is_active: true },
  standings: [
    {
      player_id: 1,
      name: 'Test Player',
      elo: 1520,
      points: 40,
      games: 12,
      wins: 8,
      losses: 4,
      win_rate: 0.67,
      avg_pt_diff: 2.0,
      season_rank: 3,
    },
  ],
};

const INVITE_FIXTURES = [1, 2, 3, 4].map((id) => ({
  id,
  league_id: 300 + id,
  league_name: `Invited League ${id}`,
  player_id: 1,
  display_name: 'League Organizer',
  initials: `L${id}`,
  invited_at: `2026-08-0${10 - id}T12:00:00Z`,
  status: 'pending' as const,
}));

// ---------------------------------------------------------------------------
// Import screen AFTER mocks are configured
// ---------------------------------------------------------------------------

import LeaguesScreen from '../../../app/(tabs)/leagues';
import { leagueKeys } from '@/features/leagues';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('LeaguesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: instant resolution
    mockGetCurrentUserPlayer.mockResolvedValue(PLAYER_FIXTURE);
    mockGetUserLeagues.mockResolvedValue([LEAGUE_FIXTURE]);
    mockGetPictureThumbnails.mockResolvedValue({});
    mockGetReceivedLeagueInvites.mockResolvedValue([]);
    mockAcceptLeagueInvite.mockResolvedValue({ status: 'accepted' });
    mockDeclineLeagueInvite.mockResolvedValue({ status: 'declined' });
  });

  // ---- Loading state -------------------------------------------------------

  it('shows skeleton while data is loading', async () => {
    // Delay resolution so we can catch the loading state
    mockGetUserLeagues.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([LEAGUE_FIXTURE]), 200);
        }),
    );
    mockGetCurrentUserPlayer.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(PLAYER_FIXTURE), 200);
        }),
    );

    const { getByTestId } = renderWithQuery(<LeaguesScreen />);
    expect(getByTestId('leagues-skeleton')).toBeTruthy();
  });

  // ---- Loaded state --------------------------------------------------------

  it('shows league cards after data loads', async () => {
    const { getByTestId, getByText } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('league-card-101')).toBeTruthy();
    });

    expect(getByText('QBK Open Men - Mornings')).toBeTruthy();
  });

  it('shows uploaded thumbnails and falls back for leagues without them', async () => {
    mockGetUserLeagues.mockResolvedValue([LEAGUE_FIXTURE, SECOND_LEAGUE_FIXTURE]);
    mockGetPictureThumbnails.mockResolvedValue({
      101: { data_uri: 'data:image/jpeg;base64,Zml4dHVyZQ==', revision: 'one' },
    });
    const ui = renderWithQuery(<LeaguesScreen />);
    await waitFor(() => expect(ui.getByTestId('league-avatar-photo-101', { includeHiddenElements: true })).toBeTruthy());
    expect(ui.getByTestId('league-avatar-fallback-202', { includeHiddenElements: true })).toBeTruthy();
    expect(mockGetPictureThumbnails).toHaveBeenCalledTimes(1);
    expect(mockGetPictureThumbnails).toHaveBeenCalledWith([101, 202], { signal: expect.any(AbortSignal) });
  });

  it('shows W-L record and win rate for the user in each league', async () => {
    const { getByText } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByText('34-13')).toBeTruthy();
      expect(getByText('72%')).toBeTruthy();
    });
  });

  it('shows the latest game date and omits the League and rank badges', async () => {
    const { getByText, queryByText } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByText('Last game Nov 21, 2026')).toBeTruthy();
      expect(queryByText('1st Ranked')).toBeNull();
      expect(queryByText('League')).toBeNull();
    });
  });

  it('renders a card for each active league', async () => {
    mockGetUserLeagues.mockResolvedValue([
      LEAGUE_FIXTURE,
      SECOND_LEAGUE_FIXTURE,
    ]);

    const { getByTestId, queryByRole } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('league-card-101')).toBeTruthy();
      expect(getByTestId('league-card-202')).toBeTruthy();
    });
    expect(queryByRole('button', { name: 'Archived leagues' })).toBeNull();
  });

  it('keeps archived leagues collapsed until the disclosure is opened', async () => {
    mockGetUserLeagues.mockResolvedValue([
      LEAGUE_FIXTURE,
      { ...SECOND_LEAGUE_FIXTURE, is_archived: true },
    ]);
    const ui = renderWithQuery(<LeaguesScreen />);

    const archiveToggle = await ui.findByRole('button', { name: 'Archived leagues' });
    expect(archiveToggle.props.accessibilityState.expanded).toBe(false);
    expect(ui.getByTestId('league-card-101')).toBeTruthy();
    expect(ui.queryByTestId('league-card-202')).toBeNull();

    fireEvent.press(archiveToggle);
    const expandedToggle = ui.getByRole('button', { name: 'Archived leagues' });
    expect(expandedToggle.props.accessibilityState.expanded).toBe(true);
    expect(ui.getByText(SECOND_LEAGUE_FIXTURE.name).props.className).toContain('text-muted');
    fireEvent.press(ui.getByTestId('league-card-202'));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/league/202');

    fireEvent.press(expandedToggle);
    expect(ui.queryByTestId('league-card-202')).toBeNull();
  });

  it('offers the archive disclosure when all leagues are archived', async () => {
    mockGetUserLeagues.mockResolvedValue([{ ...LEAGUE_FIXTURE, is_archived: true }]);
    const ui = renderWithQuery(<LeaguesScreen />);
    fireEvent.press(await ui.findByRole('button', { name: 'Archived leagues' }));
    expect(ui.getByTestId('league-card-101')).toBeTruthy();
  });

  it('shows the "Join Another League" CTA below the league list when populated', async () => {
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('league-card-101')).toBeTruthy();
    });

    expect(getByTestId('join-another-league-cta')).toBeTruthy();
  });

  it('shows at most three pending invitation cards above My Leagues', async () => {
    mockGetReceivedLeagueInvites.mockResolvedValue(INVITE_FIXTURES);

    const { getByTestId, getByText, queryByTestId } = renderWithQuery(
      <LeaguesScreen />,
    );

    await waitFor(() => {
      expect(getByTestId('received-invites-preview')).toBeTruthy();
      expect(getByText('Invitations (4)')).toBeTruthy();
    });
    expect(getByTestId('received-invite-row-1')).toBeTruthy();
    expect(getByTestId('received-invite-row-2')).toBeTruthy();
    expect(getByTestId('received-invite-row-3')).toBeTruthy();
    expect(queryByTestId('received-invite-row-4')).toBeNull();
    expect(getByTestId('league-card-101')).toBeTruthy();
  });

  it('filters non-pending cached invitations from the preview', async () => {
    mockGetReceivedLeagueInvites.mockResolvedValue([
      INVITE_FIXTURES[0],
      { ...INVITE_FIXTURES[1], status: 'declined' },
      { ...INVITE_FIXTURES[2], status: 'accepted' },
    ]);

    const { getByText, queryByText } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => expect(getByText('Invitations (1)')).toBeTruthy());
    expect(queryByText('Invited League 2')).toBeNull();
    expect(queryByText('Invited League 3')).toBeNull();
  });

  it('optimistically removes an invitation from the shared cache while acceptance is pending', async () => {
    const [, remainingInvite] = INVITE_FIXTURES;
    mockGetReceivedLeagueInvites.mockResolvedValue(INVITE_FIXTURES.slice(0, 2));
    let resolveAccept!: (value: { status: string }) => void;
    const pendingAcceptance = new Promise<{ status: string }>((resolve) => {
      resolveAccept = resolve;
    });
    mockAcceptLeagueInvite.mockReturnValue(pendingAcceptance);

    const { client, getByTestId, queryByTestId, getByText } = renderWithQuery(
      <LeaguesScreen />,
    );
    await waitFor(() => expect(getByText('Invitations (2)')).toBeTruthy());

    await act(async () => {
      fireEvent.press(getByTestId('accept-invite-1'));
    });
    // The request starts after onMutate updates the cache. Its unresolved
    // response makes this assertion independent of the server confirmation.
    await waitFor(() => expect(mockAcceptLeagueInvite).toHaveBeenCalledWith(301));
    expect(client.getQueryData(leagueKeys.receivedInvites(7))).toEqual([remainingInvite]);
    await waitFor(() => {
      expect(queryByTestId('received-invite-row-1')).toBeNull();
      expect(getByText('Invitations (1)')).toBeTruthy();
    });

    await act(async () => {
      resolveAccept({ status: 'accepted' });
    });
  });

  it('restores two failed preview actions without changing the capped order', async () => {
    mockGetReceivedLeagueInvites.mockResolvedValue(INVITE_FIXTURES);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    let rejectAccept!: (error: Error) => void;
    let rejectDecline!: (error: Error) => void;
    mockAcceptLeagueInvite.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectAccept = reject;
      }),
    );
    mockDeclineLeagueInvite.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectDecline = reject;
      }),
    );
    const { getByTestId, queryByTestId } = renderWithQuery(<LeaguesScreen />);
    await waitFor(() => expect(getByTestId('received-invite-row-3')).toBeTruthy());

    fireEvent.press(getByTestId('accept-invite-1'));
    fireEvent.press(getByTestId('decline-invite-3'));
    await waitFor(() => {
      expect(mockAcceptLeagueInvite).toHaveBeenCalledWith(301);
      expect(mockDeclineLeagueInvite).toHaveBeenCalledWith(303);
    });

    await act(async () => {
      rejectAccept(new Error('accept failed'));
    });
    await act(async () => {
      rejectDecline(new Error('decline failed'));
    });

    await waitFor(() => {
      expect(getByTestId('received-invite-row-1')).toBeTruthy();
      expect(getByTestId('received-invite-row-2')).toBeTruthy();
      expect(getByTestId('received-invite-row-3')).toBeTruthy();
      expect(queryByTestId('received-invite-row-4')).toBeNull();
    });
  });

  it('keeps invitation failure local while league content remains ready', async () => {
    mockGetReceivedLeagueInvites.mockRejectedValue(new Error('offline'));

    const { getByText, getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByText('Could not load invitations.')).toBeTruthy();
      expect(getByTestId('league-card-101')).toBeTruthy();
    });
  });

  it('retries only the invitation section after a failure', async () => {
    mockGetReceivedLeagueInvites
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(INVITE_FIXTURES.slice(0, 1));

    const { getByLabelText, getByText } = renderWithQuery(<LeaguesScreen />);
    await waitFor(() => expect(getByText('Could not load invitations.')).toBeTruthy());

    fireEvent.press(getByLabelText('Retry loading this section'));

    await waitFor(() => expect(getByText('Invitations (1)')).toBeTruthy());
    expect(mockGetUserLeagues).toHaveBeenCalledTimes(1);
  });

  it('shows the compact invitation row without a zero count', async () => {
    const { getByTestId, queryByText } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => expect(getByTestId('received-invites-link')).toBeTruthy());
    expect(queryByText('Invitations (0)')).toBeNull();
  });

  it('View All navigates to the standalone invitations screen', async () => {
    mockGetReceivedLeagueInvites.mockResolvedValue(INVITE_FIXTURES);
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);
    await waitFor(() => expect(getByTestId('received-invites-view-all')).toBeTruthy());

    fireEvent.press(getByTestId('received-invites-view-all'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/received-invites');
  });

  it('tapping "Join Another League" CTA navigates to find-leagues', async () => {
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('join-another-league-cta')).toBeTruthy();
    });

    fireEvent.press(getByTestId('join-another-league-cta'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/find-leagues');
  });

  // ---- Empty state ---------------------------------------------------------

  it('shows empty state when user has no leagues', async () => {
    mockGetUserLeagues.mockResolvedValue([]);

    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('leagues-empty-state')).toBeTruthy();
    });
  });

  it('empty state has a "Find a League" CTA that navigates to find-leagues', async () => {
    mockGetUserLeagues.mockResolvedValue([]);

    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('find-leagues-cta')).toBeTruthy();
    });

    fireEvent.press(getByTestId('find-leagues-cta'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/find-leagues');
  });

  // ---- Error state ---------------------------------------------------------

  it('shows error state when leagues API fails', async () => {
    mockGetUserLeagues.mockRejectedValue(new Error('Network error'));

    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('leagues-error-state')).toBeTruthy();
    });
  });

  it('retry button refetches data and shows leagues on success', async () => {
    mockGetUserLeagues
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce([LEAGUE_FIXTURE]);

    const { getByTestId, queryByTestId } = renderWithQuery(<LeaguesScreen />);

    // Wait for error state
    await waitFor(() => {
      expect(getByTestId('leagues-error-state')).toBeTruthy();
    });

    // Press retry
    fireEvent.press(getByTestId('retry-btn'));

    // Error state should disappear and league card should appear
    await waitFor(() => {
      expect(queryByTestId('leagues-error-state')).toBeNull();
      expect(getByTestId('league-card-101')).toBeTruthy();
    });
  });

  // ---- Navigation ----------------------------------------------------------

  it('tapping a league card navigates to league detail', async () => {
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('league-card-101')).toBeTruthy();
    });

    fireEvent.press(getByTestId('league-card-101'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/league/101');
  });

  it('tapping Find Leagues action bar button navigates to find-leagues', async () => {
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('find-leagues-btn')).toBeTruthy();
    });

    fireEvent.press(getByTestId('find-leagues-btn'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/find-leagues');
  });

  it('tapping Create League action bar button navigates to create-league', async () => {
    const { getByTestId } = renderWithQuery(<LeaguesScreen />);

    await waitFor(() => {
      expect(getByTestId('create-league-btn')).toBeTruthy();
    });

    fireEvent.press(getByTestId('create-league-btn'));

    expect(mockPush).toHaveBeenCalledWith('/(stack)/create-league');
  });

  // ---- Pull-to-refresh -----------------------------------------------------

  it('accessible refresh triggers API refetch', async () => {
    let resolveRefresh!: (v: unknown[]) => void;
    const refreshPromise = new Promise<unknown[]>((res) => {
      resolveRefresh = res;
    });

    // First call returns immediately; second call (refresh) uses a promise we control
    mockGetUserLeagues
      .mockResolvedValueOnce([LEAGUE_FIXTURE])
      .mockImplementationOnce(() => {
        resolveRefresh([LEAGUE_FIXTURE]);
        return Promise.resolve([LEAGUE_FIXTURE]);
      });

    const { getByTestId, getByLabelText } = renderWithQuery(<LeaguesScreen />);

    // Wait for initial load
    await waitFor(() => {
      expect(getByTestId('league-card-101')).toBeTruthy();
    });

    await act(async () => {
      fireEvent(getByLabelText('Refresh content'), 'accessibilityTap');
      await refreshPromise;
    });

    // API should have been called twice (initial + refresh)
    expect(mockGetUserLeagues).toHaveBeenCalledTimes(2);
  });
});
