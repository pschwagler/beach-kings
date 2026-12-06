import React from 'react';
import { render, screen } from '@testing-library/react-native';
import TournamentsRoute from '../../../../app/(stack)/tournaments/new';
import CreateRoute from '../../../../app/(stack)/tournament/create';
import DetailRoute from '../../../../app/(stack)/tournament/[id]';
import SeedingRoute from '../../../../app/(stack)/tournament/[id]/seeding';
import ThemeProvider from '@/contexts/ThemeContext';
const mockRedirect = jest.fn();
const mockMount = jest.fn();
let mockFlags: Record<string, boolean> = {};
let mockLoading = false;
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: (key: string) => ({ enabled: mockFlags[key] === true, isLoading: mockLoading }) }));
jest.mock('expo-router', () => ({ Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; }, useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useSegments: () => ['(stack)', 'tournaments'], useLocalSearchParams: () => ({}) }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (value: object) => value }));
jest.mock('@/components/screens/Tournaments/TeamTournamentCreateScreen', () => () => { mockMount(); return null; });
jest.mock('@/components/screens/Tournaments/TeamTournamentDetailScreen', () => () => { mockMount(); return null; });
jest.mock('@/components/screens/Tournaments/TournamentSeedingScreen', () => () => { mockMount(); return null; });

beforeEach(() => {
  jest.clearAllMocks();
  mockLoading = false;
  mockFlags = { tournaments: true, kob_tournaments: true, kob_tournament_creation: true };
});

function mount(Component: React.ComponentType = TournamentsRoute) { return render(<ThemeProvider><Component /></ThemeProvider>); }

it('redirects the old format chooser to fixed-partner creation even when KOB flags are enabled', () => {
  mount();
  expect(mockRedirect).toHaveBeenCalledWith('/(stack)/tournament/create');
  expect(screen.queryByTestId('tournament-kob')).toBeNull();
});

it.each([CreateRoute, DetailRoute, SeedingRoute])('blocks direct tournament routes before their screens mount', (Component) => {
  mockFlags.tournaments = false;
  mount(Component);
  expect(screen.getByText('Tournaments are currently unavailable for your account.')).toBeTruthy();
  expect(mockMount).not.toHaveBeenCalled();
});

it('waits for tournament availability before mounting fixed-partner creation', () => {
  mockFlags = {};
  mockLoading = true;
  mount(CreateRoute);
  expect(screen.getByText('Checking availability…')).toBeTruthy();
  expect(mockMount).not.toHaveBeenCalled();
});
