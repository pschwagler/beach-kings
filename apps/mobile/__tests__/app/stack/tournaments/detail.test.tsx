import React from 'react';
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: () => ({ enabled: true, isLoading: false }) }));
import { Alert, Dimensions, Keyboard, Modal, Platform } from 'react-native';
import type { TeamTournamentFixtureGame } from '@beach-kings/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentDetailRoute from '../../../../app/(stack)/tournament/[id]';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';
import { tournamentKeys } from '@/features/tournaments/keys';

jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('@/lib/api', () => ({ api: { getTeamTournament: jest.fn(), cancelTeamTournament: jest.fn(), advanceTeamTournament: jest.fn(), startTeamTournament: jest.fn(), scoreTeamTournamentFixture: jest.fn() } }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useSegments: () => ['(stack)', 'tournament', '[id]'], useLocalSearchParams: () => ({ id: '1' }) }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null), setItemAsync: jest.fn().mockResolvedValue(undefined), deleteItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/hooks/useWebSocket', () => ({ __esModule: true, default: () => ({ isConnected: false }) }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>) };
}

beforeEach(() => jest.clearAllMocks());

function enterScores() {
  fireEvent.press(screen.getByTestId('tournament-enter-score'));
  fireEvent.press(screen.getByTestId('numpad-2'));
  fireEvent.press(screen.getByTestId('numpad-1'));
  fireEvent.press(screen.getByTestId('numpad-next'));
  fireEvent.press(screen.getByTestId('numpad-1'));
  fireEvent.press(screen.getByTestId('numpad-9'));
}

it('keeps background refresh separate from the manual pull-to-refresh indicator', async () => {
  const event = tournamentFixture();
  let finish!: (value: typeof event) => void;
  jest.mocked(api.getTeamTournament).mockResolvedValueOnce(event).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const { client } = mount();
  await screen.findByTestId('tournament-detail-scroll');
  act(() => { void client.invalidateQueries({ queryKey: tournamentKeys.detail(1, 1) }); });
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expect(screen.getByTestId('tournament-detail-scroll').props.refreshControl.props.refreshing).toBe(false);
  await act(async () => { finish(event); });
});

it('keeps viewing tabs read only and opens pool matches from standings', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture());
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-bracket'));
  expect(screen.getByText('Waiting for pool play')).toBeTruthy();
  expect(api.startTeamTournament).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('tournament-tab-teams'));
  expect(screen.getByText('Player 2')).toBeTruthy();
  expect(screen.getByText('Player 3')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-tab-standings'));
  fireEvent.press(screen.getByText('View Pool A matches →'));
  expect(screen.getByTestId('tournament-fixture-10')).toBeTruthy();
});

it('lets an involved player save a result and reopens the recorded score', async () => {
  const event = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 });
  const saved = { ...event, fixtures: event.fixtures.map((row) => row.id === 10 ? { ...row, status: 'PLAYED' as const, team1_score: 21, team2_score: 19, winner_team_id: 1, result_match_id: 70 } : row) };
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.scoreTeamTournamentFixture).mockResolvedValue(saved);
  mount();
  fireEvent.press(await screen.findByTestId('tournament-fixture-10'));
  enterScores();
  const confirmation = jest.spyOn(Alert, 'alert');
  await act(async () => { fireEvent.press(screen.getByTestId('tournament-score-save')); });
  expect(confirmation).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryAllByTestId('tournament-score-sheet')).toHaveLength(0));
  expect(api.scoreTeamTournamentFixture).toHaveBeenCalledWith(1, 10, { team1_score: 21, team2_score: 19, correction_reason: undefined });
  fireEvent.press(screen.getByTestId('tournament-tab-schedule'));
  fireEvent.press(screen.getByText('Show earlier results (1)'));
  fireEvent.press(screen.getByTestId('tournament-fixture-10'));
  expect(screen.getByText('Final score')).toBeTruthy();
  expect(screen.queryByTestId('tournament-score-save')).toBeNull();
  confirmation.mockRestore();
});

it('shows a spectator the phase restriction without a score form', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ viewer_is_director: false }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  fireEvent.press(screen.getByTestId('tournament-fixture-10'));
  expect(screen.getByText('Scores open when the organizer starts the tournament.')).toBeTruthy();
  expect(screen.queryByTestId('tournament-score-save')).toBeNull();
  expect(screen.queryByTestId('tournament-organizer-action')).toBeNull();
  expect(screen.queryByTestId('tournament-manage')).toBeNull();
  expect(screen.queryByTestId('tournament-start')).toBeNull();
});

it('dismisses the shared score keypad without submitting or discarding entered scores', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-fixture-10'));
  enterScores();
  fireEvent.press(screen.getByTestId('numpad-next'));
  expect(screen.getByTestId('score-display-team1').props.children).toBe('21');
  expect(screen.getByTestId('score-display-team2').props.children).toBe('19');
  expect(screen.getByTestId('tournament-score-sheet')).toBeTruthy();
  expect(api.scoreTeamTournamentFixture).not.toHaveBeenCalled();
  expect(screen.queryByTestId('score-numpad')).toBeNull();
});

it('retains the selected view and an unsaved score when system text size changes', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  fireEvent.press(screen.getByTestId('tournament-fixture-10'));
  enterScores();
  const previous = Dimensions.get('window');
  try {
    act(() => { Dimensions.set({ window: { ...previous, fontScale: previous.fontScale + 0.3 } }); });
    expect(screen.getByTestId('tournament-tab-schedule').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('score-display-team1').props.children).toBe('21');
    expect(screen.getByTestId('score-display-team2').props.children).toBe('19');
    expect(api.scoreTeamTournamentFixture).not.toHaveBeenCalled();
  } finally {
    act(() => { Dimensions.set({ window: previous }); });
  }
});

it('dismisses the reason keyboard through header Done while retaining scores and reason', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'POOL_PLAY' }));
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  fireEvent.press(screen.getByTestId('tournament-fixture-10'));
  enterScores();
  const reason = screen.getByTestId('tournament-correction-reason');
  fireEvent(reason, 'focus');
  fireEvent.changeText(reason, 'Checking courtside notes');
  expect(screen.queryByTestId('score-numpad')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-keyboard-done'));
  expect(dismiss).toHaveBeenCalled();
  expect(screen.getByTestId('tournament-correction-reason').props.value).toBe('Checking courtside notes');
  expect(screen.getByTestId('score-display-team1').props.children).toBe('21');
  expect(screen.getByTestId('score-display-team2').props.children).toBe('19');
  expect(api.scoreTeamTournamentFixture).not.toHaveBeenCalled();
  expect(screen.getByTestId('tournament-score-sheet')).toBeTruthy();
  dismiss.mockRestore();
});


it('shows an organizer their own chronological referee and playing duties alongside management', async () => {
  const original = tournamentFixture({ viewer_is_director: true, viewer_team_id: 1 });
  const event = { ...original, fixtures: [
    { ...original.fixtures[0], scheduled_at: '2026-10-25T15:00:00Z' },
    { ...original.fixtures[1], referee_team_id: 1, scheduled_at: '2026-10-25T14:00:00Z' },
  ] };
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  mount();
  const agenda = await screen.findByTestId('tournament-personal-agenda');
  const duties = within(agenda).getAllByRole('button');
  expect(duties[0].props.accessibilityLabel).toMatch(/^Ref, /);
  expect(duties[1].props.accessibilityLabel).toMatch(/^Play, /);
  expect(screen.queryByTestId('tournament-organizer-action')).toBeNull();
  expect(screen.getByTestId('tournament-start')).toBeEnabled();
  const panel = screen.getByTestId('tournament-organizer-panel');
  expect(panel).toBeTruthy();
  const renderedIds = screen.root.findAll((node) => typeof node.props.testID === 'string').map((node) => node.props.testID);
  expect(renderedIds.indexOf('tournament-organizer-panel')).toBeLessThan(renderedIds.indexOf('tournament-personal-agenda'));
  expect(screen.getByText('Your team · Pool A')).toBeTruthy();
  fireEvent.press(within(panel).getByTestId('tournament-manage'));
  const sheet = within(screen.getByTestId('tournament-manage-sheet'));
  expect(sheet.getByTestId('tournament-organizer-action')).toBeEnabled();
  expect(sheet.getByText('Edit setup')).toBeTruthy();
  expect(sheet.getByText('Seed teams')).toBeTruthy();
  expect(sheet.getByText('Cancel tournament')).toBeTruthy();
});

it('keeps full event information in Details without repeating it above results', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'COMPLETE', viewer_is_director: false, viewer_team_id: 1 }));
  mount();
  await screen.findByText('Final results are in');
  expect(screen.queryByText('Current format')).toBeNull();
  expect(screen.queryByText('Arrive at 8:45.')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-details'));
  expect(screen.getByText('Current format')).toBeTruthy();
  expect(screen.getByText('Arrive at 8:45.')).toBeTruthy();
  const question = screen.getByLabelText('How are ties broken?');
  expect(question).toHaveAccessibilityState({ expanded: false });
  fireEvent.press(question);
  expect(screen.getByText(/head-to-head wins come first/)).toBeTruthy();
  fireEvent.press(question);
  expect(question).toHaveAccessibilityState({ expanded: false });
});

it('lets a playing organizer switch from personal duties to the full field', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: true, viewer_team_id: 1 }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  expect(screen.getByTestId('tournament-fixture-10')).toBeTruthy();
  expect(screen.queryByTestId('tournament-fixture-11')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-all-matches'));
  expect(screen.getByTestId('tournament-fixture-11')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-tab-standings'));
  expect(screen.getByText('Top 2 advance to the final')).toBeTruthy();
  expect(screen.getByText(/Top 2 advance/)).toBeTruthy();
  expect(screen.queryByText('Advancement cutoff')).toBeNull();
});

it('opens a pool from standings and can return to the full field', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ viewer_is_director: false, viewer_team_id: 1 }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-standings'));
  fireEvent.press(screen.getByText('View Pool A matches →'));
  fireEvent.press(screen.getByTestId('tournament-all-matches'));
  expect(screen.getByTestId('tournament-fixture-11')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-my-schedule'));
  expect(screen.queryByTestId('tournament-fixture-11')).toBeNull();
});

it.each([3, null])('defaults standings to the viewer’s pool, or Pool A for a nonparticipant (%s)', async (viewerTeamId) => {
  const original = tournamentFixture({ viewer_is_director: false, viewer_team_id: viewerTeamId });
  const event = { ...original, teams: original.teams.map(t => ({ ...t, pool_number: t.id > 2 ? 2 : 1 })),
    standings: { '1': original.standings['1'].slice(0, 2), '2': original.standings['1'].slice(2) } };
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-standings'));
  const initialPool = viewerTeamId == null ? 1 : 2;
  const otherPool = initialPool === 1 ? 2 : 1;
  expect(screen.getByTestId(`tournament-standings-pool-${initialPool}`)).toHaveAccessibilityState({ selected: true });
  expect(screen.queryByText(`View Pool ${otherPool === 1 ? 'A' : 'B'} matches →`)).toBeNull();
  expect(screen.getAllByText('Top 2 advance to semifinals')).toHaveLength(1);
  fireEvent.press(screen.getByTestId(`tournament-standings-pool-${otherPool}`));
  expect(screen.getByTestId(`tournament-standings-pool-${otherPool}`)).toHaveAccessibilityState({ selected: true });
  expect(screen.getByText(`View Pool ${otherPool === 1 ? 'A' : 'B'} matches →`)).toBeTruthy();
  expect(screen.queryByText(`View Pool ${initialPool === 1 ? 'A' : 'B'} matches →`)).toBeNull();
});


it('shows start blockers in management and leaves setup available', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({
    viewer_is_director: true,
    start_blockers: ['Choose playable pool rules.'],
  }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  expect(screen.getByTestId('tournament-organizer-action')).toBeDisabled();
  expect(within(screen.getByTestId('tournament-manage-sheet')).getByText('Choose playable pool rules.')).toBeTruthy();
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  expect(screen.getByTestId('tournament-edit-setup')).toBeEnabled();
  expect(api.startTeamTournament).not.toHaveBeenCalled();
});

it('confirms starting play and updates management when the phase changes', async () => {
  const ready = tournamentFixture({ viewer_is_director: true });
  jest.mocked(api.getTeamTournament).mockResolvedValue(ready);
  jest.mocked(api.startTeamTournament).mockResolvedValue({ ...ready, state: 'POOL_PLAY' });
  const confirmation = jest.spyOn(Alert, 'alert');
  try {
    mount();
    fireEvent.press(await screen.findByTestId('tournament-manage'));
    fireEvent.press(screen.getByTestId('tournament-organizer-action'));
    expect(api.startTeamTournament).not.toHaveBeenCalled();
    const confirm = confirmation.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Start tournament');
    expect(confirm?.onPress).toBeDefined();
    await act(async () => { confirm?.onPress?.(); });
    const sheet = within(screen.getByTestId('tournament-manage-sheet'));
    expect(await sheet.findByText('0 of 6 pool games complete')).toBeTruthy();
    expect(sheet.queryByText('Edit setup')).toBeNull();
    expect(sheet.queryByText('Cancel tournament')).toBeNull();
  } finally {
    confirmation.mockRestore();
  }
});

it('opens the full field from management for a playing organizer', async () => {
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({
    state: 'POOL_PLAY', viewer_is_director: true, viewer_team_id: 1,
  }));
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  fireEvent.press(screen.getByTestId('tournament-manage-matches'));
  expect(screen.queryByTestId('tournament-manage-sheet')).toBeNull();
  expect(screen.getByTestId('tournament-tab-schedule')).toHaveAccessibilityState({ selected: true });
  expect(screen.getByTestId('tournament-fixture-11')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-my-schedule'));
  expect(screen.queryByTestId('tournament-fixture-11')).toBeNull();
});

it('directs organizers to standings to resolve ties before advancing', async () => {
  const event = tournamentFixture({ state: 'POOL_REVIEW', viewer_is_director: true, viewer_team_id: 1 });
  jest.mocked(api.getTeamTournament).mockResolvedValue({
    ...event,
    teams: event.teams.map(team => team.id > 2 ? { ...team, pool_number: 2 } : team),
    standings: { '1': event.standings['1'].slice(0, 2), '2': event.standings['1'].slice(2) },
    pool_complete: { '1': true, '2': true },
    playoff_ties: { '2': [{ team_ids: [3, 4], first_place: 1, spots: 2 }] },
    unresolved_pool_ties: { '2': [[3, 4]] },
  });
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  const sheet = within(screen.getByTestId('tournament-manage-sheet'));
  expect(sheet.getByText(/tie/i)).toBeTruthy();
  expect(sheet.queryByText('Review playoff bracket')).toBeNull();
  fireEvent.press(sheet.getByText('Review pool standings'));
  expect(screen.getByTestId('tournament-standings-pool-2')).toHaveAccessibilityState({ selected: true });
  expect(screen.getByTestId('tournament-resolve-tie-2-1')).toBeTruthy();
});


it.each([
  { phase: 'SEMIFINAL', status: 'PLAYED', label: null },
  { phase: 'FINAL', status: 'SCHEDULED', label: null },
  { phase: 'FINAL', status: 'PLAYED', label: 'Publish final results' },
] as const)('offers the appropriate management action for $phase $status', async ({ phase, status, label }) => {
  const event = tournamentFixture({ state: 'PLAYOFFS', viewer_is_director: true });
  const playoffFixtures = event.fixtures.slice(0, phase === 'FINAL' ? 1 : 2)
    .map(fixture => ({ ...fixture, phase, status }));
  jest.mocked(api.getTeamTournament).mockResolvedValue({
    ...event,
    fixtures: [...event.fixtures, ...playoffFixtures.map(fixture => ({ ...fixture, id: fixture.id + 100 }))],
  });
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  const sheet = within(screen.getByTestId('tournament-manage-sheet'));
  expect(sheet.getByText('View bracket')).toBeTruthy();
  if (label) {
    expect(sheet.getByTestId('tournament-organizer-action')).toHaveTextContent(label);
  } else {
    expect(sheet.getByText(phase === 'FINAL' ? 'Championship match scheduled' : '2 of 2 semifinal results in')).toBeTruthy();
    expect(sheet.queryByTestId('tournament-organizer-action')).toBeNull();
  }
});


it('shows started matchups with unresolved games and opens their scoring sheet', async () => {
  const event = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: true, viewer_team_id: 1 });
  const game: TeamTournamentFixtureGame = {
    game_number: 1,
    status: 'PLAYED',
    scoring_rules: { kind: 'single_set', targets: [21], win_by: 2, cap: null },
    team1_score: 21,
    team2_score: 17,
    winner_team_id: 1,
    result_match_id: 100,
  };
  jest.mocked(api.getTeamTournament).mockResolvedValue({
    ...event,
    fixtures: [
      {
        ...event.fixtures[0],
        games: [game, {
          ...game, game_number: 2, status: 'SCHEDULED', team1_score: null, team2_score: null,
          winner_team_id: null, result_match_id: null,
        }],
      },
      event.fixtures[1],
    ],
  });
  mount();
  const panel = within(await screen.findByTestId('tournament-organizer-panel'));
  expect(panel.getByText('1 of 3 pool games complete')).toBeTruthy();
  fireEvent.press(panel.getByTestId('tournament-manage'));
  const sheet = within(screen.getByTestId('tournament-manage-sheet'));
  expect(sheet.getByText('0 of 2 matchups complete')).toBeTruthy();
  expect(sheet.getByText('1 of 3 pool games complete')).toBeTruthy();
  const unfinished = within(sheet.getByTestId('tournament-manage-unfinished'));
  expect(unfinished.queryByTestId('tournament-fixture-11')).toBeNull();
  const managementModal = screen.UNSAFE_getByType(Modal);
  fireEvent.press(unfinished.getByTestId('tournament-fixture-10'));
  if (Platform.OS === 'ios') {
    expect(screen.queryByTestId('tournament-score-sheet')).toBeNull();
    fireEvent(managementModal, 'dismiss');
  }
  expect(await screen.findByTestId('tournament-game-2')).toHaveAccessibilityState({ selected: true });
});

it('requires a second, irreversible cancellation confirmation', async () => {
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.cancelTeamTournament).mockResolvedValue({ ...event, state: 'CANCELLED' });
  const alert = jest.spyOn(Alert, 'alert');
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  const manager = within(screen.getByTestId('tournament-manage-sheet'));
  const startCancel = () => fireEvent.press(manager.getByText('Cancel tournament'));
  const pressAlert = (text: string) => {
    const button = alert.mock.calls.at(-1)?.[2]?.find(b => b.text === text);
    expect(button).toBeDefined();
    button?.onPress?.();
  };
  startCancel();
  expect(manager.getByText('Cancel tournament?')).toBeTruthy();
  fireEvent.press(manager.getByText('Keep tournament'));
  expect(alert).not.toHaveBeenCalled();
  startCancel();
  fireEvent.press(manager.getByText('Continue'));
  expect(alert.mock.calls.at(-1)?.[1]).toContain('can’t be undone');
  pressAlert('Keep tournament');
  expect(api.cancelTeamTournament).not.toHaveBeenCalled();
  startCancel();
  fireEvent.press(manager.getByText('Continue'));
  await act(async () => { pressAlert('Cancel tournament'); });
  expect(api.cancelTeamTournament).toHaveBeenCalledTimes(1);
  expect(api.cancelTeamTournament).toHaveBeenCalledWith(event.id);
  alert.mockRestore();
});

it.each([false, true])('reviews the named playoff opponents before starting (two pools: %s)', async twoPools => {
  const base = tournamentFixture({ state: 'POOL_REVIEW' });
  const [a, b, c, d] = base.standings['1'];
  const event = { ...base,
    teams: base.teams.map(t => ({ ...t, pool_number: twoPools && t.id > 2 ? 2 : 1 })),
    standings: twoPools ? { '1': [b, a], '2': [c, d] } : { '1': [b, a, c, d] },
  } as typeof base;
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.advanceTeamTournament).mockResolvedValue({ ...event, state: 'PLAYOFFS' });
  const alert = jest.spyOn(Alert, 'alert');
  mount();
  fireEvent.press(await screen.findByTestId('tournament-manage'));
  fireEvent.press(within(screen.getByTestId('tournament-manage-sheet')).getByText('Review playoff bracket'));
  expect(screen.getByText('Playoff bracket preview')).toBeTruthy();
  expect(screen.getByText('Player 4')).toBeTruthy();
  if (twoPools) expect(screen.getByText('Semifinal 2')).toBeTruthy();
  fireEvent.press(screen.getByText('View pool standings'));
  expect(api.advanceTeamTournament).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('tournament-tab-bracket'));
  fireEvent.press(screen.getByText('Start playoffs'));
  await waitFor(() => expect(api.advanceTeamTournament).toHaveBeenCalledWith(event.id, twoPools ? [[2, 4], [3, 1]] : [[2, 1]]));
  expect(alert).not.toHaveBeenCalled();
  alert.mockRestore();
});

it.each([true, false])('disables playoff publication when the bracket is tied or the viewer is a player (director: %s)', async director => {
  const event = tournamentFixture({
    state: 'POOL_REVIEW', viewer_is_director: director,
    unresolved_pool_ties: director ? { '1': [[1, 2]] } : {},
  });
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  mount();
  fireEvent.press(await screen.findByTestId('tournament-tab-bracket'));
  expect(screen.queryByText('Start playoffs')).toBeNull();
  if (director) expect(screen.getByText('Pool ties need to be resolved before the bracket is set.')).toBeTruthy();
  else expect(screen.getByText('Championship')).toBeTruthy();
});
