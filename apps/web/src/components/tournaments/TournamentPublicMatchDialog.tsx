import { useEffect, useRef } from 'react';
import { fixtureFormatLabel, fixtureGames, tournamentFormatLabel } from '@beach-kings/shared';
import { X } from 'lucide-react';
import TournamentPublicScoreTable from './TournamentPublicScoreTable';
import type { TeamTournament, TeamTournamentFixture, TournamentStageFormat } from '@beach-kings/shared';
import TournamentTeamPlayers from './TournamentTeamPlayers';

export function publicRulesLabel(rules: TournamentStageFormat): string {
  return tournamentFormatLabel(rules)
    + ` · win by ${rules.win_by}${rules.cap != null ? ` · cap ${rules.cap}` : ''}`;
}

export default function TournamentPublicMatchDialog({ event, fixture, onClose }: {
  event: TeamTournament;
  fixture: TeamTournamentFixture;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  const ref = event.teams.find((team) => team.id === fixture.referee_team_id);
  const open = fixture.status === 'SCHEDULED' && !['COMPLETE', 'CANCELLED'].includes(event.state);
  const games = fixtureGames(fixture);
  const poolSize = event.teams.filter(team => team.pool_number === fixture.pool_number).length;
  const stage = fixture.phase === 'POOL'
    ? event.stage_formats?.pool_by_size?.[String(poolSize)] ?? event.stage_formats?.pool
    : event.stage_formats?.playoff;
  const rules = fixture.scoring_rules ?? fixture.games?.[0]?.scoring_rules ?? stage;
  const winBy = rules?.win_by ?? 2;
  const cap = rules ? rules.cap : event.pool_score_cap;
  const phase = fixture.phase === 'POOL' ? `Pool ${fixture.pool_number === 1 ? 'A' : 'B'}` : fixture.phase === 'SEMIFINAL' ? 'Semifinal' : 'Championship';
  const time = (value: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
  const scorekeepers = games.flatMap((game) => {
    const name = game.status === 'PLAYED' ? ('scorer_name' in game && game.scorer_name) : game.live_score?.scorer_name;
    return name ? [{ number: 'game_number' in game ? game.game_number : 1, name }] : [];
  });
  return <dialog ref={dialog} className="team-event__match-dialog" aria-labelledby="public-match-title" onCancel={(event) => {
    event.preventDefault(); onClose();
  }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div>
      <header className="team-event__match-header">
        <div><p>{phase} · {fixture.court_name}</p><h2 id="public-match-title">Match details</h2></div>
        <button className="team-event__close-match" autoFocus onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
        <div className="team-event__match-time">{time(fixture.scheduled_at)}{fixture.scheduled_end_at && `–${time(fixture.scheduled_end_at)}`}</div>
      </header>
      <div className="team-event__match-dialog-content">
        <p className="team-event__match-rules"><strong>{fixtureFormatLabel(event, fixture)}</strong> · win by {winBy}{cap != null && ` · cap ${cap}`}</p>
        <TournamentPublicScoreTable event={event} fixture={fixture} detailed />
        {fixture.resolution_note && <p className="team-event__notice">{fixture.resolution_note}</p>}
        {scorekeepers.length > 0 && <section className="team-event__match-section">
          <h3>Scorekeepers</h3>
          {scorekeepers.map(({ number, name }) => <p key={number}>{games.length > 1 && <span>Game {number} · </span>}{name}</p>)}
        </section>}
        {(ref || open) && <section className="team-event__match-section"><h3>Referees</h3>
          {ref ? <TournamentTeamPlayers team={ref} /> : <p>{event.team_refereeing_enabled ? 'Ref team needed' : 'Player refereeing is off'}</p>}
        </section>}
      </div>
    </div>
  </dialog>;
}
