'use client';

import { useState } from 'react';
import type { TeamTournament, TeamTournamentFixture } from '@beach-kings/shared';
import { fixtureFormatLabel } from '@beach-kings/shared';
import { ChevronRight } from 'lucide-react';
import TournamentPublicScoreTable from './TournamentPublicScoreTable';
import TournamentPublicStandings, { TournamentPublicFaq } from './TournamentPublicStandings';
import RouteLoadingShell from '../ui/RouteLoadingShell';
import { usePublicTeamTournament } from '../../hooks/usePublicTeamTournament';
import './TournamentPublicScreen.css';
import TeamPlayers from './TournamentTeamPlayers';
import TournamentPublicMatchDialog, { publicRulesLabel } from './TournamentPublicMatchDialog';

const VIEWS = ['Overview', 'Schedule', 'Standings', 'Bracket', 'Teams'] as const;
type EventView = typeof VIEWS[number];
const PHASE: Record<TeamTournament['state'], string> = {
  READY: 'Ready to start', POOL_PLAY: 'Pool play', POOL_REVIEW: 'Pool results in review',
  PLAYOFFS: 'Playoffs', COMPLETE: 'Complete', CANCELLED: 'Cancelled',
};
const time = (value: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
const poolName = (pool: number) => `Pool ${pool === 1 ? 'A' : 'B'}`;

function FixtureList({ event, fixtures, onSelect }: { event: TeamTournament; fixtures: readonly TeamTournamentFixture[]; onSelect: (id: number) => void }) {
  return <ol className="team-event__fixtures">{fixtures.map((match) => {
    const phase = match.phase === 'POOL' ? poolName(match.pool_number!) : match.phase === 'SEMIFINAL' ? 'Semifinal' : 'Championship';
    return <li key={match.id} className="team-event__fixture" data-testid={`public-fixture-${match.id}`}>
      <div className="team-event__fixture-heading">
        <span><strong>{time(match.scheduled_at)}</strong><span> · {match.court_name}</span></span>
        <button className="team-event__open-match" onClick={() => onSelect(match.id)}
          aria-label={`Open ${phase} match, ${time(match.scheduled_at)}, ${match.team1_label ?? 'TBD'} versus ${match.team2_label ?? 'TBD'}`}>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
      </div>
      <span className="team-event__fixture-format">{phase} · {fixtureFormatLabel(event, match)}</span>
      <TournamentPublicScoreTable event={event} fixture={match} />
      {match.referee_label && <span className="team-event__fixture-description">Refs · {match.referee_label}</span>}

    </li>;
  })}</ol>;
}

function championshipSlots(playoffs: readonly TeamTournamentFixture[]) {
  const semifinals = playoffs.filter(match => match.phase === 'SEMIFINAL')
    .sort((a, b) => a.wave_number - b.wave_number || a.court_number - b.court_number);
  if (!semifinals.length) return 'Winners of the semifinals';
  return semifinals.map((match, index) => {
    const winner = match.winner_team_id;
    if (winner != null && winner === match.team1_id && match.team1_label) return match.team1_label;
    if (winner != null && winner === match.team2_id && match.team2_label) return match.team2_label;
    return `Winner of semifinal ${index + 1}`;
  }).join(' vs. ');
}

export default function TournamentPublicScreen({ id }: { id: number }) {
  const { event, loading, error, retry } = usePublicTeamTournament(id);
  const [view, setView] = useState<EventView>('Overview');
  const [poolFilter, setPoolFilter] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = event?.fixtures.find((fixture) => fixture.id === selectedId);
  const pools = event ? [...new Set(event.teams.map((team) => team.pool_number))].sort() : [];
  const minimum = event ? Math.min(...pools.map((pool) => event.teams.filter((team) => team.pool_number === pool).length - 1)) : 0;
  const playoffs = event?.fixtures.filter((match) => match.phase !== 'POOL') ?? [];

  return <RouteLoadingShell>
    <main className="team-event">
      {loading ? <section className="team-event__loading" aria-label="Loading tournament"><div /><div /><div /></section> : !event ? <section className="team-event__empty"><h1>{error ?? 'Tournament not found.'}</h1><button onClick={retry}>Try again</button></section> : <>
        <header className="team-event__hero"><p className="team-event__eyebrow">{PHASE[event.state]}</p><h1>{event.name}</h1><p>{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(event.starts_at))} · {time(event.starts_at)}–{time(event.expected_ends_at)}</p><p>{event.location_name || 'Location not set'}{event.address ? ` · ${event.address}` : ''}</p></header>
        <nav className="team-event__views" aria-label="Tournament views">{VIEWS.map((item) => <button key={item} aria-pressed={view === item} onClick={() => { setView(item); if (item !== 'Schedule') setPoolFilter(null); }}>{item}</button>)}</nav>
        {error && <div className="team-event__refresh-error" role="status"><p>{error} Showing the last loaded results.</p><button onClick={retry}>Try again</button></div>}
        <div className="team-event__content">
          {event.state === 'CANCELLED' && <p className="team-event__notice" role="status">This tournament has been cancelled. No matches will be played.</p>}
          {view === 'Overview' && <>
            {event.state === 'COMPLETE' && <section><h2>Final placements</h2><ol className="team-event__teams">{[...event.teams].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99)).map((team) => <li key={team.id}><strong className="team-event__place">{team.placement}</strong><TeamPlayers team={team} /></li>)}</ol></section>}
            {event.arrival_notes && <section><h2>From the organizer</h2><p className="team-event__notes">{event.arrival_notes}</p></section>}
            <p className="team-event__muted">Organized by {event.director.name}</p>
            <section><h2>Current format</h2><p>{pools.length === 1 ? `One pool of ${event.teams.length}. The top two teams play the final.` : 'Two pools, followed by semifinals and a championship final.'}</p><p>{minimum} pool matches per team minimum.</p>{event.stage_formats ? <>{[...new Set(pools.map((pool) => event.teams.filter((team) => team.pool_number === pool).length))].map((size) => <p key={size}>{size}-team pools: {publicRulesLabel(event.stage_formats!.pool_by_size?.[String(size)] ?? event.stage_formats!.pool)}</p>)}<p>Playoffs: {publicRulesLabel(event.stage_formats.playoff)}</p></> : <p>One game to {event.pool_score_target}, win by two{event.pool_score_cap != null ? `, cap ${event.pool_score_cap}` : ''}.</p>}</section>
            <section><h2>Tournament FAQ</h2><TournamentPublicFaq event={event} /></section>
          </>}
          {view === 'Schedule' && <section><h2>Matches</h2><div className="team-event__filters">{[null, ...pools].map((pool) => <button key={pool ?? 'all'} aria-pressed={poolFilter === pool} onClick={() => setPoolFilter(pool)}>{pool == null ? 'All matches' : poolName(pool)}</button>)}</div><FixtureList event={event} fixtures={event.fixtures.filter((match) => poolFilter == null || match.pool_number === poolFilter)} onSelect={setSelectedId} /></section>}
          {view === 'Standings' && <TournamentPublicStandings event={event} pools={pools} onSchedule={pool => {
            setPoolFilter(pool);
            setView('Schedule');
          }} />}
          {view === 'Bracket' && event.state !== 'CANCELLED' && <section><h2>Championship bracket</h2>{playoffs.length === 0 ? <div className="team-event__waiting"><p>{event.state === 'POOL_REVIEW' ? 'Waiting for playoffs' : 'Waiting for pool play'}</p>{pools.length > 1 && <><h3>Semifinals</h3><p>TBD vs. TBD</p><p>TBD vs. TBD</p></>}<h3>Championship</h3><p>{pools.length > 1 ? championshipSlots(playoffs) : 'Top two teams in the pool'}</p></div> : <><FixtureList event={event} fixtures={playoffs} onSelect={setSelectedId} />{!playoffs.some((match) => match.phase === 'FINAL') && <div className="team-event__waiting"><h3>Championship</h3><p>{championshipSlots(playoffs)}</p></div>}</>}</section>}
          {view === 'Teams' && <section><h2>{event.teams.length} teams</h2><ol className="team-event__teams">{event.teams.map((team) => <li key={team.id}><span className="team-event__place">{team.seed}</span><TeamPlayers team={team} /><span className="team-event__muted">{poolName(team.pool_number)}</span></li>)}</ol></section>}
        </div>
        {selected && <TournamentPublicMatchDialog event={event} fixture={selected} onClose={() => setSelectedId(null)} />}
      </>}
    </main>
  </RouteLoadingShell>;
}
