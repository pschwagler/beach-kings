import {
  fixtureGames, playoffTies, poolGameProgressLabel, poolRankLabel, showAdvancementCutoff,
  tieStakes, tournamentFaq, type TeamTournament,
} from '@beach-kings/shared';
import { ChevronDown } from 'lucide-react';
import TournamentTeamPlayers from './TournamentTeamPlayers';

export function TournamentPublicFaq({event, tiesOnly = false}: {event: TeamTournament; tiesOnly?: boolean}) {
  const questions = tournamentFaq(event);
  return <div className="team-event__faq">
    {(tiesOnly ? questions.slice(-1) : questions).map(({question, answer}) => <details key={question}>
      <summary>{question}<ChevronDown size={16} aria-hidden="true" /></summary>
      <p>{answer}</p>
    </details>)}
  </div>;
}

function PoolStandings({event, pool, destination, onSchedule}: {
  event: TeamTournament;
  pool: number;
  destination: string;
  onSchedule: (pool: number) => void;
}) {
  const key = String(pool);
  const name = `Pool ${pool === 1 ? 'A' : 'B'}`;
  const rows = event.standings[key] ?? [];
  const teams = new Map(event.teams.map(team => [team.id, team]));
  const games = event.fixtures.filter(match => match.phase === 'POOL' && match.pool_number === pool).flatMap(fixtureGames);
  const complete = event.pool_complete[key];
  const started = games.some(game => game.status !== 'SCHEDULED');
  const active = event.state !== 'CANCELLED';
  const ties = complete && active ? playoffTies(event, pool) : [];
  const decisions = event.tie_resolutions?.[key] ?? [];
  const legacyDecision = (event.pool_tiebreaks[key]?.length ?? 0) > 0 && event.tie_resolutions == null;
  const lowerTie = complete && (event.unresolved_pool_ties[key] ?? []).some(ids =>
    ids.length > 1 && ids.every(id => rows.findIndex(row => row.team_id === id) >= 2));
  const cutoff = active && showAdvancementCutoff(event, pool);
  const provisional = !complete && active && started;
  return <section className="team-event__pool" aria-labelledby={`public-pool-${pool}`}>
    <div className="team-event__section-heading"><h2 id={`public-pool-${pool}`}>{name}</h2>
      <span>{complete ? 'Pool play complete' : poolGameProgressLabel(games)}</span>
    </div>
    {active && <p className="team-event__pool-stakes">{provisional && 'Live standings · '}Top two advance to {destination}.</p>}
    {ties.map(tie => <div className="team-event__tie-note" key={tie.first_place}>
      <strong>{tieStakes(tie)}</strong>
      <p>{event.state === 'POOL_PLAY' ? 'The organizer resolves this tie when all pools finish.' : `The organizer can record the courtside decision or ${tie.team_ids.length === 2 ? 'flip a coin' : 'use a random draw'} before playoffs.`}</p>
    </div>)}
    <table className="team-event__standings"><caption className="team-event__sr-only">{name} standings</caption>
      <thead><tr><th scope="col">Place</th><th scope="col">Team</th><th scope="col">W–L</th><th scope="col">Pts +/−</th></tr></thead>
      <tbody>{rows.map((row, index) => {
        const team = teams.get(row.team_id);
        const rank = !started && !complete ? '—' : poolRankLabel(event, pool, row.team_id);
        return team && <tr key={row.team_id} className={cutoff && index === 2 ? 'team-event__cutoff' : undefined}>
          <td aria-label={rank.startsWith('T') ? `Tied for place ${rank.slice(1)}` : undefined}>{rank}</td>
          <td><TournamentTeamPlayers team={team} /></td>
          <td>{row.wins}–{row.losses}</td><td>{row.point_difference > 0 ? '+' : ''}{row.point_difference}</td>
        </tr>;
      })}</tbody>
    </table>
    {lowerTie && <p className="team-event__tie-secondary">Teams tied below the playoff places share their pool rank.</p>}
    {decisions.map(decision => <div className="team-event__tie-history" key={decision.team_ids.join('-')}>
      <strong>{decision.method === 'manual' ? 'Courtside decision' : decision.team_ids.length === 2 ? 'Coin flip' : 'Random draw'}</strong>
      <p>{decision.selected_team_ids.length === decision.team_ids.length
        ? `Both teams advance to ${destination}. This decision set their pool order.`
        : `Qualified for ${destination}`}</p>
      <ol start={decision.first_place} aria-label="Pool places decided by this tiebreak">
        {decision.selected_team_ids.map((id, index) => {
          const place = decision.first_place + index;
          return <li key={id}><span>{place === 1 ? '1st' : '2nd'} in pool</span> {teams.get(id)?.players.map(player => player.name).join(' / ')}</li>;
        })}
      </ol>
    </div>)}
    {legacyDecision && <p className="team-event__tie-secondary">The organizer resolved the tied pool order.</p>}
    <button className="team-event__text-link" onClick={() => onSchedule(pool)}>View {name} matches →</button>
  </section>;
}

export default function TournamentPublicStandings({event, pools, onSchedule}: {
  event: TeamTournament;
  pools: number[];
  onSchedule: (pool: number) => void;
}) {
  return <>
    {pools.map(pool => <PoolStandings key={pool} event={event} pool={pool} destination={pools.length > 1 ? 'the semifinals' : 'the final'} onSchedule={onSchedule} />)}
    <TournamentPublicFaq event={event} tiesOnly />
  </>;
}
