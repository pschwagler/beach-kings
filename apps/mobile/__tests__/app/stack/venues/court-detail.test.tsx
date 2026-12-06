/**
 * Behavior tests for the Court Detail screen.
 *
 * Covers:
 *   - Loading skeleton renders while data is loading
 *   - Error state renders on fetch failure, retry works
 *   - Court header renders (name, city, badges)
 *   - Rating bar renders
 *   - Check-in and Home Courts actions
 *   - Court Info section renders
 *   - Photos section renders
 *   - Reviews section renders
 *   - "See All" photos navigates to gallery
 */

import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockShowToast = jest.fn();
let mockUserId = 7;

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: mockUserId > 0 ? { id: mockUserId } : null, isAuthenticated: mockUserId > 0 }),
}));

jest.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('expo-router', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    useFocusEffect: jest.fn(),
    useIsFocused: () => true,
    useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }),
    useLocalSearchParams: () => ({ id: '1' }),
    Redirect: ({ href }: { href: string }) => <View testID={`redirect-${href}`} />,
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
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Path,
    Circle,
  };
});

const mockHapticMedium = jest.fn().mockResolvedValue(undefined);
jest.mock('@/utils/haptics', () => ({
  hapticMedium: () => mockHapticMedium(),
  hapticLight: jest.fn().mockResolvedValue(undefined),
  hapticHeavy: jest.fn().mockResolvedValue(undefined),
  hapticSuccess: jest.fn().mockResolvedValue(undefined),
  hapticError: jest.fn().mockResolvedValue(undefined),
}));

const mockGetCourtById = jest.fn();
const mockGetCurrentUserPlayer = jest.fn();
const mockGetCourtCheckIns = jest.fn();
const mockCheckInToCourt = jest.fn();
const mockGetMyCourtCheckIn = jest.fn();
const mockSaveCourt = jest.fn();
const mockUnsaveCourt = jest.fn();
const mockGetCourts = jest.fn();
const mockGetPlayerHomeCourts = jest.fn();

jest.mock('@/lib/api', () => ({
  api: {
    getCourtById: (...args: unknown[]) => mockGetCourtById(...args),
    getCurrentUserPlayer: (...args: unknown[]) =>
      mockGetCurrentUserPlayer(...args),
    getCourtCheckIns: (...args: unknown[]) => mockGetCourtCheckIns(...args),
    checkInToCourt: (...args: unknown[]) => mockCheckInToCourt(...args),
    getMyCourtCheckIn: (...args: unknown[]) => mockGetMyCourtCheckIn(...args),
    saveCourt: (...args: unknown[]) => mockSaveCourt(...args),
    unsaveCourt: (...args: unknown[]) => mockUnsaveCourt(...args),
    getCourts: (...args: unknown[]) => mockGetCourts(...args),
    getPlayerHomeCourts: (...args: unknown[]) => mockGetPlayerHomeCourts(...args),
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
    HeartIcon: makeIcon('HeartIcon'),
  };
});

// react-native-maps: lightweight stubs so CourtMapPreview doesn't fail.
jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View, Pressable, Text } = require('react-native');
  function MockMapView({ children }: { children?: React.ReactNode; [k: string]: unknown }) {
    return <View testID="map-view">{children}</View>;
  }
  function MockMarker({ title }: { title?: string; [k: string]: unknown }) {
    return (
      <Pressable testID={`marker-${title ?? 'unknown'}`}>
        <Text>{title}</Text>
      </Pressable>
    );
  }
  return { __esModule: true, default: MockMapView, Marker: MockMarker };
});

// ThemeContext: needed by usePaletteColors (used by CourtMapPreview).
jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

// openDirections: stub so CourtMapPreview pressable doesn't open real maps.
jest.mock('@/utils/maps', () => ({
  openDirections: jest.fn().mockResolvedValue(undefined),
}));

// ---------------------------------------------------------------------------
// Module under test — imported AFTER all jest.mock() calls
// ---------------------------------------------------------------------------

import CourtDetailRoute from '../../../../app/(stack)/court/[id]';
import { courtKeys, courtQueries } from '@/features/courts';
import { playerKeys, playerQueries } from '@/features/player';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
}

function renderScreen(client = createClient()) {
  return render(
    <QueryClientProvider client={client}>
      <CourtDetailRoute />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

const MOCK_COURT = {
  id: 1,
  name: 'Manhattan Beach Courts',
  slug: 'manhattan-beach',
  surface_type: 'sand',
  city: 'Manhattan Beach',
  state: 'CA',
  address: '1 Manhattan Beach Blvd',
  latitude: 33.8847,
  longitude: -118.4109,
  average_rating: 4.6,
  review_count: 42,
  court_count: 8,
  photo_count: 12,
  is_free: true,
  has_lights: false,
  has_restrooms: true,
  has_parking: true,
  nets_provided: false,
  hours: 'Dawn to dusk',
  description: 'Iconic South Bay destination.',
  is_active: true,
  court_photos: [
    {
      id: 1,
      url: 'https://picsum.photos/seed/ct1/800/600',
      created_at: '2026-04-01T09:00:00Z',
    },
    {
      id: 2,
      url: 'https://picsum.photos/seed/ct2/800/600',
      created_at: '2026-04-05T14:00:00Z',
    },
  ],
  all_photos: [],
};

const MOCK_COURT_VENICE = {
  id: 2,
  name: 'Venice Beach Courts',
  slug: 'venice-beach',
  surface_type: 'sand',
  city: 'Venice',
  state: 'CA',
  address: '1800 Ocean Front Walk',
  latitude: 33.985,
  longitude: -118.472,
  average_rating: 4.2,
  review_count: 18,
  court_count: 6,
  photo_count: 0,
  is_free: true,
  has_lights: false,
  has_restrooms: false,
  has_parking: false,
  nets_provided: true,
  hours: 'Sunrise to sunset',
  description: 'Classic Venice Beach volleyball courts.',
  is_active: true,
  court_photos: [],
  all_photos: [],
};

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 7;
  mockHapticMedium.mockResolvedValue(undefined);
  mockGetCourtById.mockResolvedValue(MOCK_COURT);
  mockGetCurrentUserPlayer.mockResolvedValue({ id: 42 });
  mockGetCourtCheckIns.mockResolvedValue({ total: 0, breakdown: [] });
  mockGetMyCourtCheckIn.mockResolvedValue(null);
  mockCheckInToCourt.mockResolvedValue({
    id: 1,
    court_id: 1,
    checked_in_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
  });
});

// ---------------------------------------------------------------------------
// Loading state
// ---------------------------------------------------------------------------

describe('CourtDetailScreen — loading state', () => {
  it('renders loading skeleton while data is fetching', async () => {
    mockGetCourtById.mockReturnValue(new Promise(() => {}));
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-detail-loading')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Error state
// ---------------------------------------------------------------------------

describe('CourtDetailScreen — error state', () => {
  it('renders error state when fetch fails', async () => {
    mockGetCourtById.mockRejectedValue(new Error('Network error'));
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-detail-error-state')).toBeTruthy();
    });
  });

  it('renders retry button in error state', async () => {
    mockGetCourtById.mockRejectedValue(new Error('Network error'));
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-detail-retry-btn')).toBeTruthy();
    });
  });

  it('calls api again when retry is pressed', async () => {
    mockGetCourtById.mockRejectedValueOnce(new Error('fail'));
    mockGetCourtById.mockResolvedValue(MOCK_COURT);
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-detail-retry-btn')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('court-detail-retry-btn'));
    await waitFor(() => {
      expect(mockGetCourtById).toHaveBeenCalledTimes(2);
    });
  });
});

// ---------------------------------------------------------------------------
// Court content
// ---------------------------------------------------------------------------

describe('CourtDetailScreen — court content', () => {
  it('renders the court detail screen container', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-detail-screen')).toBeTruthy();
    });
  });

  it('renders court name in header', async () => {
    renderScreen();
    await waitFor(() => {
      // Court name appears in both TopNav title and the content header
      const elements = screen.getAllByText('Manhattan Beach Courts');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders court city and state', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('Manhattan Beach, CA')).toBeTruthy();
    });
  });

  it('omits the location line (no bare ",") when city and state are empty', async () => {
    mockGetCourtById.mockResolvedValue({
      ...MOCK_COURT,
      city: '',
      state: '',
    });
    renderScreen();
    await waitFor(() => {
      // Name still renders; the empty city/state line must not produce a lone comma.
      expect(screen.getAllByText('Manhattan Beach Courts').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(',')).toBeNull();
    expect(screen.queryByText(', ')).toBeNull();
  });

  it('renders Outdoor badge for sand courts', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('Outdoor')).toBeTruthy();
    });
  });

  it('renders Free Play badge for free courts', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('Free Play')).toBeTruthy();
    });
  });

  it('renders rating bar with rating and review count', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-rating-bar')).toBeTruthy();
    });
  });

  it('shows "No reviews yet" instead of 0.0 when the court has no reviews', async () => {
    mockGetCourtById.mockResolvedValue({
      ...MOCK_COURT,
      average_rating: 0,
      review_count: 0,
    });
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-rating-bar')).toBeTruthy();
    });
    expect(screen.getByText('No reviews yet')).toBeTruthy();
    expect(screen.queryByText('0.0')).toBeNull();
  });

  it('renders check-in button', async () => {
    renderScreen();
    expect(await screen.findByRole('button', { name: 'Check In' })).toBeEnabled();
  });

  it('renders an accessible unselected Home Courts toggle in the court header', async () => {
    renderScreen();
    const toggle = await screen.findByRole('button', { name: 'Add to Home Courts', selected: false });
    expect(toggle).toBeEnabled();
  });

  it('renders court info section', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-info-section')).toBeTruthy();
    });
  });

  it('renders court map preview', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-map-preview')).toBeTruthy();
    });
  });

  it('renders photos section', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-photos-section')).toBeTruthy();
    });
  });

  it('renders see all photos button', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-see-all-photos-btn')).toBeTruthy();
    });
  });

  it('navigates to court photos when See All is pressed', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-see-all-photos-btn')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('court-see-all-photos-btn'));
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('/court/1/photos'),
    );
  });

  it('renders reviews section', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-reviews-section')).toBeTruthy();
    });
  });

  it('renders hero image area', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-hero-image')).toBeTruthy();
    });
  });

  it('renders hours in court info', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('Dawn to dusk')).toBeTruthy();
    });
  });

  it('renders court address', async () => {
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('1 Manhattan Beach Blvd')).toBeTruthy();
    });
  });
});

describe('CourtDetailScreen — attendance and Home Courts', () => {
  it('updates the count and renders the server expiry on a fresh route mount', async () => {
    const expiresAt = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
    mockCheckInToCourt.mockImplementation(async () => {
      mockGetMyCourtCheckIn.mockResolvedValue({ court_id: 1, expires_at: expiresAt });
      mockGetCourtCheckIns.mockResolvedValue({ total: 1, breakdown: [{ level: 'A', gender: null, count: 1 }] });
      return { court_id: 1, expires_at: expiresAt };
    });
    const client = createClient();
    const first = renderScreen(client);
    expect(await screen.findByText('No active check-ins')).toBeTruthy();
    fireEvent.press(await screen.findByRole('button', { name: 'Check In' }));

    expect(await screen.findByText('1 player checked in')).toBeTruthy();
    expect(screen.getByText('A · 1')).toBeTruthy();
    expect(screen.getByText(/^Checked in until/)).toBeTruthy();
    expect(mockCheckInToCourt).toHaveBeenCalledWith(1);
    expect(client.getQueryData(courtKeys.myCheckIn(7))).toEqual({ court_id: 1, expires_at: expiresAt });
    expect(client.getQueryData(courtKeys.myCheckIn(8))).toBeUndefined();
    expect(mockGetCourtCheckIns).toHaveBeenCalledWith('manhattan-beach', expect.objectContaining({ signal: expect.any(AbortSignal) }));

    first.unmount();
    renderScreen();
    expect(await screen.findByText(/^Checked in until/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check In' })).toBeNull();
  });

  it.each([
    { court_id: 2, expires_at: new Date(Date.now() + 60_000).toISOString() },
    { court_id: 1, expires_at: new Date(Date.now() - 60_000).toISOString() },
  ])('permits check-in with an expired check-in or one at another court', async (status) => {
    mockGetMyCourtCheckIn.mockResolvedValue(status);
    renderScreen();
    expect(await screen.findByRole('button', { name: 'Check In' })).toBeEnabled();
  });

  it('clears the active status at expiry even while the next read is pending', async () => {
    jest.useFakeTimers();
    try {
      const expiresAt = new Date(Date.now() + 1_000).toISOString();
      mockGetMyCourtCheckIn.mockResolvedValueOnce({ court_id: 1, expires_at: expiresAt });
      mockGetMyCourtCheckIn.mockReturnValue(new Promise(() => {}));
      renderScreen();
      expect(await screen.findByText(/^Checked in until/)).toBeTruthy();

      act(() => { jest.advanceTimersByTime(1_100); });
      expect(screen.getByRole('button', { name: 'Check In' })).toBeEnabled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('refreshes attendance even when the initial count read raced with check-in', async () => {
    let resolveOldRead: (value: { total: number; breakdown: [] }) => void = () => {};
    mockGetCourtCheckIns.mockReturnValueOnce(new Promise((resolve) => { resolveOldRead = resolve; }));
    renderScreen();
    expect(await screen.findByText('Loading attendance…')).toBeTruthy();
    mockGetCourtCheckIns.mockResolvedValue({ total: 1, breakdown: [] });
    fireEvent.press(await screen.findByRole('button', { name: 'Check In' }));

    expect(await screen.findByText('1 player checked in')).toBeTruthy();
    await act(async () => { resolveOldRead({ total: 0, breakdown: [] }); });
    expect(screen.getByText('1 player checked in')).toBeTruthy();
    expect(mockGetCourtCheckIns).toHaveBeenCalledTimes(2);
  });

  it.each(['at another court', 'cleared'])('keeps newer status %s over an older receipt', async (state) => {
    const original = { court_id: 1, expires_at: new Date(Date.now() + 4 * 60 * 60_000).toISOString() };
    const newer = state === 'cleared' ? null : { court_id: 2, expires_at: original.expires_at };
    let finishCheckIn: (value: typeof original) => void = () => {};
    mockCheckInToCourt.mockReturnValueOnce(new Promise(resolve => { finishCheckIn = resolve; }));
    const client = createClient();
    renderScreen(client);
    fireEvent.press(await screen.findByRole('button', { name: 'Check In' }));
    await screen.findByText('Checking in…');

    let finishRead: (value: typeof newer) => void = () => {};
    mockGetMyCourtCheckIn.mockReturnValue(new Promise(resolve => { finishRead = resolve; }));
    await act(async () => {
      client.setQueryData(courtKeys.myCheckIn(7), newer);
      finishCheckIn(original);
    });
    expect(await screen.findByRole('button', { name: 'Loading your check-in status…' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Check In' })).toBeNull();
    expect(client.getQueryData(courtKeys.myCheckIn(7))).toEqual(newer);
    await act(async () => { finishRead(newer); });
    expect(await screen.findByRole('button', { name: 'Check In' })).toBeEnabled();
    mockGetMyCourtCheckIn.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      void client.invalidateQueries({ queryKey: courtKeys.myCheckIn(7) });
      // Let React Query deliver the refetch notification before checking the button.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByRole('button', { name: 'Check In' })).toBeEnabled();
  });

  it('keeps attendance errors distinct from zero and retries them', async () => {
    mockGetCourtCheckIns.mockRejectedValueOnce(new Error('Attendance unavailable'));
    renderScreen();
    const retry = await screen.findByRole('button', { name: 'Retry. Could not load attendance.' });
    expect(screen.queryByText('No active check-ins')).toBeNull();
    fireEvent.press(retry);
    expect(await screen.findByText('No active check-ins')).toBeTruthy();
  });

  it('blocks a duplicate check-in while status is loading or unavailable', async () => {
    let failStatus: (error: Error) => void = () => {};
    mockGetMyCourtCheckIn.mockReturnValueOnce(new Promise((_, reject) => { failStatus = reject; }));
    renderScreen();
    expect(await screen.findByText('Loading your check-in status…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check In' })).toBeNull();

    failStatus(new Error('Status unavailable'));
    fireEvent.press(await screen.findByRole('button', { name: 'Retry. Could not load your check-in status.' }));
    expect(await screen.findByRole('button', { name: 'Check In' })).toBeEnabled();
  });

  it('reports a check-in mutation failure and allows retrying', async () => {
    mockCheckInToCourt.mockRejectedValueOnce(new Error('Check-in unavailable'));
    renderScreen();
    fireEvent.press(await screen.findByRole('button', { name: 'Check In' }));

    expect(await screen.findByText('Could not check in. Please try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check In' })).toBeEnabled();
  });

  it('refreshes attendance and personal status with the court', async () => {
    renderScreen();
    await screen.findByRole('button', { name: 'Check In' });
    expect(await screen.findByText('No active check-ins')).toBeTruthy();
    mockGetCourtCheckIns.mockResolvedValue({ total: 2, breakdown: [] });
    fireEvent(screen.getByRole('button', { name: 'Refresh content' }), 'accessibilityTap');
    expect(await screen.findByText('2 players checked in')).toBeTruthy();
    expect(mockGetCourtById).toHaveBeenCalledTimes(2);
    expect(mockGetMyCourtCheckIn).toHaveBeenCalledTimes(2);
  });

  it('reconciles already-open My Courts and cached Profile Home Courts on save and removal', async () => {
    let saved = false;
    const originalHomeCourts = [{ id: 9, position: 0 }, { id: 10, position: 4 }];
    const addedCourt = { id: 1, position: 5 };
    mockGetCourtById.mockImplementation(async () => ({ ...MOCK_COURT, is_saved: saved }));
    mockGetCourts.mockImplementation(async () => [{ ...MOCK_COURT, is_saved: saved }]);
    mockGetPlayerHomeCourts.mockImplementation(async () => saved ? [...originalHomeCourts, addedCourt] : originalHomeCourts);
    mockSaveCourt.mockImplementation(async () => {
      saved = true;
      return { court_id: 1, saved };
    });
    mockUnsaveCourt.mockImplementation(async () => {
      saved = false;
      return { court_id: 1, saved };
    });
    const client = createClient();
    await client.prefetchQuery(playerQueries.homeCourts(7, 42));
    const catalog = new QueryObserver(client, courtQueries.catalog(7, null));
    const unsubscribe = catalog.subscribe(() => {});
    const otherUserKey = playerKeys.homeCourts(8, 43);
    client.setQueryData(otherUserKey, [{ id: 3 }]);
    try {
      renderScreen(client);
      fireEvent.press(await screen.findByRole('button', { name: 'Add to Home Courts', selected: false }));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Remove from Home Courts', selected: true })).toBeEnabled();
        expect(catalog.getCurrentResult().data?.[0].is_saved).toBe(true);
        expect(client.getQueryData(playerKeys.homeCourts(7, 42))).toEqual([...originalHomeCourts, addedCourt]);
      });
      expect(mockSaveCourt).toHaveBeenCalledWith(1);
      expect(mockShowToast).toHaveBeenCalledWith('Added to Home Courts.', 'success');

      fireEvent.press(screen.getByRole('button', { name: 'Remove from Home Courts' }));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Add to Home Courts', selected: false })).toBeEnabled();
        expect(catalog.getCurrentResult().data?.[0].is_saved).toBe(false);
        expect(client.getQueryData(playerKeys.homeCourts(7, 42))).toEqual(originalHomeCourts);
      });
      expect(mockUnsaveCourt).toHaveBeenCalledWith(1);
      expect(client.getQueryData(otherUserKey)).toEqual([{ id: 3 }]);
    } finally {
      unsubscribe();
    }
  });

  it('reports a failed save and keeps the heart unselected', async () => {
    mockSaveCourt.mockRejectedValueOnce(new Error('Save unavailable'));
    renderScreen();
    fireEvent.press(await screen.findByRole('button', { name: 'Add to Home Courts', selected: false }));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('Could not update Home Courts. Please try again.', 'error'));
    expect(screen.getByRole('button', { name: 'Add to Home Courts', selected: false })).toBeEnabled();
  });

  it('refreshes a directory read that was already in flight when the court was saved', async () => {
    let resolveOldRead: (value: Array<typeof MOCK_COURT>) => void = () => {};
    mockGetCourts.mockReturnValueOnce(new Promise((resolve) => { resolveOldRead = resolve; }));
    mockGetCourts.mockResolvedValue([{ ...MOCK_COURT, is_saved: true }]);
    mockGetCourtById.mockResolvedValueOnce(MOCK_COURT).mockResolvedValue({ ...MOCK_COURT, is_saved: true });
    mockSaveCourt.mockResolvedValue({ court_id: 1, saved: true });
    const client = createClient();
    const catalog = new QueryObserver(client, courtQueries.catalog(7, null));
    const unsubscribe = catalog.subscribe(() => {});
    try {
      renderScreen(client);
      fireEvent.press(await screen.findByRole('button', { name: 'Add to Home Courts' }));
      await waitFor(() => expect(catalog.getCurrentResult().data?.[0].is_saved).toBe(true));
      await act(async () => { resolveOldRead([MOCK_COURT]); });
      expect(catalog.getCurrentResult().data?.[0].is_saved).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('does not expose personalized actions or fetch attendance before signed-out navigation', () => {
    mockUserId = 0;
    renderScreen();
    expect(screen.queryByTestId('court-save-toggle')).toBeNull();
    expect(screen.queryByTestId('court-check-in')).toBeNull();
    expect(mockGetMyCourtCheckIn).not.toHaveBeenCalled();
    expect(mockGetCourtCheckIns).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Court without photos
// ---------------------------------------------------------------------------

describe('CourtDetailScreen — court without photos', () => {
  it('renders add photo placeholder when court has no photos', async () => {
    const courtNoPhotos = {
      ...MOCK_COURT,
      photo_count: 0,
      court_photos: [],
    };
    mockGetCourtById.mockResolvedValue(courtNoPhotos);
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-add-photo-placeholder')).toBeTruthy();
    });
  });

  it('renders more photos tile when photo_count exceeds visible', async () => {
    const courtManyPhotos = {
      ...MOCK_COURT,
      photo_count: 10,
      court_photos: [
        { id: 1, url: 'https://picsum.photos/1', created_at: '2026-01-01' },
        { id: 2, url: 'https://picsum.photos/2', created_at: '2026-01-01' },
        { id: 3, url: 'https://picsum.photos/3', created_at: '2026-01-01' },
      ],
    };
    mockGetCourtById.mockResolvedValue(courtManyPhotos);
    renderScreen();
    await waitFor(() => {
      expect(screen.getByTestId('court-more-photos-btn')).toBeTruthy();
    });
  });
});

// ---------------------------------------------------------------------------
// Per-id rendering — proves each call renders its own court, not always Manhattan Beach
// ---------------------------------------------------------------------------

describe('CourtDetailScreen — different ids render different courts', () => {
  it('renders Manhattan Beach when api returns court id 1', async () => {
    mockGetCourtById.mockResolvedValue(MOCK_COURT);
    renderScreen();
    await waitFor(() => {
      const elements = screen.getAllByText('Manhattan Beach Courts');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    });
    expect(mockGetCourtById).toHaveBeenCalled();
  });

  it('renders Venice Beach when api returns court id 2', async () => {
    mockGetCourtById.mockResolvedValue(MOCK_COURT_VENICE);
    renderScreen();
    await waitFor(() => {
      const elements = screen.getAllByText('Venice Beach Courts');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('api is called with the idOrSlug from route params', async () => {
    mockGetCourtById.mockResolvedValue(MOCK_COURT);
    renderScreen();
    await waitFor(() => {
      expect(mockGetCourtById).toHaveBeenCalledWith('1', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });
  });

  it('each court renders its own city/state', async () => {
    mockGetCourtById.mockResolvedValue(MOCK_COURT_VENICE);
    renderScreen();
    await waitFor(() => {
      expect(screen.getByText('Venice, CA')).toBeTruthy();
    });
  });
});
