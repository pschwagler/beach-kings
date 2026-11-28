import type { TeamTournamentFixture, TournamentGameNumber } from '@beach-kings/shared';

import { gameStatusLabel, gameWinnerSide } from '@beach-kings/shared';

export { fixtureGames } from '@beach-kings/shared';

export function fixtureGame(fixture: TeamTournamentFixture, gameNumber?: TournamentGameNumber) {
  return fixture.games?.find((game) => game.game_number === gameNumber) ?? fixture;
}

export function gameScoreLabel(game: ReturnType<typeof fixtureGame>): string {
  if (game.status === 'FORFEIT') return 'Forfeit';
  if (game.status === 'PLAYED') return `Final · ${game.team1_score}–${game.team2_score}`;
  if (game.live_score) {
    return `${game.live_score.active ? 'Live' : 'Paused'} · ${game.live_score.team1_score}–${game.live_score.team2_score}`;
  }
  return 'Pending';
}


export function winningTeamLabel(fixture: TeamTournamentFixture, game: ReturnType<typeof fixtureGame>) {
  const side = gameWinnerSide(fixture, game);
  if (side === 1) return fixture.team1_label ?? 'Team 1';
  if (side === 2) return fixture.team2_label ?? 'Team 2';
  return null;
}

export function gameResultDescription(fixture: TeamTournamentFixture, game: ReturnType<typeof fixtureGame>) {
  const winner = winningTeamLabel(fixture, game);
  if (game.status === 'FORFEIT') return winner ? `${winner} won by forfeit` : 'Forfeit';
  const score = game.status === 'PLAYED' ? game : game.live_score;
  if (!score) return gameStatusLabel(game);
  const points = `${fixture.team1_label ?? 'Team 1'} ${score.team1_score}, ${fixture.team2_label ?? 'Team 2'} ${score.team2_score}`;
  return [gameStatusLabel(game), points, winner && `${winner} won`].filter(Boolean).join('. ');
}
