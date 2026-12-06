import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import LeagueSignupsTab from '@/components/screens/Leagues/LeagueSignupsTab';

const mockGetLeagueSignups = jest.fn();

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 7 } }),
}));

jest.mock('@/lib/api', () => ({
  api: {
    getLeagueSignups: (leagueId: number) => mockGetLeagueSignups(leagueId),
  },
}));

function renderTab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <LeagueSignupsTab leagueId={1} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockGetLeagueSignups.mockReset();
});

it('fetches signups for the league and renders the empty state', async () => {
  mockGetLeagueSignups.mockResolvedValue({ signups: [], schedule: [] });
  renderTab();

  expect(await screen.findByText('No Upcoming Events')).toBeTruthy();
  expect(mockGetLeagueSignups).toHaveBeenCalledWith(1);
});

it('shows Join for an open event and Drop for an event the player joined', async () => {
  const event = {
    scheduled_datetime: '2030-06-15T18:00:00Z',
    duration_hours: 2,
    court_name: 'Beach Court 1',
    player_count: 5,
    is_open: true,
  };
  mockGetLeagueSignups.mockResolvedValue({
    signups: [
      { ...event, id: 42, user_status: 'none' },
      { ...event, id: 99, user_status: 'signed_up' },
    ],
    schedule: [],
  });
  renderTab();

  expect(await screen.findByText('Upcoming Events (2)')).toBeTruthy();
  expect(screen.getByTestId('signup-event-btn-42')).toBeTruthy();
  expect(screen.getByText('Signed Up')).toBeTruthy();
  expect(screen.getByTestId('drop-event-btn-99')).toBeTruthy();
});
