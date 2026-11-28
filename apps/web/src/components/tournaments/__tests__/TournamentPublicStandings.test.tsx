import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { TeamTournamentFixtureGame } from '@beach-kings/shared';
import { tournamentFixture } from '../../../../../mobile/test-support/tournamentFixture';
import { usePublicTeamTournament } from '../../../hooks/usePublicTeamTournament';
import TournamentPublicScreen from '../TournamentPublicScreen';

vi.mock('../../../hooks/usePublicTeamTournament', () => ({ usePublicTeamTournament: vi.fn() }));
vi.mock('../../ui/RouteLoadingShell', () => ({ default: ({children}: {children: ReactNode}) => children }));

it('counts a completed game before the rest of its matchup finishes', () => {
  const event = tournamentFixture({ state: 'POOL_PLAY' });
  const [grouped, single] = event.fixtures;
  const first: TeamTournamentFixtureGame = {
    game_number: 1, status: 'PLAYED', scoring_rules: { kind: 'single_set', targets: [21], cap: null, win_by: 2 },
    team1_score: 21, team2_score: 19, winner_team_id: grouped.team1_id, result_match_id: 8,
  };
  const second: TeamTournamentFixtureGame = {
    ...first, game_number: 2, status: 'SCHEDULED',
    team1_score: null, team2_score: null, winner_team_id: null, result_match_id: null,
  };
  vi.mocked(usePublicTeamTournament).mockReturnValue({
    event: { ...event, fixtures: [{ ...grouped, games: [first, second] }, { ...single, status: 'FORFEIT' }] },
    loading: false, error: null, retry: vi.fn(),
  });
  render(<TournamentPublicScreen id={event.id} />);
  fireEvent.click(screen.getByRole('button', { name: 'Standings' }));
  expect(screen.getByText('2 of 3 pool games complete')).toBeVisible();
});

it('places a decided semifinal winner in the championship before the other semifinal finishes', () => {
  const event = tournamentFixture({ state: 'PLAYOFFS' });
  const [first, second] = event.fixtures;
  vi.mocked(usePublicTeamTournament).mockReturnValue({
    event: { ...event, fixtures: [
      { ...second, phase: 'SEMIFINAL' },
      { ...first, phase: 'SEMIFINAL', status: 'FORFEIT', winner_team_id: first.team2_id },
    ] },
    loading: false, error: null, retry: vi.fn(),
  });
  render(<TournamentPublicScreen id={event.id} />);
  fireEvent.click(screen.getByRole('button', { name: 'Bracket' }));
  expect(screen.getByText(`${first.team2_label} vs. Winner of semifinal 2`)).toBeVisible();
});

it('shares a contested rank, explains the playoff spot, and opens the tie rules directly', () => {
  const event = tournamentFixture({
    state: 'POOL_REVIEW', pool_complete: { '1': true }, unresolved_pool_ties: { '1': [[2, 3]] },
    playoff_ties: { '1': [{team_ids: [2, 3], first_place: 2, spots: 1}] },
  });
  vi.mocked(usePublicTeamTournament).mockReturnValue({event, loading: false, error: null, retry: vi.fn()});
  render(<TournamentPublicScreen id={event.id} />);
  fireEvent.click(screen.getByRole('button', {name: 'Standings'}));
  expect(screen.getAllByRole('cell', {name: 'Tied for place 2'})).toHaveLength(2);
  expect(screen.getAllByText('T2')).toHaveLength(2);
  expect(screen.getByText('1 playoff spot for 2 teams')).toBeVisible();
  expect(screen.getByRole('table').querySelector('.team-event__cutoff')).toBeNull();
  const disclosure = screen.getByText('How are ties broken?');
  fireEvent.click(disclosure);
  expect(disclosure.closest('details')).toHaveAttribute('open');
});

it('keeps the qualification divider for a seeding-only tie and for lower shared places', () => {
  const event = tournamentFixture({
    state: 'POOL_REVIEW', pool_complete: {'1': true}, unresolved_pool_ties: {'1': [[1, 2], [3, 4]]},
    playoff_ties: {'1': [{team_ids: [1, 2], first_place: 1, spots: 2}]},
  });
  vi.mocked(usePublicTeamTournament).mockReturnValue({event, loading: false, error: null, retry: vi.fn()});
  render(<TournamentPublicScreen id={event.id} />);
  fireEvent.click(screen.getByRole('button', {name:'Standings'}));
  expect(screen.getByText('Both teams advance · playoff order pending')).toBeVisible();
  expect(screen.getAllByText('T3')).toHaveLength(2);
  expect(screen.getByRole('table').querySelector('.team-event__cutoff')).toHaveTextContent('T3');
  expect(screen.getByText(/Teams tied below the playoff places/)).toBeVisible();
});

it.each([
  ['manual', [2,3], 'Courtside decision'],
  ['random', [2,3], 'Coin flip'],
  ['random', [2,3,4], 'Random draw'],
] as const)('credits the recorded %s decision for %j and names the advancing team', (method, ids, label) => {
  const event = tournamentFixture({state:'PLAYOFFS', pool_complete:{'1':true}, playoff_ties:{},
    tie_resolutions:{'1':[{method, team_ids:ids, first_place:2, selected_team_ids:[2]}]}});
  vi.mocked(usePublicTeamTournament).mockReturnValue({event, loading: false, error: null, retry: vi.fn()});
  render(<TournamentPublicScreen id={event.id} />);
  fireEvent.click(screen.getByRole('button', {name:'Standings'}));
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.getByRole('list', {name:'Pool places decided by this tiebreak'})).toHaveTextContent('2nd in pool Player 4 / Player 5');
});

it('shows pool guidance on Overview and avoids declaring a playoff decision during live play', () => {
  const event = tournamentFixture({state:'POOL_PLAY'});
  const liveEvent = {...event, standing_ties: {'1': [[3, 4]]}, fixtures: [{...event.fixtures[0], status: 'PLAYED' as const}]};
  vi.mocked(usePublicTeamTournament).mockReturnValue({event:liveEvent, loading:false, error:null, retry:vi.fn()});
  render(<TournamentPublicScreen id={event.id} />);
  expect(screen.getByRole('heading',{name:'Tournament FAQ'})).toBeVisible();
  const rules = screen.getByText('How are ties broken?');
  fireEvent.click(rules);
  expect(rules.closest('details')).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', {name:'Standings'}));
  expect(screen.getByText('Live standings · Top two advance to the final.')).toBeVisible();
  expect(screen.getAllByRole('cell', {name: 'Tied for place 3'})).toHaveLength(2);
  expect(screen.queryByText(/organizer can record the courtside decision/)).not.toBeInTheDocument();
});
