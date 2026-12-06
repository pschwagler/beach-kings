import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentsRoute from '../../../../app/(stack)/tournaments/fixed-partners';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';

const mockPush = jest.fn();
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: jest.fn(() => ({ enabled: true, isLoading: false })) }));
let mockUser: { id: number } | null = { id: 1 };
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({ api: { getMyTeamTournaments: jest.fn() } }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useSegments: () => ['(stack)', 'tournaments'], useLocalSearchParams: () => ({}) }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ThemeProvider><TournamentsRoute /></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => { jest.clearAllMocks(); mockUser = { id: 1 }; });

it('opens the actual event from the loaded list', async () => {
  jest.mocked(api.getMyTeamTournaments).mockResolvedValue([tournamentFixture()]);
  mount();
  fireEvent.press(await screen.findByTestId('tournament-row-1'));
  expect(mockPush).toHaveBeenCalledWith('/(stack)/tournament/1');
});

it('opens fixed-partner creation directly from the tournament list', async () => {
  jest.mocked(api.getMyTeamTournaments).mockResolvedValue([]);
  mount();
  fireEvent.press(await screen.findByTestId('tournaments-create-btn'));
  expect(mockPush).toHaveBeenCalledWith('/(stack)/tournament/create');
});

it('reports a fetch failure instead of suggesting the field is empty', async () => {
  jest.mocked(api.getMyTeamTournaments).mockRejectedValue(new Error('offline'));
  mount();
  expect(await screen.findByText('Could not load tournaments')).toBeTruthy();
  expect(screen.queryByText('Run a tournament')).toBeNull();
});

it('shows sign in when the personalized query is disabled', () => {
  mockUser = null;
  mount();
  fireEvent.press(screen.getByText('Sign in'));
  expect(mockPush).toHaveBeenCalledWith('/(auth)/login');
  expect(api.getMyTeamTournaments).not.toHaveBeenCalled();
});


it('shows unavailable when the server flag is disabled', () => {
  const { useFeatureFlag } = require('@/features/feature-flags/queries');
  useFeatureFlag.mockReturnValue({ enabled: false, isLoading: false });
  mount();
  expect(screen.getByText('Tournaments are currently unavailable for your account.')).toBeTruthy();
});
