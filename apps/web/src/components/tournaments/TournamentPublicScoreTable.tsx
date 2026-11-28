import { Check } from 'lucide-react';
import { fixtureGames, gameStatusLabel, gameWinnerSide, secondGameUpNext } from '@beach-kings/shared';
import type { TeamTournament, TeamTournamentFixture, TeamTournamentFixtureGame } from '@beach-kings/shared';
import TournamentTeamPlayers from './TournamentTeamPlayers';

function GameScoreCell({ fixture, game, side, name }: {
  fixture: TeamTournamentFixture;
  game: TeamTournamentFixtureGame | TeamTournamentFixture;
  side: 1 | 2;
  name: string;
}) {
  const number = 'game_number' in game ? game.game_number : 1;
  const winner = gameWinnerSide(fixture, game);
  const won = winner === side;
  const source = game.status === 'SCHEDULED' ? game.live_score : game;
  const points = side === 1 ? source?.team1_score : source?.team2_score;
  let value = String(points ?? '—');
  let description = points == null ? 'no score' : `${points}${won ? ', winner' : ''}`;
  if (game.status === 'FORFEIT') {
    value = winner == null ? '—' : won ? 'W' : 'L';
    description = winner == null ? 'forfeit' : won ? 'won by forfeit' : 'loss by forfeit';
  }
  return <td aria-label={`Game ${number}, ${name}: ${description}`}>
    <span className={won ? 'team-event__score-value team-event__score-winner' : 'team-event__score-value'} aria-hidden="true">
      {won && <Check size={13} strokeWidth={3} />}{value}
    </span>
  </td>;
}

export default function TournamentPublicScoreTable({ event, fixture, detailed = false }: {
  event: TeamTournament;
  fixture: TeamTournamentFixture;
  detailed?: boolean;
}) {
  const games = fixtureGames(fixture);
  const showScores = detailed || games.some(game => game.status !== 'SCHEDULED' || game.live_score);
  const first = fixture.team1_label ?? 'TBD';
  const second = fixture.team2_label ?? 'TBD';

  if (!showScores) return <div className="team-event__pending-teams"><strong>{first}</strong><strong>{second}</strong></div>;

  const targets = games.map(game => game.scoring_rules?.targets[0]);
  const distinctTargets = detailed && new Set(targets).size > 1;
  return <table className="team-event__score-table" aria-live={detailed ? 'polite' : undefined} aria-label={`Scores for ${first} versus ${second}`}>
    <thead><tr>
      <th scope="col">Team</th>
      {games.map((game) => {
        const number = 'game_number' in game ? game.game_number : 1;
        let status: string = gameStatusLabel(game);
        if (status === 'Pending' && event.state === 'CANCELLED') status = 'Cancelled';
        else if (number === 2 && secondGameUpNext(fixture)) status = 'Up next';
        return <th scope="col" key={number} aria-label={`Game ${number}${distinctTargets && game.scoring_rules ? ` to ${game.scoring_rules.targets[0]}` : ''}, ${status}`}>
          <span>{games.length === 1 ? 'Score' : `Game ${number}`}{distinctTargets && game.scoring_rules && ` · to ${game.scoring_rules.targets[0]}`}</span>
          <small className={game.live_score?.active && game.status === 'SCHEDULED' ? 'team-event__score-live' : undefined}>
            {status}
          </small>
        </th>;
      })}
    </tr></thead>
    <tbody>{([1, 2] as const).map(side => {
      const name = side === 1 ? first : second;
      const teamId = side === 1 ? fixture.team1_id : fixture.team2_id;
      const team = detailed && event.teams.find(candidate => candidate.id === teamId);
      return <tr key={side}>
        <th scope="row">{team ? <TournamentTeamPlayers team={team} /> : name}</th>
        {games.map(game => <GameScoreCell key={'game_number' in game ? game.game_number : 1}
          fixture={fixture} game={game} side={side} name={name} />)}
      </tr>;
    })}</tbody>
  </table>;
}
