import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeamTournamentFixtureGame, TournamentGameNumber } from '@beach-kings/shared';
import TournamentLiveControls from '@/components/screens/Tournaments/TournamentLiveControls';
import TournamentDetailRoute from '../../../../app/(stack)/tournament/[id]';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';

jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: () => ({ enabled: true, isLoading: false }) }));
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('@/lib/api', () => ({ api: { getTeamTournament: jest.fn(), scoreTeamTournamentFixture: jest.fn() } }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({ canGoBack: () => false, replace: jest.fn() }), useSegments: () => ['(stack)', 'tournament', '[id]'], useLocalSearchParams: () => ({ id: '1' }) }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null) }));
jest.mock('@/hooks/useWebSocket', () => ({ __esModule: true, default: () => ({ isConnected: false }) }));

function game(gameNumber: TournamentGameNumber): TeamTournamentFixtureGame {
  return {
    game_number: gameNumber, status: 'SCHEDULED',
    scoring_rules: { kind: 'single_set', targets: [gameNumber === 1 ? 15 : 21], win_by: 2, cap: 23 },
    team1_score: null, team2_score: null, winner_team_id: null, result_match_id: null,
  };
}

it('scores the selected game, keeps one schedule row, and counts each result in the player record', async () => {
  const base = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 });
  const fixture = { ...base.fixtures[0], games: [{ ...game(1), live_score: {
    active: false, generation: 1, revision: 2, team1_score: 6, team2_score: 4,
    scorer_player_id: 4, scorer_name: 'Player 4', updated_at: null,
  } }, game(2)] };
  const event = { ...base, fixtures: [fixture] };
  const played = { ...fixture.games[1], status: 'PLAYED' as const, team1_score: 21, team2_score: 12,
    winner_team_id: 1, result_match_id: 102, scorer_name: 'Tournament scorer' };
  const saved = { ...event, fixtures: [{ ...fixture, games: [fixture.games[0], played] }] };
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.scoreTeamTournamentFixture).mockResolvedValue(saved);
  const confirm = jest.spyOn(Alert, 'alert');
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>);

  fireEvent.press(await screen.findByTestId('tournament-fixture-10'));
  expect(screen.getByText(/Game 1 to 15/)).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-game-2'));
  expect(screen.getByText('Paused · 6–4')).toBeTruthy();
  expect(screen.getByText(/Game 2 to 21/)).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-enter-score'));
  fireEvent.press(screen.getByTestId('numpad-2'));
  fireEvent.press(screen.getByTestId('numpad-1'));
  fireEvent.press(screen.getByTestId('numpad-next'));
  fireEvent.press(screen.getByTestId('numpad-1'));
  fireEvent.press(screen.getByTestId('numpad-2'));
  fireEvent.press(screen.getByTestId('tournament-score-save'));
  expect(confirm).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByText('Final score')).toBeTruthy());
  expect(api.scoreTeamTournamentFixture).toHaveBeenCalledWith(1, 10, {
    game_number: 2, team1_score: 21, team2_score: 12, correction_reason: undefined,
  });

  fireEvent.press(screen.getByTestId('tournament-game-1'));
  expect(within(screen.getByTestId('tournament-game-2')).getByText('Scored by Tournament scorer')).toBeTruthy();
  expect(within(screen.getByTestId('tournament-score-sheet')).getByText('Paused')).toBeTruthy();
  expect(screen.getByText('Resume scorekeeping')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-score-close'));
  expect(screen.getAllByTestId('tournament-fixture-10')).toHaveLength(1);
  const rowLabel = screen.getByTestId('tournament-fixture-10').props.accessibilityLabel;
  expect(rowLabel).toContain('Game 1. Paused. Player 2 / Player 3 6, Player 4 / Player 5 4');
  expect(rowLabel).toContain('Game 2. Final. Player 2 / Player 3 21, Player 4 / Player 5 12. Player 2 / Player 3 won');
  expect(screen.getByText('Tournament record · 1–0')).toBeTruthy();
  confirm.mockRestore();
});

it('requires a reason and confirms the old and new scores for the selected game', async () => {
  const event = tournamentFixture({ state: 'POOL_PLAY', viewer_team_id: 1 });
  const oldGame = { ...game(2), status: 'PLAYED' as const, team1_score: 21, team2_score: 12, winner_team_id: 1, result_match_id: 102 };
  const fixture = { ...event.fixtures[0], games: [game(1), oldGame] };
  jest.mocked(api.getTeamTournament).mockResolvedValue({ ...event, fixtures: [fixture] });
  jest.mocked(api.scoreTeamTournamentFixture).mockResolvedValue({ ...event, fixtures: [
    { ...fixture, games: [game(1), { ...oldGame, team2_score: 14 }] },
  ] });
  const confirm = jest.spyOn(Alert, 'alert');
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>);

  fireEvent.press(await screen.findByTestId('tournament-fixture-10'));
  fireEvent.press(screen.getByTestId('tournament-game-2'));
  fireEvent.press(screen.getByTestId('tournament-enter-score'));
  fireEvent.press(screen.getByTestId('numpad-next'));
  fireEvent.press(screen.getByTestId('numpad-1'));
  fireEvent.press(screen.getByTestId('numpad-4'));

  const save = screen.getByTestId('tournament-score-save');
  expect(save).toBeDisabled();
  fireEvent.changeText(screen.getByLabelText('Correction reason'), '   ');
  expect(save).toBeDisabled();
  fireEvent.changeText(screen.getByLabelText('Correction reason'), 'Checked the scoresheet');
  fireEvent.press(save);
  const [title, message, buttons] = confirm.mock.calls.at(-1)!;
  expect(title).toBe('Correct Game 2 score?');
  expect(message).toContain('Player 2 / Player 3: 21 → 21');
  expect(message).toContain('Player 4 / Player 5: 12 → 14');
  await act(async () => { buttons?.find((button) => button.text === 'Confirm correction')?.onPress?.(); });
  expect(api.scoreTeamTournamentFixture).toHaveBeenCalledWith(1, 10, {
    game_number: 2, team1_score: 21, team2_score: 14, correction_reason: 'Checked the scoresheet',
  });
  confirm.mockRestore();
});

it('shows the configured targets and the next game within one player schedule row', async () => {
  const event = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 });
  const first = { ...game(1), status: 'PLAYED' as const, team1_score: 15, team2_score: 12, winner_team_id: 1 };
  const fixture = { ...event.fixtures[0], games: [first, game(2)] };
  jest.mocked(api.getTeamTournament).mockResolvedValue({ ...event, fixtures: [fixture] });
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>);

  const row = within(await screen.findByTestId('tournament-fixture-10'));
  expect(row.getByText(/Two games to 15 and 21/)).toBeTruthy();
  expect(row.getByText('15')).toBeTruthy();
  expect(row.getByText('12')).toBeTruthy();
  expect(row.getByText('Up next')).toBeTruthy();
  expect(screen.getByTestId('tournament-fixture-10').props.accessibilityLabel).toContain('Player 2 / Player 3 won, Game 2 up next');
});

it('finishes a valid live score in one tap once syncing is complete', async () => {
  const fixture = tournamentFixture().fixtures[0];
  const keeper = {
    draft: null, loaded: true, online: true, working: false, syncing: false, needsReview: false,
    hasControl: true, message: null, takeControl: jest.fn(), adjust: jest.fn(),
    finishGame: jest.fn().mockResolvedValue(true), releaseControl: jest.fn(),
    useSyncedScore: jest.fn(), reviewLocalScore: jest.fn(), applyLocalScore: jest.fn(),
  };
  const saved = jest.fn();
  const confirm = jest.spyOn(Alert, 'alert');
  const controls = (syncing: boolean) => (
    <ThemeProvider><TournamentLiveControls keeper={{ ...keeper, syncing }} fixture={fixture}
      mayWrite first={21} second={19} rules={game(2).scoring_rules} gameNumber={2} onSaved={saved} /></ThemeProvider>
  );
  const { rerender } = render(controls(true));
  expect(screen.getByTestId('tournament-live-finish')).toBeDisabled();
  rerender(controls(false));
  fireEvent.press(screen.getByTestId('tournament-live-finish'));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(keeper.finishGame).toHaveBeenCalledTimes(1);
  expect(confirm).not.toHaveBeenCalled();
  confirm.mockRestore();
});

it('names both winners when teams split a matchup and awards a forfeit without points', async () => {
  const event = tournamentFixture({ state: 'POOL_REVIEW', viewer_team_id: 1 });
  const first = { ...game(1), status: 'PLAYED' as const, team1_score: 15, team2_score: 11, winner_team_id: 1 };
  const second = { ...game(2), status: 'FORFEIT' as const, winner_team_id: 2 };
  const fixture = { ...event.fixtures[0], status: 'FORFEIT' as const, games: [first, second] };
  jest.mocked(api.getTeamTournament).mockResolvedValue({ ...event, fixtures: [fixture] });
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>);

  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  const row = screen.getByTestId('tournament-fixture-10');
  expect(row.props.accessibilityLabel).toContain('Player 2 / Player 3 won, Game 2. Player 4 / Player 5 won by forfeit');
  expect(within(row).getByText('W')).toBeTruthy();
  expect(within(row).getByText('L')).toBeTruthy();
  fireEvent.press(row);
  expect(within(screen.getByTestId('tournament-game-1')).getByText('Won by Player 2 / Player 3')).toBeTruthy();
  expect(within(screen.getByTestId('tournament-game-2')).getByText('Won by Player 4 / Player 5')).toBeTruthy();
});

it('lets an organizer record a forfeit while another device keeps score', async () => {
  const event = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: true });
  const fixture = { ...event.fixtures[0], games: [game(1), { ...game(2), live_score: {
    active: true, generation: 1, revision: 3, team1_score: 4, team2_score: 2,
    scorer_player_id: 4, scorer_name: 'Player 4', updated_at: null,
  } }] };
  jest.mocked(api.getTeamTournament).mockResolvedValue({ ...event, fixtures: [fixture] });
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider><TournamentDetailRoute /></ThemeProvider></QueryClientProvider>);
  fireEvent.press(await screen.findByTestId('tournament-tab-schedule'));
  fireEvent.press(screen.getByTestId('tournament-fixture-10'));
  fireEvent.press(screen.getByTestId('tournament-open-forfeit'));
  expect(screen.getByLabelText('Forfeit reason')).toBeTruthy();
  expect(screen.queryByTestId('tournament-score-save')).toBeNull();
});
