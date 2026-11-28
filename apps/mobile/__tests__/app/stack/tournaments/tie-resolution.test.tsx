import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { TeamTournament, TournamentPlayoffTie, TournamentTieResolution } from '@beach-kings/shared';
import ThemeProvider from '@/contexts/ThemeContext';
import { TournamentStandings } from '@/components/screens/Tournaments/TournamentCompetitionViews';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';

let mockReduceMotion = false;
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => mockReduceMotion }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));

const pair: TournamentPlayoffTie = { team_ids: [2, 3], first_place: 2, spots: 1 };
function eventWith(tie = pair) {
  return tournamentFixture({ state: 'POOL_PLAY', pool_complete: { '1': true },
    playoff_ties: { '1': [tie] }, unresolved_pool_ties: { '1': [tie.team_ids] } });
}

function saved(event: TeamTournament, result: TournamentTieResolution): TeamTournament {
  return { ...event, playoff_ties: {}, unresolved_pool_ties: {}, tie_resolutions: { '1': [result] } };
}

const save = jest.fn();
function scene(event: TeamTournament) {
  return <ThemeProvider><TournamentStandings event={event} onPool={jest.fn()} onTeam={jest.fn()} onResolve={save} /></ThemeProvider>;
}
beforeEach(() => { save.mockReset(); mockReduceMotion = false; });

it('offers each tied team and the coin, and submits the precise manually selected team', async () => {
  const event = eventWith();
  save.mockResolvedValue(event);
  render(scene(event));
  expect(screen.getAllByText('T2')).toHaveLength(2);
  expect(screen.queryByText('Advancement cutoff')).toBeNull();
  fireEvent.press(screen.getByText('Resolve playoff tie'));
  expect(screen.getByText('Use a coin flip')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Player 4 / Player 5' }));
  await act(async () => { fireEvent.press(screen.getByText('Confirm selection')); });
  expect(save).toHaveBeenCalledWith(1, { ...pair, method: 'manual', selected_team_ids: [2] });
});

it('waits for the server outcome and reveals the stored side immediately with reduced motion', async () => {
  const event = eventWith();
  mockReduceMotion = true;
  let respond!: () => void;
  const resolved = saved(event, { ...pair, method: 'random', selected_team_ids: [3] });
  save.mockImplementation(() => new Promise<TeamTournament>(done => { respond = () => done(resolved); }));
  const view = render(scene(event));
  fireEvent.press(screen.getByText('Resolve playoff tie'));
  fireEvent.press(screen.getByText('Use a coin flip'));
  fireEvent.press(screen.getByText('Flip the coin'));
  expect(screen.queryByText('Didn’t qualify')).toBeNull();
  expect(screen.queryByText('Flipping the coin…')).toBeNull();
  expect(save).toHaveBeenCalledWith(1, { ...pair, method: 'random' });
  await act(async () => { respond(); });
  view.rerender(scene(resolved));
  expect(screen.getByRole('header', { name: 'Tails' })).toBeTruthy();
  expect(screen.getByText('Heads · Didn’t qualify')).toBeTruthy();
  expect(screen.getByText('Tails · Pool A #2 seed · Advances')).toBeTruthy();
  expect(screen.queryByText('Watch replay')).toBeNull();
});

it('allows a spectator to replay a saved toss and never writes on replay', () => {
  const event = saved({ ...eventWith(), viewer_is_director: false },
    { ...pair, method: 'random', selected_team_ids: [2] });
  render(scene(event));
  expect(screen.queryByText('Resolve playoff tie')).toBeNull();
  fireEvent.press(screen.getByText('View coin toss'));
  fireEvent.press(screen.getByText('Watch replay'));
  expect(screen.getByText('Flipping the coin…')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('selects only the available seeds in a three-team tie and offers a draw', async () => {
  const tie = { team_ids: [1, 2, 3], first_place: 1, spots: 2 };
  const event = eventWith(tie);
  save.mockResolvedValue(event);
  render(scene(event));
  fireEvent.press(screen.getByText('Resolve playoff tie'));
  expect(screen.queryByText('Use a coin flip')).toBeNull();
  expect(screen.getByText('Use a random draw')).toBeTruthy();
  fireEvent.press(screen.getByText('Choose playoff order'));
  fireEvent.press(screen.getByRole('button', { name: 'Player 6 / Player 7' }));
  expect(screen.getByText('Confirm selection')).toBeDisabled();
  fireEvent.press(screen.getByRole('button', { name: 'Player 2 / Player 3' }));
  await act(async () => { fireEvent.press(screen.getByText('Confirm selection')); });
  expect(save).toHaveBeenCalledWith(1, { ...tie, method: 'manual', selected_team_ids: [3, 1] });
});

it('keeps qualifier and tie actions provisional until the pool is complete', () => {
  const event = eventWith();
  const view = render(scene({ ...event, pool_complete: { '1': false } }));
  expect(screen.queryByText('Resolve playoff tie')).toBeNull();
  expect(screen.queryByText('Advancement cutoff')).toBeNull();
  view.rerender(scene({ ...event, viewer_is_director: false }));
  expect(screen.getByText('Awaiting the organizer’s tiebreak.')).toBeTruthy();
  fireEvent.press(screen.getByText('How are ties broken?'));
  expect(screen.getByRole('button', { name: 'How are ties broken?' })).toHaveAccessibilityState({ expanded: true });
});

it('assigns both seeds when both teams advance and never labels a team eliminated', async () => {
  const tie = { team_ids: [1, 2], first_place: 1, spots: 2 };
  const event = eventWith(tie);
  save.mockResolvedValue(event);
  const view = render(scene(event));
  fireEvent.press(screen.getByText('Resolve playoff tie'));
  fireEvent.press(screen.getByRole('button', { name: 'Player 4 / Player 5' }));
  await act(async () => { fireEvent.press(screen.getByText('Confirm selection')); });
  expect(save).toHaveBeenCalledWith(1, { ...tie, method: 'manual', selected_team_ids: [2, 1] });
  view.rerender(scene(saved(event, { ...tie, method: 'manual', selected_team_ids: [2, 1] })));
  expect(screen.getByText('Pool A #1 seed')).toBeTruthy();
  expect(screen.getByText('Pool A #2 seed')).toBeTruthy();
  expect(screen.queryByText(/didn’t qualify/i)).toBeNull();
});
