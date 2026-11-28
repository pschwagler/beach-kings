import React from 'react';
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: () => ({ enabled: true, isLoading: false }) }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentSeedingRoute from '../../../../app/(stack)/tournament/[id]/seeding';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';

const mockDismissTo = jest.fn();
const mockReplace = jest.fn();
let mockHistory: string[] = [];
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('@/lib/api', () => ({ api: { getTeamTournament: jest.fn(), seedTeamTournament: jest.fn() } }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({ dismissTo: mockDismissTo, replace: mockReplace }), useSegments: () => ['(stack)', 'tournament', '1', 'seeding'], useLocalSearchParams: () => ({ id: '1' }) }));

function renderSeeding() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ThemeProvider><TournamentSeedingRoute /></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockHistory = [];
  // Model the installed router's navigation contract, so an accidental replace
  // would leave an extra detail entry when seeding was opened from Teams.
  mockDismissTo.mockImplementation((href: string) => {
    const target = mockHistory.lastIndexOf(href);
    mockHistory = target < 0 ? [...mockHistory.slice(0, -1), href] : mockHistory.slice(0, target + 1);
  });
  mockReplace.mockImplementation((href: string) => { mockHistory = [...mockHistory.slice(0, -1), href]; });
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture());
  jest.mocked(api.seedTeamTournament).mockResolvedValue(tournamentFixture());
});

it('saves reordered team IDs without recreating players or teams', async () => {
  renderSeeding();
  fireEvent.press(await screen.findByLabelText('Move Player 4 & Player 5 up'));
  fireEvent.press(screen.getByTestId('tournament-save-seeding'));
  await waitFor(() => expect(api.seedTeamTournament).toHaveBeenCalledWith(1, { team_ids: [2, 1, 3, 4] }));
  expect(mockDismissTo).toHaveBeenCalledWith('/(stack)/tournament/1');
  expect(mockReplace).not.toHaveBeenCalled();
});

it('skips without publishing the unsaved drag or arrow order', async () => {
  renderSeeding();
  fireEvent.press(await screen.findByLabelText('Move Player 4 & Player 5 up'));
  fireEvent.press(screen.getByText('Skip'));
  expect(api.seedTeamTournament).not.toHaveBeenCalled();
  expect(mockDismissTo).toHaveBeenCalledWith('/(stack)/tournament/1');
  expect(mockReplace).not.toHaveBeenCalled();
});

it('does not offer reseeding once play has started', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'POOL_PLAY' }));
  renderSeeding();
  expect(await screen.findByText('Seeding is unavailable')).toBeTruthy();
  expect(screen.queryByTestId('tournament-save-seeding')).toBeNull();
});

it('retains the selected order after a failed save so the organizer can retry', async () => {
  jest.mocked(api.seedTeamTournament).mockRejectedValueOnce(new Error('offline'));
  renderSeeding();
  fireEvent.press(await screen.findByLabelText('Move Player 4 & Player 5 up'));
  fireEvent.press(screen.getByTestId('tournament-save-seeding'));
  expect(await screen.findByText(/Could not save seeding/)).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-save-seeding'));
  await waitFor(() => expect(api.seedTeamTournament).toHaveBeenLastCalledWith(1, { team_ids: [2, 1, 3, 4] }));
  await waitFor(() => expect(mockDismissTo).toHaveBeenCalled());
});

it.each([
  ['after creation', ['/(stack)/tournaments', '/(stack)/tournament/1/seeding']],
  ['from the Teams tab', ['/(stack)/tournaments', '/(stack)/tournament/1', '/(stack)/tournament/1/seeding']],
])('returns %s without leaving duplicate detail entries', async (_origin, history) => {
  mockHistory = [...history];
  renderSeeding();
  await screen.findByTestId('tournament-save-seeding');
  fireEvent.press(screen.getByText('Skip'));
  expect(mockDismissTo).toHaveBeenCalledTimes(1);
  expect(mockDismissTo).toHaveBeenCalledWith('/(stack)/tournament/1');
  expect(mockReplace).not.toHaveBeenCalled();
  expect(mockHistory).toEqual(['/(stack)/tournaments', '/(stack)/tournament/1']);
});
