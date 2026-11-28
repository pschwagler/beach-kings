import { fireEvent, render, screen } from '@testing-library/react';
import { vi, it, expect, beforeAll } from 'vitest';
import TournamentPublicMatchDialog from '../TournamentPublicMatchDialog';
import { tournamentFixture } from '../../../../../mobile/test-support/tournamentFixture';
import type { TeamTournamentFixtureGame } from '@beach-kings/shared';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

it('shows a final and a live second game in the same matchup, with separate scorers and targets', () => {
  const event = tournamentFixture();
  const rules = { kind: 'single_set' as const, win_by: 2 as const, targets: [15], cap: null };
  const first: TeamTournamentFixtureGame = { game_number: 1, status: 'PLAYED', scoring_rules: rules,
    team1_score: 15, team2_score: 11, winner_team_id: 1, result_match_id: 12, scorer_name: 'First referee' };
  const second: TeamTournamentFixtureGame = { ...first, game_number: 2, status: 'SCHEDULED',
    scoring_rules: { ...rules, targets: [21] }, team1_score: null, team2_score: null, winner_team_id: null, result_match_id: null,
    live_score: { team1_score: 9, team2_score: 13, active: true, updated_at: null, revision: 3, generation: 1, scorer_name: 'Second referee', scorer_player_id: null } };
  const close = vi.fn();
  render(<TournamentPublicMatchDialog event={event} fixture={{ ...event.fixtures[0],
    scoring_rules: { ...rules, kind: 'two_sets', targets: [15, 21] }, games: [first, second] }} onClose={close} />);
  expect(screen.getByRole('columnheader', {name: 'Game 1 to 15, Final'})).toBeVisible();
  expect(screen.getByRole('columnheader', {name: 'Game 2 to 21, Live'})).toBeVisible();
  expect(screen.getByText('First referee')).toBeVisible();
  expect(screen.getByText('Second referee')).toBeVisible();
  expect(screen.getByText('Game 1 · to 15')).toBeVisible();
  expect(screen.getByText('Game 2 · to 21')).toBeVisible();
  expect(screen.getByRole('cell', {name:'Game 1, Player 2 / Player 3: 15, winner'})).toBeVisible();
  expect(screen.getByRole('cell', {name:'Game 2, Player 4 / Player 5: 13'})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: 'Close'}));
  expect(close).toHaveBeenCalledOnce();
});

it('shows referee history for a played game and hides an empty assignment after a forfeit', () => {
  const event = tournamentFixture({team_refereeing_enabled: true});
  const fixture = { ...event.fixtures[0], status: 'FORFEIT' as const };
  const { rerender } = render(<TournamentPublicMatchDialog event={event} fixture={fixture} onClose={vi.fn()} />);
  expect(screen.queryByText('Ref team needed')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', {name: 'Referees'})).not.toBeInTheDocument();
  rerender(<TournamentPublicMatchDialog event={event} fixture={{...fixture, referee_team_id: 3}} onClose={vi.fn()} />);
  expect(screen.getByRole('heading', {name: 'Referees'})).toBeVisible();
  expect(screen.getByText('Player 6')).toBeVisible();
});

it('marks the winning team in each column for a split, then renders W/L for an administrative result', () => {
  const event = tournamentFixture();
  const fixture = event.fixtures[0];
  const first: TeamTournamentFixtureGame = {
    game_number: 1, status: 'PLAYED', scoring_rules: { kind: 'single_set', win_by: 2, targets: [21], cap: null },
    team1_score: 21, team2_score: 18, winner_team_id: fixture.team1_id, result_match_id: 12,
  };
  const second: TeamTournamentFixtureGame = {
    ...first, game_number: 2, team1_score: 17, team2_score: 21, winner_team_id: fixture.team2_id, result_match_id: 13,
  };
  const props = { event, onClose: vi.fn() };
  const { rerender } = render(<TournamentPublicMatchDialog {...props} fixture={{...fixture, games: [first, second]}} />);
  expect(screen.getByRole('cell', { name: `Game 1, ${fixture.team1_label}: 21, winner` })).toHaveTextContent('21');
  expect(screen.getByRole('cell', { name: `Game 2, ${fixture.team2_label}: 21, winner` })).toHaveTextContent('21');

  const forfeited: TeamTournamentFixtureGame = { ...second, status: 'FORFEIT', team1_score: null, team2_score: null, result_match_id: null };
  rerender(<TournamentPublicMatchDialog {...props} fixture={{...fixture, status: 'FORFEIT', games: [first, forfeited]}} />);
  expect(screen.getByRole('cell', { name: `Game 2, ${fixture.team2_label}: won by forfeit` })).toHaveTextContent('W');
  expect(screen.getByRole('cell', { name: `Game 2, ${fixture.team1_label}: loss by forfeit` })).toHaveTextContent('L');
});
