/**
 * Behavior tests for the My Stats screen.
 *
 * Covers:
 *   - Loading skeleton while fetching
 *   - Error state on failure, retry works
 *   - Profile header renders name, city, level
 *   - Stats bar renders key numbers
 *   - Trophy row renders when trophies present
 *   - Time chip filter changes trigger refetch
 *   - Stats grid renders stat cards
 *   - Rating chart renders when timeline has 2+ points
 *   - Breakdown table and toggle render
 */

import React from 'react';
import { act, render as renderTestingLibrary, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ThemeProvider from '@/contexts/ThemeContext';
import { statsKeys } from '@/features/stats';

function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

function render(
  ui: React.ReactElement,
  client = makeClient(),
): ReturnType<typeof renderTestingLibrary> {
  return renderTestingLibrary(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ThemeProvider>{children}</ThemeProvider>
      </QueryClientProvider>
    ),
  });
}

jest.mock('nativewind', () => ({
  useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }),
  vars: (values: object) => values,
}));

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockSetParams = jest.fn();
const mockLocalSearchParams = jest.fn();
const useWindowDimensionsSpy = jest.spyOn(require('react-native'), 'useWindowDimensions');

jest.mock('expo-router', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    useFocusEffect: jest.fn(),
    useRouter: () => ({ push: mockPush, back: mockBack, setParams: mockSetParams, replace: jest.fn() }),
    Redirect: ({ href }: { href: string }) => <View testID={`redirect-${href}`} />,
    useLocalSearchParams: () => mockLocalSearchParams(),
    useSegments: () => [],
    Slot: ({ children }: { children?: React.ReactNode }) => <View testID="slot">{children}</View>,
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <View testID={testID ?? 'safe-area-view'}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withRepeat: (v: unknown) => v,
    withTiming: (v: unknown) => v,
    Easing: { inOut: () => ({}), ease: {} },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Svg = ({ children }: { children?: React.ReactNode }) => <View>{children}</View>;
  const Path = () => null;
  const Circle = () => null;
  const Line = () => null;
  const Polygon = () => null;
  const Polyline = () => null;
  const Defs = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  const LinearGradient = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  const Stop = () => null;
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Path,
    Circle,
    Line,
    Polygon,
    Polyline,
    Defs,
    LinearGradient,
    Stop,
  };
});

const mockHapticMedium = jest.fn().mockResolvedValue(undefined);
jest.mock('@/utils/haptics', () => ({
  hapticMedium: () => mockHapticMedium(),
  hapticLight: jest.fn().mockResolvedValue(undefined),
}));

const mockGetMyStats = jest.fn();
const mockGetMyStatsPartnerMatchups = jest.fn();
const mockGetMyStatsPartnerGames = jest.fn();
const mockGetMyStatsSharedHistory = jest.fn();
const mockGetPublicPlayer = jest.fn();
const mockBatchFriendStatus = jest.fn();
const mockGetInteractionCapabilities = jest.fn();

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 7 }, isAuthenticated: true }),
}));

jest.mock('@/lib/api', () => ({
  api: {
    getMyStats: (...args: unknown[]) => mockGetMyStats(...args),
    getMyStatsPartnerMatchups: (...args: unknown[]) => mockGetMyStatsPartnerMatchups(...args),
    getMyStatsPartnerGames: (...args: unknown[]) => mockGetMyStatsPartnerGames(...args),
    getMyStatsSharedHistory: (...args: unknown[]) => mockGetMyStatsSharedHistory(...args),
    getPublicPlayer: (...args: unknown[]) => mockGetPublicPlayer(...args),
    getMutualFriends: jest.fn().mockResolvedValue([]),
    getPlayerLeagues: jest.fn().mockResolvedValue([]),
    batchFriendStatus: (...args: unknown[]) => mockBatchFriendStatus(...args),
    getInteractionCapabilities: (...args: unknown[]) => mockGetInteractionCapabilities(...args),
  },
}));

jest.mock('@/components/ui/icons', () => {
  const React = require('react');
  const { View } = require('react-native');
  const makeIcon = (name: string) => (_props: unknown) => <View testID={`icon-${name}`} />;
  return {
    ChevronRightIcon: makeIcon('ChevronRightIcon'),
    ChevronLeftIcon: makeIcon('ChevronLeftIcon'),
    ArrowLeftIcon: makeIcon('ArrowLeftIcon'),
    UsersIcon: makeIcon('UsersIcon'),
  };
});

// ---------------------------------------------------------------------------
// Module under test
// ---------------------------------------------------------------------------

import MyStatsScreen from '../../../../app/(stack)/my-stats';
import PartnerMatchupsRoute from '../../../../app/(stack)/my-stats/partner/[id]';
import SharedStatsRoute from '../../../../app/(stack)/my-stats/shared/[id]';
import PartnerMatchupGamesRoute from '../../../../app/(stack)/my-stats/partner/[id]/games';

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

const MOCK_STATS = {
  player_name: 'Patrick Schwagler',
  player_city: 'New York, NY',
  player_level: 'Open',
  overall: {
    wins: 66,
    losses: 28,
    games_played: 94,
    rating: 1438,
    peak_rating: 1462,
    win_rate: 70.2,
    current_streak: 9,
    avg_point_diff: 2.7,
  },
  trophies: [
    {
      league_id: 1,
      league_name: 'QBK Open Men',
      season_name: 'Season 3',
      place: 2,
    },
  ],
  partners: [
    {
      player_id: 10,
      display_name: 'C. Gulla',
      full_name: 'Caroline Gulla',
      initials: 'CG',
      games_played: 34,
      wins: 28,
      losses: 6,
      win_rate: 82,
    },
  ],
  opponents: [
    {
      player_id: 20,
      display_name: 'J. Drabos',
      full_name: 'Jordan Drabos',
      initials: 'JD',
      games_played: 12,
      wins: 7,
      losses: 5,
      win_rate: 58,
    },
  ],
  elo_timeline: [
    { date: '2026-01-01', rating: 1400 },
    { date: '2026-03-19', rating: 1438 },
  ],
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  mockLocalSearchParams.mockReturnValue({});
  useWindowDimensionsSpy.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
  mockGetMyStats.mockResolvedValue(MOCK_STATS);
});

// ---------------------------------------------------------------------------
// Loading state
// ---------------------------------------------------------------------------

describe('MyStatsScreen — loading state', () => {
  it('renders stats loading skeleton while data is fetching', async () => {
    mockGetMyStats.mockReturnValue(new Promise(() => {}));
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('stats-loading')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Error state
// ---------------------------------------------------------------------------

describe('MyStatsScreen — error state', () => {
  it('renders error state when fetch fails', async () => {
    mockGetMyStats.mockRejectedValue(new Error('Network error'));
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('stats-error-state')).toBeTruthy();
    });
  });

  it('renders retry button in error state', async () => {
    mockGetMyStats.mockRejectedValue(new Error('Network error'));
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('stats-retry-btn')).toBeTruthy();
    });
  });

  it('calls api again when retry is pressed', async () => {
    mockGetMyStats.mockRejectedValueOnce(new Error('fail'));
    mockGetMyStats.mockResolvedValue(MOCK_STATS);
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('stats-retry-btn')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('stats-retry-btn'));
    await waitFor(() => {
      expect(mockGetMyStats).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps shared cached stats visible after a failed refresh', async () => {
    const client = makeClient();
    render(<MyStatsScreen />, client);
    await screen.findByText('Patrick Schwagler');

    mockGetMyStats.mockRejectedValue(new Error('offline'));
    await client.invalidateQueries({ queryKey: statsKeys.my(7) });

    await screen.findByText('Your stats may be out of date.');
    expect(screen.getByText('Patrick Schwagler')).toBeTruthy();
    expect(screen.queryByTestId('stats-error-state')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Profile header
// ---------------------------------------------------------------------------

describe('MyStatsScreen — profile header', () => {
  it('renders player name', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Patrick Schwagler')).toBeTruthy();
    });
  });

  it('renders player city', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByText('New York, NY')).toBeTruthy();
    });
  });

  it('renders player level badge', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Open')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Stats bar
// ---------------------------------------------------------------------------

describe('MyStatsScreen — stats bar', () => {
  it('renders games played count', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      // Value may appear in both the stats bar and the stats grid
      expect(screen.getAllByText('94').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders current rating', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      // Value may appear in both the stats bar and the stats grid
      expect(screen.getAllByText('1438').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders win-loss record', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      // Value may appear in both the stats bar and the stats grid
      expect(screen.getAllByText('66-28').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('uses the canonical unavailable win rate when no games have been played', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      overall: {
        ...MOCK_STATS.overall,
        wins: 0,
        losses: 0,
        games_played: 0,
        win_rate: 0,
      },
    });

    render(<MyStatsScreen />);

    await waitFor(() => {
      // The stats bar and overview grid share the same formatter contract.
      expect(screen.getAllByText('--')).toHaveLength(2);
    });
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText('0.0%')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Trophy row
// ---------------------------------------------------------------------------

describe('MyStatsScreen — trophies', () => {
  it('renders trophy row when trophies are present', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('trophy-row')).toHaveProp('role', 'list');
      expect(screen.getByRole('listitem')).toHaveProp(
        'accessibilityLabel',
        '2nd place, QBK Open Men, Season 3',
      );
      expect(screen.getByRole('listitem')).toHaveAccessibilityValue({ text: '1 of 1' });
    });
  });

  it('keeps free scrolling and exposes a trailing cue when trophies overflow', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      trophies: [
        ...MOCK_STATS.trophies,
        { league_id: 2, league_name: 'Brooklyn Beach', season_name: 'Summer', place: 1 },
      ],
    });
    render(<MyStatsScreen />);

    const row = await screen.findByTestId('trophy-row');
    fireEvent(row, 'layout', {
      nativeEvent: { layout: { height: 80, width: 160, x: 0, y: 0 } },
    });
    fireEvent(row, 'contentSizeChange', 260, 80);

    expect(row).toHaveProp('horizontal', true);
    expect(row).toHaveProp('accessibilityHint', 'Swipe left or right to see more trophies');
    expect(screen.getByTestId('horizontal-overflow-forward', {
      includeHiddenElements: true,
    })).toBeTruthy();
  });

  it('does not render trophy row when no trophies', async () => {
    mockGetMyStats.mockResolvedValue({ ...MOCK_STATS, trophies: [] });
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.queryByTestId('trophy-row')).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// Time filter chips
// ---------------------------------------------------------------------------

describe('MyStatsScreen — time chips', () => {
  it('renders time filter chips', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('time-chip-all')).toBeTruthy();
      expect(screen.getByTestId('time-chip-30d')).toBeTruthy();
      expect(screen.getByTestId('time-chip-90d')).toBeTruthy();
      expect(screen.getByTestId('time-chip-1y')).toBeTruthy();
    });
  });

  it('exposes the selected time range to assistive technology', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('time-chip-all').props.accessibilityState).toEqual(
        expect.objectContaining({ selected: true }),
      );
    });
  });

  it('triggers a stats refetch when a time chip is pressed', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('time-chip-30d')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('time-chip-30d'));
    await waitFor(() => {
      expect(mockGetMyStats).toHaveBeenCalledTimes(2);
    });
  });
});

// ---------------------------------------------------------------------------
// Stats grid
// ---------------------------------------------------------------------------

describe('MyStatsScreen — stats grid', () => {
  it('renders the stats grid', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('stats-grid')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Rating chart
// ---------------------------------------------------------------------------

describe('MyStatsScreen — rating chart', () => {
  it('renders the rating chart when elo_timeline has 2+ points', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('rating-chart')).toBeTruthy();
    });
  });

  it('keeps an explicit rating-history empty state with no timeline points', async () => {
    mockGetMyStats.mockResolvedValue({ ...MOCK_STATS, elo_timeline: [] });
    render(<MyStatsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('rating-chart')).toBeTruthy();
      expect(screen.getByText('Play more games to see your rating trend.')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Breakdown table
// ---------------------------------------------------------------------------

describe('MyStatsScreen — breakdown table', () => {
  it('renders the breakdown table', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('breakdown-table')).toBeTruthy();
    });
  });

  it('renders partner rows by default', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Caroline Gulla')).toBeTruthy();
      expect(screen.queryByText('C. Gulla')).toBeNull();
    });
  });

  it('switches to opponents tab when Opponents toggle is pressed', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('toggle-opponents')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('toggle-opponents'));
    await waitFor(() => {
      expect(screen.getByText('Jordan Drabos')).toBeTruthy();
      expect(screen.queryByText('Caroline Gulla')).toBeNull();
    });

    fireEvent.press(screen.getByTestId('toggle-partners'));
    expect(screen.getByText('Caroline Gulla')).toBeTruthy();
    expect(screen.queryByText('Jordan Drabos')).toBeNull();
  });

  it('exposes an unambiguous selected tab state and updates it on switch', async () => {
    render(<MyStatsScreen />);
    await waitFor(() => expect(screen.getByTestId('toggle-partners')).toBeTruthy());
    const partners = screen.getByTestId('toggle-partners');
    const opponents = screen.getByTestId('toggle-opponents');
    expect(partners).toHaveAccessibilityState({ selected: true });
    expect(opponents).toHaveAccessibilityState({ selected: false });
    expect(partners.props.style.backgroundColor).not.toBe(
      opponents.props.style.backgroundColor,
    );

    fireEvent.press(opponents);

    expect(screen.getByTestId('toggle-partners')).toHaveAccessibilityState({
      selected: false,
    });
    expect(screen.getByTestId('toggle-opponents')).toHaveAccessibilityState({
      selected: true,
    });
  });

  it('falls back to display_name when full_name is unavailable', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      partners: [{ ...MOCK_STATS.partners[0], full_name: ' ' }],
    });
    render(<MyStatsScreen />);

    await waitFor(() => expect(screen.getByText('C. Gulla')).toBeTruthy());
  });

  it('uses a deterministic player fallback when both names are blank', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      partners: [
        { ...MOCK_STATS.partners[0], full_name: null, display_name: ' ' },
      ],
    });
    render(<MyStatsScreen />);

    await waitFor(() => expect(screen.getByText('Player 10')).toBeTruthy());
  });

  it('truncates long full names predictably without moving stat columns', async () => {
    const longName = 'Alexandria Cassandra Montgomery-Smith the Third';
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      partners: [{ ...MOCK_STATS.partners[0], full_name: longName }],
    });
    render(<MyStatsScreen />);

    const name = await screen.findByTestId('breakdown-name-10');
    expect(name).toHaveTextContent(longName);
    expect(name).toHaveProp('numberOfLines', 1);
    expect(name).toHaveProp('ellipsizeMode', 'tail');
    expect(screen.getByText('34')).toBeTruthy();
    expect(screen.getByText('28-6')).toBeTruthy();
    expect(screen.getByText('82%')).toBeTruthy();
  });

  it('sorts both directions and retains independent partner and opponent filters', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      partners: [
        ...MOCK_STATS.partners,
        {
          player_id: 11,
          display_name: 'Á. Diaz',
          full_name: 'Álex Diaz',
          initials: 'AD',
          games_played: 2,
          wins: 2,
          losses: 0,
          win_rate: 100,
        },
      ],
      opponents: [
        ...MOCK_STATS.opponents,
        {
          player_id: 21,
          display_name: 'E. Tide',
          full_name: 'Elliot Tide',
          initials: 'ET',
          games_played: 4,
          wins: 4,
          losses: 0,
          win_rate: 100,
        },
      ],
    });
    render(<MyStatsScreen />);
    await screen.findByText('Caroline Gulla');
    const playerRows = () => screen.getAllByTestId(/^breakdown-row-/).map((row) => row.props.testID);
    expect(playerRows()).toEqual(['breakdown-row-10', 'breakdown-row-11']);

    fireEvent.press(screen.getByRole('button', { name: 'Sort by Win percentage' }));
    expect(playerRows()).toEqual(['breakdown-row-11', 'breakdown-row-10']);
    fireEvent.press(screen.getByRole('button', { name: 'Sort by Win percentage' }));
    expect(playerRows()).toEqual(['breakdown-row-10', 'breakdown-row-11']);

    fireEvent.changeText(screen.getByPlaceholderText('Search partners'), 'alex');
    expect(playerRows()).toEqual(['breakdown-row-11']);
    fireEvent.press(screen.getByTestId('breakdown-minimum-5'));
    expect(screen.getByText('No players match these filters.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('toggle-opponents'));
    expect(playerRows()).toEqual(['breakdown-row-20', 'breakdown-row-21']);
    fireEvent.press(screen.getByRole('button', { name: 'Sort by Name' }));
    expect(playerRows()).toEqual(['breakdown-row-21', 'breakdown-row-20']);
    fireEvent.changeText(screen.getByPlaceholderText('Search opponents'), 'absent');
    expect(screen.getByText('No players match these filters.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('toggle-partners'));
    expect(screen.getByPlaceholderText('Search partners')).toHaveProp('value', 'alex');
    fireEvent.press(screen.getByTestId('breakdown-minimum-0'));
    expect(playerRows()).toEqual(['breakdown-row-11']);

    fireEvent.press(screen.getByTestId('time-chip-30d'));
    const search = await screen.findByPlaceholderText('Search partners');
    expect(search).toHaveProp('value', 'alex');
    expect(playerRows()).toEqual(['breakdown-row-11']);
  });

  it.each([
    ['partner', '10'], ['opponent', '20'],
  ])('opens %s stats at All time and leaves the breakdown range selected', async (relationship, id) => {
    render(<MyStatsScreen />);
    fireEvent.press(await screen.findByTestId('time-chip-90d'));
    if (relationship === 'opponent') fireEvent.press(await screen.findByTestId('toggle-opponents'));
    fireEvent.press(await screen.findByTestId(`breakdown-row-${id}`));
    expect(mockPush).toHaveBeenCalledWith(`/(stack)/my-stats/shared/${id}?relationship=${relationship}`);
    expect(screen.getByTestId('time-chip-90d')).toHaveAccessibilityState({ selected: true });
  });

  it('shows ties separately in the relationship breakdown when present', async () => {
    mockGetMyStats.mockResolvedValue({
      ...MOCK_STATS,
      partners: [{ ...MOCK_STATS.partners[0], wins: 2, losses: 1, ties: 1, games_played: 4, win_rate: 50 }],
    });
    render(<MyStatsScreen />);
    expect(await screen.findByText('2-1-1')).toBeTruthy();
    expect(screen.getByText('W-L-T')).toBeTruthy();
    expect(screen.getByTestId('breakdown-row-10')).toHaveProp(
      'accessibilityLabel',
      'Caroline Gulla, 4 games, 2 wins, 1 loss, 1 tie, 50% win rate',
    );
  });
});

describe('Shared stats', () => {
  const player = { player_id: 10, name: 'River Rally' };
  const teammate = { player_id: 11, name: 'Cove Volley' };
  const history = {
    player,
    record: { wins: 1, losses: 1, ties: 0, games_played: 2, win_rate: 50 },
    has_hidden_games: true,
    games: [{
      id: 32, session_date: '2026-11-25', my_score: 18, opponent_score: 21, result: 'L',
      opponents: [player], teammate,
    }],
    next_cursor: null,
  };
  const emptyHistory = {
    ...history,
    record: { wins: 0, losses: 0, ties: 0, games_played: 0, win_rate: 0 },
    has_hidden_games: false,
    games: [],
  };

  beforeEach(() => {
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '30', leagueId: '2', relationship: 'opponent' });
    mockGetMyStatsSharedHistory.mockReset().mockResolvedValue(history);
    mockGetPublicPlayer.mockResolvedValue({ id: 10, is_placeholder: false, game_history_visible: false });
    mockBatchFriendStatus.mockResolvedValue({ relationships: { 10: { status: 'none', request_id: null } } });
    mockGetInteractionCapabilities.mockResolvedValue({
      capabilities: { 10: { actions: { friend_request: true, direct_message: true } } },
    });
  });

  it('shows scoped opponent stats and opens the profile from the player identity', async () => {
    render(<SharedStatsRoute />);
    expect(await screen.findByRole('header', { name: 'You vs River Rally' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Past 30 days' })).toHaveAccessibilityState({ selected: true });
    expect(screen.getByText('1W · 1L')).toBeTruthy();
    expect(screen.getByText('18-21')).toBeTruthy();
    expect(screen.getByText('You & Cove Volley')).toBeTruthy();
    expect(screen.getByText(/their details are unavailable/)).toBeTruthy();
    expect(mockGetMyStatsSharedHistory).toHaveBeenCalledWith('opponent', 10, {
      league_id: 2, days: 30, before_date: undefined, before_id: undefined,
    }, expect.anything());
    fireEvent.press(await screen.findByRole('button', { name: 'View River Rally’s profile' }));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/player/10');
    expect(screen.queryByRole('button', { name: 'Add Friend' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Explore Matchups' })).toBeNull();
  });

  it('uses the intentionally linked custom range until the user selects a preset', async () => {
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '12', leagueId: '2', relationship: 'opponent' });
    render(<SharedStatsRoute />);
    expect(await screen.findByText('Past 12 days')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All time' })).toHaveAccessibilityState({ selected: false });
    expect(mockGetMyStatsSharedHistory).toHaveBeenCalledWith('opponent', 10, expect.objectContaining({ days: 12 }), expect.anything());
    fireEvent.press(screen.getByRole('tab', { name: 'All time' }));
    expect(mockSetParams).toHaveBeenCalledWith({ days: undefined });
  });

  it('uses All time for an out-of-bounds link rather than sending an invalid query', async () => {
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '3651', relationship: 'opponent' });
    render(<SharedStatsRoute />);
    expect(await screen.findByText('18-21')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All time' })).toHaveAccessibilityState({ selected: true });
    expect(mockGetMyStatsSharedHistory).toHaveBeenCalledWith('opponent', 10, expect.objectContaining({ days: null }), expect.anything());
  });

  it.each(['partner', 'opponent'])('switches %s stats across ranges and retains the picker in an empty range', async (relationship) => {
    mockLocalSearchParams.mockReturnValue({ id: '10', leagueId: '2', relationship });
    mockGetMyStatsSharedHistory.mockImplementation(async (_relationship, _playerId, filters) => {
      if (filters.days === 90) return emptyHistory;
      if (filters.days === 30) return history;
      return {
        ...history,
        record: { wins: 2, losses: 1, ties: 0, games_played: 3, win_rate: 66.7 },
        has_hidden_games: false,
        games: [{ ...history.games[0], my_score: 21, opponent_score: 9, result: 'W' }],
      };
    });

    const { rerender } = render(<SharedStatsRoute />);
    expect(await screen.findByText('21-9')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All time' })).toHaveAccessibilityState({ selected: true });

    fireEvent.press(screen.getByRole('tab', { name: 'Past 90 days' }));
    expect(mockSetParams).toHaveBeenCalledWith({ days: '90' });
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '90', leagueId: '2', relationship });
    rerender(<SharedStatsRoute />);
    expect(await screen.findByText('No shared games')).toBeTruthy();
    expect(screen.queryByText('21-9')).toBeNull();

    fireEvent.press(screen.getByRole('tab', { name: 'Past 30 days' }));
    expect(mockSetParams).toHaveBeenCalledWith({ days: '30' });
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '30', leagueId: '2', relationship });
    rerender(<SharedStatsRoute />);
    expect(await screen.findByText('18-21')).toBeTruthy();
    expect(screen.queryByText('21-9')).toBeNull();
    expect(screen.getByText('1W · 1L')).toBeTruthy();
    expect(mockGetMyStatsSharedHistory).toHaveBeenLastCalledWith(
      relationship, 10, expect.objectContaining({ days: 30, league_id: 2 }), expect.anything(),
    );

    if (relationship === 'partner') {
      fireEvent.press(screen.getByRole('button', { name: 'Explore Matchups' }));
      expect(mockPush).toHaveBeenCalledWith('/(stack)/my-stats/partner/10?days=30&leagueId=2');
    }
    fireEvent.press(screen.getByRole('tab', { name: 'Past year' }));
    expect(mockSetParams).toHaveBeenCalledWith({ days: '365' });
  });

  it('shows aggregate results when all individual game details in a range are restricted', async () => {
    mockGetMyStatsSharedHistory.mockResolvedValue({ ...history, games: [] });
    render(<SharedStatsRoute />);
    expect(await screen.findByText('No game details available')).toBeTruthy();
    expect(screen.getByText('1W · 1L')).toBeTruthy();
    expect(screen.getByText(/their details are unavailable/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Past 30 days' })).toHaveAccessibilityState({ selected: true });
  });

  it('keeps the eligible profile reachable in an empty range', async () => {
    mockGetMyStatsSharedHistory.mockResolvedValue(emptyHistory);
    mockGetPublicPlayer.mockResolvedValue({ id: 10, full_name: 'River Rally' });
    render(<SharedStatsRoute />);
    expect(await screen.findByText('No shared games')).toBeTruthy();
    fireEvent.press(await screen.findByRole('button', { name: 'View River Rally’s profile' }));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/player/10');
    expect(screen.queryByText('1W · 1L')).toBeNull();
  });

  it('refreshes an empty range and renders newly available results in that scope', async () => {
    mockGetMyStatsSharedHistory.mockResolvedValueOnce(emptyHistory).mockResolvedValueOnce(history);
    render(<SharedStatsRoute />);
    expect(await screen.findByText('No shared games')).toBeTruthy();
    await act(async () => fireEvent(screen.getByLabelText('Refresh shared stats and games'), 'accessibilityTap'));
    expect(await screen.findByText('18-21')).toBeTruthy();
    expect(mockGetMyStatsSharedHistory).toHaveBeenLastCalledWith(
      'opponent', 10, expect.objectContaining({ days: 30, league_id: 2, before_id: undefined }), expect.anything(),
    );
  });

  it('retains loaded history when a refresh fails before receiving any changed visibility', async () => {
    const cursor = { id: 32, session_date: '2026-11-25' };
    mockGetMyStatsSharedHistory
      .mockResolvedValueOnce({ ...history, next_cursor: cursor })
      .mockResolvedValueOnce({ ...history, games: [{ ...history.games[0], id: 31, my_score: 21, opponent_score: 8 }] })
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    const client = makeClient();
    render(<SharedStatsRoute />, client);
    expect(await screen.findByText('18-21')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));
    expect(await screen.findByText('21-8')).toBeTruthy();
    await act(async () => {
      await client.refetchQueries({ queryKey: statsKeys.sharedHistory(7, 'opponent', 10, { days: 30, league_id: 2 }) });
    });
    expect(screen.getByText('18-21')).toBeVisible();
    expect(screen.getByText('21-8')).toBeVisible();
  });

  it('keeps the known active player name plain when the all-time range is empty and the profile is unavailable', async () => {
    mockLocalSearchParams.mockReturnValue({ id: '10', relationship: 'partner' });
    mockGetMyStatsSharedHistory.mockResolvedValue(emptyHistory);
    mockGetPublicPlayer.mockRejectedValue({ response: { status: 404 } });
    render(<SharedStatsRoute />);
    expect(await screen.findByRole('header', { name: 'You and River Rally' })).toBeTruthy();
    expect(screen.getByText(/All time shows ranked games/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View River Rally’s profile' })).toBeNull();
  });

  it('does not look up a profile when the scoped history does not identify an active peer', async () => {
    mockGetMyStatsSharedHistory.mockResolvedValue(null);
    render(<SharedStatsRoute />);
    expect(await screen.findByText('No shared games')).toBeTruthy();
    expect(mockGetPublicPlayer).not.toHaveBeenCalled();
    expect(screen.queryByText('River Rally')).toBeNull();
  });

  it('discards older details when a later page reports changed visibility', async () => {
    const cursor = { id: 32, session_date: '2026-11-25' };
    mockGetMyStatsSharedHistory
      .mockResolvedValueOnce({
        ...history,
        has_hidden_games: false,
        games: [{ ...history.games[0], my_score: 21, opponent_score: 2, result: 'W' }],
        next_cursor: cursor,
      })
      .mockResolvedValueOnce({ ...history, games: [] })
      .mockResolvedValueOnce(history);
    render(<SharedStatsRoute />);
    expect(await screen.findByText('21-2')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));
    expect(await screen.findByText('18-21')).toBeTruthy();
    expect(screen.queryByText('21-2')).toBeNull();
    expect(mockGetMyStatsSharedHistory).toHaveBeenNthCalledWith(
      2, 'opponent', 10, expect.objectContaining({ before_id: 32 }), expect.anything(),
    );
    expect(mockGetMyStatsSharedHistory).toHaveBeenNthCalledWith(
      3, 'opponent', 10, expect.objectContaining({ before_id: undefined }), expect.anything(),
    );
  });

  it('restarts at the first page when wins and losses change without changing the game count', async () => {
    const corrected = { ...history, record: { ...history.record, wins: 2, losses: 0, win_rate: 100 } };
    mockGetMyStatsSharedHistory
      .mockResolvedValueOnce({ ...history, next_cursor: { id: 32, session_date: '2026-11-25' } })
      .mockResolvedValueOnce({ ...corrected, games: [] })
      .mockResolvedValueOnce(corrected);
    render(<SharedStatsRoute />);
    expect(await screen.findByText('1W · 1L')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));
    expect(await screen.findByText('2W · 0L')).toBeTruthy();
    expect(mockGetMyStatsSharedHistory).toHaveBeenLastCalledWith(
      'opponent', 10, expect.objectContaining({ before_id: undefined }), expect.anything(),
    );
  });

  it('cancels a pending next page and starts a new first-page request on refresh', async () => {
    let pendingSignal: AbortSignal | undefined;
    mockGetMyStatsSharedHistory
      .mockResolvedValueOnce({ ...history, next_cursor: { id: 32, session_date: '2026-11-25' } })
      .mockImplementationOnce((_relationship, _playerId, _filters, request) => {
        pendingSignal = request.signal;
        return new Promise(() => undefined);
      })
      .mockResolvedValueOnce(history);
    render(<SharedStatsRoute />);
    expect(await screen.findByText('18-21')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));
    await waitFor(() => expect(pendingSignal).toBeDefined());
    await act(async () => fireEvent(screen.getByLabelText('Refresh shared stats and games'), 'accessibilityTap'));
    await waitFor(() => expect(mockGetMyStatsSharedHistory).toHaveBeenCalledTimes(3));
    expect(pendingSignal?.aborted).toBe(true);
    expect(mockGetMyStatsSharedHistory).toHaveBeenLastCalledWith(
      'opponent', 10, expect.objectContaining({ before_id: undefined }), expect.anything(),
    );
    expect(await screen.findByText('18-21')).toBeTruthy();
  });

  it.each(['failed', 'paused'])('hides older scores when a background refresh gets fresh visibility then becomes %s', async (state) => {
    const cursor = { id: 32, session_date: '2026-11-25' };
    const stale = { ...history, has_hidden_games: false };
    const queryKey = statsKeys.sharedHistory(7, 'opponent', 10, { days: 30, league_id: 2 });
    mockGetMyStatsSharedHistory
      .mockResolvedValueOnce({
        ...stale, next_cursor: cursor, games: [{ ...history.games[0], my_score: 21, opponent_score: 2, result: 'W' }],
      })
      .mockResolvedValueOnce({ ...stale, games: [{ ...history.games[0], id: 31 }] })
      .mockResolvedValueOnce({ ...history, next_cursor: cursor })
      .mockImplementationOnce(async () => {
        if (state === 'paused') onlineManager.setOnline(false);
        throw new Error('The second page is offline');
      })
      .mockResolvedValueOnce(history);
    const client = makeClient();
    if (state === 'paused') client.setQueryDefaults(queryKey, { retry: 1, retryDelay: 0 });
    render(<SharedStatsRoute />, client);
    expect(await screen.findByText('21-2')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));
    expect(await screen.findByText('18-21')).toBeTruthy();
    try {
      act(() => { void client.invalidateQueries({ queryKey }); });
      expect(await screen.findByText('Could not load shared stats')).toBeTruthy();
      if (state === 'paused') expect(client.getQueryState(queryKey)?.fetchStatus).toBe('paused');
      expect(screen.queryByText('21-2')).toBeNull();
    } finally {
      await act(async () => onlineManager.setOnline(true));
    }
    if (state === 'failed') fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('18-21')).toBeTruthy();
    expect(screen.queryByText('21-2')).toBeNull();
  });

  it.each([
    ['friend', 'Friends'], ['pending_incoming', 'Request received'], ['pending_outgoing', 'Request sent'],
  ])('shows %s status without Add Friend', async (status, label) => {
    mockBatchFriendStatus.mockResolvedValue({ relationships: { 10: { status, request_id: 28 } } });
    render(<SharedStatsRoute />);
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Friend' })).toBeNull();
  });

  it('allows the existing guest profile while withholding friendship controls', async () => {
    mockGetPublicPlayer.mockResolvedValue({ id: 10, is_placeholder: true });
    render(<SharedStatsRoute />);
    expect(await screen.findByRole('button', { name: 'View River Rally’s profile' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Friend' })).toBeNull();
    expect(mockBatchFriendStatus).not.toHaveBeenCalled();
  });

  it('keeps shared history available when the public profile is unavailable', async () => {
    mockGetPublicPlayer.mockRejectedValue({ response: { status: 404 } });
    render(<SharedStatsRoute />);
    expect(await screen.findByText('18-21')).toBeTruthy();
    await waitFor(() => expect(mockGetPublicPlayer).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'View River Rally’s profile' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add Friend' })).toBeNull();
  });
});

describe('Partner matchups', () => {
  it('shows an empty state when there are no shared games', async () => {
    mockLocalSearchParams.mockReturnValue({ id: '10' });
    mockGetMyStatsPartnerMatchups.mockResolvedValue(null);
    render(<PartnerMatchupsRoute />);
    expect(await screen.findByText('No shared games')).toBeTruthy();
  });

  it('shows a retry action when the matchup endpoint is unavailable', async () => {
    mockLocalSearchParams.mockReturnValue({ id: '10' });
    mockGetMyStatsPartnerMatchups.mockRejectedValue(new Error('Not found'));
    render(<PartnerMatchupsRoute />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('No shared games')).toBeNull();
  });

  it('loads the requested period and switches between team and individual records', async () => {
    const record = { games_played: 3, wins: 1, losses: 1, ties: 1, win_rate: 33.3, avg_point_diff: 1.5 };
    const first = { player_id: 20, name: 'Taylor North' };
    const second = { player_id: 21, name: 'Robin West' };
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '90', leagueId: '2' });
    mockGetMyStatsPartnerMatchups.mockResolvedValue({
      partner: { player_id: 10, name: 'Casey Lane' },
      record,
      teams: [{ ...record, players: [first, second] }],
      opponents: [{ ...record, players: [first] }, { ...record, players: [second] }],
    });
    render(<PartnerMatchupsRoute />);

    await screen.findByText('You and Casey Lane');
    expect(mockGetMyStatsPartnerMatchups).toHaveBeenCalledWith(10, { days: 90, league_id: 2 }, expect.anything());
    expect(screen.getByText('Past 90 days')).toBeTruthy();
    expect(screen.getByText('Taylor North / Robin West')).toBeTruthy();
    expect(screen.getAllByText('1W · 1L · 1T')).toHaveLength(2);
    expect(screen.getAllByText('+1.5 pts/game')).toHaveLength(2);
    fireEvent.press(screen.getByText('Taylor North / Robin West'));
    expect(mockPush).toHaveBeenLastCalledWith(
      '/(stack)/my-stats/partner/10/games?days=90&leagueId=2&opponentId=20&secondOpponentId=21',
    );
    fireEvent.press(screen.getByRole('tab', { name: 'Individuals' }));
    expect(screen.getByText('Taylor North')).toBeTruthy();
    expect(screen.getByText('Robin West')).toBeTruthy();
    expect(screen.queryByText('Taylor North / Robin West')).toBeNull();
    fireEvent.press(screen.getByText('Taylor North'));
    expect(mockPush).toHaveBeenLastCalledWith(
      '/(stack)/my-stats/partner/10/games?days=90&leagueId=2&opponentId=20',
    );
  });

  it('shows dated scores and loads the next page of the same matchup', async () => {
    const partner = { player_id: 10, name: 'Casey Lane' };
    const opponent = { player_id: 20, name: 'Taylor North' };
    const team = [opponent, { player_id: 21, name: 'Robin West' }];
    mockLocalSearchParams.mockReturnValue({ id: '10', days: '30', opponentId: '20' });
    mockGetMyStatsPartnerGames.mockResolvedValueOnce({
      partner,
      opponents: [opponent],
      games: [{ id: 32, session_date: '2026-11-25', my_score: 21, opponent_score: 19, result: 'W', opponents: team }],
      next_cursor: { session_date: '2026-11-25', id: 32 },
    }).mockResolvedValueOnce({
      partner,
      opponents: [opponent],
      games: [
        { id: 32, session_date: '2026-11-23', my_score: 21, opponent_score: 19, result: 'W', opponents: team },
        { id: 31, session_date: '2026-11-20', my_score: 19, opponent_score: 21, result: 'L', opponents: team },
      ],
      next_cursor: null,
    });

    render(<PartnerMatchupGamesRoute />);
    expect(await screen.findByText('21-19')).toBeTruthy();
    expect(screen.getByText('Nov 25, 2026')).toBeTruthy();
    expect(screen.getByText('vs Taylor North / Robin West')).toBeTruthy();
    expect(screen.getByText('WIN')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Load more games' }));

    expect(await screen.findByText('19-21')).toBeTruthy();
    expect(screen.getByText('LOSS')).toBeTruthy();
    expect(screen.getAllByText('21-19')).toHaveLength(1);
    expect(mockGetMyStatsPartnerGames).toHaveBeenLastCalledWith(10, {
      opponent_id: 20,
      second_opponent_id: null,
      league_id: null,
      days: 30,
      before_date: '2026-11-25',
      before_id: 32,
    }, expect.anything());
    expect(screen.queryByRole('button', { name: 'Load more games' })).toBeNull();
  });
});
