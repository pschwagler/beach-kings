/**
 * Tests for the Invite Claim screen.
 * Flow: load invite details → show inviter info → claim (if authed) or prompt signup.
 *
 * These tests cover behavior visible to the user, not internal state transitions.
 */

import React from 'react';
import { act, render as renderScreen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Alert, Linking } from 'react-native';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useSegments: () => [],
  useRouter: () => ({ canGoBack: () => true, replace: mockReplace, push: mockPush, back: mockBack }),
  useLocalSearchParams: () => ({ token: 'abc123' }),
}));

const mockStartInviteAuth = jest.fn();
const mockIsAuthenticated = { value: true };
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: mockIsAuthenticated.value,
    user: mockIsAuthenticated.value ? { id: 12, email: 'recipient@example.com' } : null,
    startInviteAuth: mockStartInviteAuth,
  }),
}));

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

const mockRecordProgress = jest.fn();
const mockGetInviteDetails = jest.fn();
const mockClaimInvite = jest.fn();
jest.mock('@/lib/api', () => ({
  api: {
    recordInviteProgress: (...args: unknown[]) => mockRecordProgress(...args),
    getInviteDetails: (...args: unknown[]) => mockGetInviteDetails(...args),
    claimInvite: (...args: unknown[]) => mockClaimInvite(...args),
  },
}));

jest.mock('@/utils/haptics', () => ({
  hapticLight: jest.fn().mockResolvedValue(undefined),
  hapticMedium: jest.fn().mockResolvedValue(undefined),
  hapticSuccess: jest.fn().mockResolvedValue(undefined),
  hapticError: jest.fn().mockResolvedValue(undefined),
}));

jest.spyOn(Alert, 'alert');
jest.mock('@/lib/publicUrls', () => ({ PUBLIC_WEB_ORIGIN: 'https://beachleaguevb.com' }));

import InviteClaimScreen from '../../../../app/(stack)/invite/[token]';
import { hapticSuccess } from '@/utils/haptics';
import { createQueryClient } from '@/infrastructure/query/client';
import { playerInviteDetails } from '@/features/player-invites/queries';

// ---------------------------------------------------------------------------
// Shared fixture
// ---------------------------------------------------------------------------

const baseInvite = {
  inviter_name: 'Jane Doe',
  placeholder_name: 'Player 7',
  match_count: 3,
  league_names: ['Summer League 2025'],
  status: 'pending',
};

function render(screen: React.ReactElement, client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })) {
  return renderScreen(<QueryClientProvider client={client}>{screen}</QueryClientProvider>);
}

describe('InviteClaimScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAuthenticated.value = true;
    mockGetInviteDetails.mockResolvedValue(baseInvite);
  });

  // ── Loading state ─────────────────────────────────────────────────────────

  it('renders loading state while invite details are pending', () => {
    mockGetInviteDetails.mockReturnValue(new Promise(() => {}));
    const { getByTestId } = render(<InviteClaimScreen />);
    expect(getByTestId('invite-loading')).toBeTruthy();
  });

  it('fetches invite details on mount', async () => {
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(mockGetInviteDetails).toHaveBeenCalledWith('abc123');
      expect(getByText(/Jane Doe/)).toBeTruthy();
    });
  });

  // ── Loaded state — content ────────────────────────────────────────────────

  it('renders inviter name after loading', async () => {
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByText(/Jane Doe/)).toBeTruthy();
    });
  });

  it('renders match count in summary', async () => {
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByText(/3 unclaimed games/i)).toBeTruthy();
    });
  });

  it('can claim a profile before the first game', async () => {
    mockGetInviteDetails.mockResolvedValue({ ...baseInvite, match_count: 0 });
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Profile')).toBeTruthy());
  });

  it('renders league names', async () => {
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByText(/Summer League 2025/)).toBeTruthy();
    });
  });

  // ── Inherited rating callout ───────────────────────────────────────────────

  it('renders inherited-rating callout when field is present', async () => {
    mockGetInviteDetails.mockResolvedValue({ ...baseInvite, inherited_rating: 1380 });
    const { getByTestId } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByTestId('invite-inherited-rating')).toBeTruthy();
    });
  });

  it('does NOT render inherited-rating callout when field is absent', async () => {
    // baseInvite has no inherited_rating
    const { queryByTestId } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(queryByTestId('invite-inherited-rating')).toBeNull();
    });
  });

  // ── Claim button ──────────────────────────────────────────────────────────

  it('renders "Claim My Games" button when authenticated', async () => {
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByLabelText('Claim My Games')).toBeTruthy();
    });
  });

  it('calls claimInvite API on button press', async () => {
    mockClaimInvite.mockResolvedValueOnce({ success: true, message: 'Claimed!', player_id: 42 });
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Games')).toBeTruthy());
    fireEvent.press(getByLabelText('Claim My Games'));
    await waitFor(() => {
      expect(mockClaimInvite).toHaveBeenCalledWith('abc123');
    });
  });

  it('transitions to success state after claiming', async () => {
    mockClaimInvite.mockResolvedValueOnce({ success: true, message: 'Claimed!', player_id: 42 });
    const { getByLabelText, getByTestId } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Games')).toBeTruthy());
    fireEvent.press(getByLabelText('Claim My Games'));
    await waitFor(() => {
      expect(getByTestId('invite-success')).toBeTruthy();
    });
  });

  it('renders success state after successful claim', async () => {
    mockClaimInvite.mockResolvedValueOnce({ success: true, message: 'Claimed!', player_id: 42 });
    const { getByLabelText, getByTestId } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Games')).toBeTruthy());
    fireEvent.press(getByLabelText('Claim My Games'));
    await waitFor(() => {
      expect(getByTestId('invite-success')).toBeTruthy();
    });
  });

  it('fires hapticSuccess when transitioning to success state', async () => {
    mockClaimInvite.mockResolvedValueOnce({ success: true, message: 'Claimed!', player_id: 42 });
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Games')).toBeTruthy());
    fireEvent.press(getByLabelText('Claim My Games'));
    await waitFor(() => {
      expect(hapticSuccess).toHaveBeenCalled();
    });
  });

  it('shows a route to the claimed games even when analytics fails', async () => {
    mockRecordProgress.mockRejectedValueOnce(new Error('Offline'));
    mockGetInviteDetails.mockResolvedValueOnce(baseInvite).mockResolvedValue({
      ...baseInvite, status: 'claimed', match_count: 0,
    });
    mockClaimInvite.mockResolvedValueOnce({ success: true });
    const screen = render(<InviteClaimScreen />);
    await waitFor(() => expect(mockRecordProgress).toHaveBeenCalledWith('abc123', 'opened'));
    fireEvent.press(screen.getByLabelText('Claim My Games'));
    await waitFor(() => expect(mockGetInviteDetails).toHaveBeenCalledTimes(2));
    fireEvent.press(await screen.findByLabelText('View My Games'));
    expect(mockReplace).toHaveBeenCalledWith('/(stack)/my-games');
  });

  // ── Success state ─────────────────────────────────────────────────────────

  it('success state has "Go to Dashboard" button that navigates home', async () => {
    mockClaimInvite.mockResolvedValueOnce({ success: true, message: 'Claimed!', player_id: 42 });
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Claim My Games')).toBeTruthy());
    fireEvent.press(getByLabelText('Claim My Games'));
    await waitFor(() => expect(getByLabelText('Go to Dashboard')).toBeTruthy());
    fireEvent.press(getByLabelText('Go to Dashboard'));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
  });

  // ── "Not me" skip CTA ─────────────────────────────────────────────────────

  it('renders "Not me — skip" pressable in loaded state', async () => {
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByLabelText('Not me, skip this invite')).toBeTruthy();
    });
  });

  it('shows a confirmation Alert when "Not me" is pressed', async () => {
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Not me, skip this invite')).toBeTruthy());
    fireEvent.press(getByLabelText('Not me, skip this invite'));
    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Are you sure?',
        'This invite will be dismissed.',
        expect.any(Array),
      );
    });
  });

  it('navigates back when skip is confirmed', async () => {
    // Simulate pressing the "Skip" button inside the Alert
    (Alert.alert as jest.Mock).mockImplementation((_title, _msg, buttons) => {
      const skipBtn = (buttons as { text: string; onPress?: () => void }[]).find(
        (b) => b.text === 'Skip',
      );
      skipBtn?.onPress?.();
    });

    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Not me, skip this invite')).toBeTruthy());
    fireEvent.press(getByLabelText('Not me, skip this invite'));

    await waitFor(() => {
      expect(mockBack).toHaveBeenCalled();
    });
  });

  // ── Unauthenticated ───────────────────────────────────────────────────────

  it.each([['Create an account', 'signup'], ['Log in', 'login']])('keeps the invite for %s', async (label, mode) => {
    mockIsAuthenticated.value = false;
    const screen = render(<InviteClaimScreen />);
    fireEvent.press(await screen.findByLabelText(label));
    expect(mockStartInviteAuth).toHaveBeenCalledWith('abc123', mode);
    expect(mockClaimInvite).not.toHaveBeenCalled();
  });

  it('renders "Continue in Browser" when not authenticated', async () => {
    mockIsAuthenticated.value = false;
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByLabelText('Continue in Browser')).toBeTruthy();
    });
  });

  it('opens the same invite in the browser to preserve it through signup', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockIsAuthenticated.value = false;
    const { getByLabelText } = render(<InviteClaimScreen />);
    await waitFor(() => expect(getByLabelText('Continue in Browser')).toBeTruthy());
    fireEvent.press(getByLabelText('Continue in Browser'));
    expect(open).toHaveBeenCalledWith('https://beachleaguevb.com/invite/abc123');
    open.mockRestore();
  });

  // ── Error states ──────────────────────────────────────────────────────────

  it('shows error when invite not found (404)', async () => {
    mockGetInviteDetails.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Invite not found' } },
    });
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByText('Invite not found')).toBeTruthy();
    });
  });

  it('can retry loading details after a connection failure', async () => {
    mockGetInviteDetails.mockRejectedValueOnce(new Error('Network error'));
    const screen = render(<InviteClaimScreen />);
    fireEvent.press(await screen.findByLabelText('Try Again'));
    expect(await screen.findByLabelText('Claim My Games')).toBeTruthy();
  });

  it('retains public invite details during a transient refresh and withdraws them after access denial', async () => {
    const client = createQueryClient();
    const queryKey = playerInviteDetails('abc123').queryKey;
    mockIsAuthenticated.value = false;
    const screen = render(<InviteClaimScreen />, client);
    expect(await screen.findByText(/Jane Doe/)).toBeVisible();

    const offline = Object.assign(new Error('Network Error'), { isAxiosError: true });
    mockGetInviteDetails.mockRejectedValueOnce(offline);
    await act(async () => { await client.refetchQueries({ queryKey }); });
    expect(client.getQueryState(queryKey)?.error).toBe(offline);
    expect(screen.getByText(/Jane Doe/)).toBeVisible();

    mockGetInviteDetails.mockRejectedValueOnce({ response: { status: 403 } });
    await act(async () => { await client.refetchQueries({ queryKey }); });
    expect(await screen.findByText('Couldn’t load your invite')).toBeVisible();
    expect(screen.queryByText(/Jane Doe/)).toBeNull();
  });

  it('explains why the signed-in account cannot claim conflicting games', async () => {
    const message = 'Your account already appears in one of these games.';
    mockClaimInvite.mockRejectedValueOnce({ response: { status: 409, data: { detail: message } } });
    const screen = render(<InviteClaimScreen />);
    fireEvent.press(await screen.findByLabelText('Claim My Games'));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('shows already claimed message when status is claimed', async () => {
    mockGetInviteDetails.mockResolvedValueOnce({
      ...baseInvite,
      status: 'claimed',
    });
    const { getByText } = render(<InviteClaimScreen />);
    await waitFor(() => {
      expect(getByText(/already.*claimed/i)).toBeTruthy();
    });
  });
});
