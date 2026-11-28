import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import TournamentsRoute from '../../../../app/(stack)/tournaments/new';
import CreateRoute from '../../../../app/(stack)/tournament/create';
import DetailRoute from '../../../../app/(stack)/tournament/[id]';
import SeedingRoute from '../../../../app/(stack)/tournament/[id]/seeding';
import ThemeProvider from '@/contexts/ThemeContext';
import * as WebBrowser from 'expo-web-browser';

const mockPush = jest.fn();
const mockMount = jest.fn();
let mockFlags: Record<string, boolean> = {};
let mockLoading = false;
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: (key: string) => ({ enabled: mockFlags[key] === true, isLoading: mockLoading }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useSegments: () => ['(stack)', 'tournaments'], useLocalSearchParams: () => ({}) }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (value: object) => value }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn().mockResolvedValue({ type: 'dismiss' }) }));
jest.mock('@/config/publicWebOrigin', () => ({ PUBLIC_WEB_ORIGIN: 'https://beachleaguevb.com' }));
jest.mock('@/components/screens/Tournaments/TeamTournamentCreateScreen', () => () => { mockMount(); return null; });
jest.mock('@/components/screens/Tournaments/TeamTournamentDetailScreen', () => () => { mockMount(); return null; });
jest.mock('@/components/screens/Tournaments/TournamentSeedingScreen', () => () => { mockMount(); return null; });

beforeEach(() => {
  jest.clearAllMocks();
  mockLoading = false;
  mockFlags = { tournaments: true, kob_tournaments: true, kob_tournament_creation: true };
});

function mount(Component: React.ComponentType = TournamentsRoute) { return render(<ThemeProvider><Component /></ThemeProvider>); }

it('offers both formats and opens fixed-partner creation', () => {
  mount();
  expect(screen.getByText('Fixed Partners')).toBeTruthy();
  expect(screen.getByText('KOB')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-fixed-partners'));
  expect(mockPush).toHaveBeenCalledWith('/(stack)/tournament/create');
});

it('opens the existing KOB web flow without putting credentials in the URL', async () => {
  mount();
  fireEvent.press(screen.getByTestId('tournament-kob'));
  await waitFor(() => expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://beachleaguevb.com/kob/create'));
});

it('respects the separate KOB creation pause', () => {
  mockFlags.kob_tournament_creation = false;
  mount();
  fireEvent.press(screen.getByTestId('tournament-kob'));
  expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  expect(screen.getByTestId('tournament-fixed-partners')).toBeTruthy();
});

it.each([CreateRoute, DetailRoute, SeedingRoute])('blocks direct tournament routes before their screens mount', (Component) => {
  mockFlags.tournaments = false;
  mount(Component);
  expect(screen.getByText('Tournaments are currently unavailable for your account.')).toBeTruthy();
  expect(mockMount).not.toHaveBeenCalled();
});

it('does not expose the chooser while availability is loading', () => {
  mockFlags = {};
  mockLoading = true;
  mount();
  expect(screen.getByText('Checking availability…')).toBeTruthy();
  expect(screen.queryByTestId('tournament-fixed-partners')).toBeNull();
});
