import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentPlayerPicker from '@/components/screens/Tournaments/TournamentPlayerPicker';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
jest.mock('@/lib/api', () => ({ api: { getCurrentUserPlayer: jest.fn(), searchPlayers: jest.fn() } }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useSegments: () => [], useLocalSearchParams: () => ({}) }));

function mount(selectedIds: number[] = [], context: { teamNumber?: number; playerNumber?: 1 | 2; partner?: { name: string; id: number } } = {}) {
  const onSelect = jest.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider><TournamentPlayerPicker visible {...context} selectedIds={selectedIds} onClose={jest.fn()} onSelect={onSelect} /></ThemeProvider></QueryClientProvider>);
  return onSelect;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(api.getCurrentUserPlayer).mockResolvedValue({ id: 42, name: 'Organizer Player', full_name: 'Organizer Player', profile_picture_url: null });
  jest.mocked(api.searchPlayers).mockResolvedValue({ items: [] });
});

it('lets a playing organizer select their actual profile even when normal search excludes them', async () => {
  const onSelect = mount();
  fireEvent.press(await screen.findByRole('button', { name: 'Add yourself: Organizer Player' }));
  expect(onSelect).toHaveBeenCalledWith({ id: 42, name: 'Organizer Player', avatar: null });
  expect(api.searchPlayers).toHaveBeenCalled();
});

it('prevents the organizer profile being selected into another team', async () => {
  const onSelect = mount([42]);
  fireEvent.press(await screen.findByRole('button', { name: 'Add yourself: Organizer Player' }));
  expect(screen.getByText('Already added')).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
});


it('shows which partner is being chosen and a reachable close control', async () => {
  mount([42], { teamNumber: 2, playerNumber: 2, partner: { id: 42, name: 'Organizer Player' } });
  expect(await screen.findByText('Choose a partner')).toBeTruthy();
  expect(screen.getByText('Team 2 · Choose their partner')).toBeTruthy();
  expect(screen.getAllByText('Organizer Player').length).toBeGreaterThan(0);
  expect(screen.getByLabelText('Close player picker')).toBeTruthy();
});
