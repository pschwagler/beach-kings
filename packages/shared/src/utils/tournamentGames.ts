import type { TeamTournamentFixture, TeamTournamentFixtureGame } from '../types/teamTournament';

/** Older snapshots include the one game's result directly on the fixture. */
export function fixtureGames(fixture: TeamTournamentFixture): readonly (TeamTournamentFixtureGame | TeamTournamentFixture)[] {
  return fixture.games?.length ? fixture.games : [fixture];
}

export function poolGameProgressLabel(games: readonly (TeamTournamentFixtureGame | TeamTournamentFixture)[]): string {
  const complete = games.filter((game) => game.status !== 'SCHEDULED').length;
  return `${complete} of ${games.length} pool ${games.length === 1 ? 'game' : 'games'} complete`;
}

type FixtureGame = TeamTournamentFixtureGame | TeamTournamentFixture;

export function gameStatusLabel(game: FixtureGame): 'Final' | 'Forfeit' | 'Live' | 'Paused' | 'Pending' {
  if (game.status === 'PLAYED') return 'Final';
  if (game.status === 'FORFEIT') return 'Forfeit';
  if (game.live_score) return game.live_score.active ? 'Live' : 'Paused';
  return 'Pending';
}

export function gameWinnerSide(fixture: TeamTournamentFixture, game: FixtureGame): 1 | 2 | null {
  if (game.status === 'SCHEDULED') return null;
  if (game.winner_team_id != null) {
    if (game.winner_team_id === fixture.team1_id) return 1;
    if (game.winner_team_id === fixture.team2_id) return 2;
  }
  if (game.status !== 'PLAYED' || game.team1_score == null || game.team2_score == null || game.team1_score === game.team2_score) return null;
  return game.team1_score > game.team2_score ? 1 : 2;
}
