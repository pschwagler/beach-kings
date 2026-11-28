import type { TeamTournament, TeamTournamentFixture } from '@beach-kings/shared';

/** Round-robin match count for each pool, rather than the whole tournament. */
export function poolMatchSummary(teamCount: number): string {
  const sizes = teamCount <= 5 ? [teamCount] : [Math.ceil(teamCount / 2), Math.floor(teamCount / 2)];
  const counts = sizes.map(size => size * (size - 1) / 2);
  const minimum = Math.min(...counts);
  const maximum = Math.max(...counts);
  return `${minimum === maximum ? minimum : `${minimum}–${maximum}`} matches per pool`;
}

export function tournamentPhaseTimes(startsAt: Date, poolMinutes: number, endsAt: string) {
  const format = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const poolEndsAt = new Date(startsAt.getTime() + poolMinutes * 60_000);
  return {
    poolPlay: `${format.format(startsAt)}–${format.format(poolEndsAt)}`,
    playoffs: `${format.format(poolEndsAt)}–${format.format(new Date(endsAt))}`,
  };
}

/** Retain the event's local calendar date when creating its backing session. */
export function serializeTournamentStart(value: Date): string {
  const pad = (part: number) => String(part).padStart(2, '0');
  const offset = -value.getTimezoneOffset();
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** Keep score affordances aligned with the server's phase boundaries. */
export function isFixtureOpen(event: TeamTournament, fixture: TeamTournamentFixture): boolean {
  if (fixture.team1_id == null || fixture.team2_id == null) return false;
  if (fixture.phase === 'POOL') return event.state === 'POOL_PLAY' || event.state === 'POOL_REVIEW';
  if (event.state !== 'PLAYOFFS') return false;
  if (fixture.phase === 'FINAL') return true;
  const final = event.fixtures.find(row => row.phase === 'FINAL');
  return !final || (final.status === 'SCHEDULED' && !final.live_score && !final.games?.some(game => game.live_score));
}

/** Explain the gap after a player's last assigned match without implying an error. */
export function playerWaitingState(event: TeamTournament, teamId: number) {
  if (event.state === 'POOL_PLAY') return { title: 'Your pool matches are finished', detail: 'Other pool matches are still in progress. Follow Standings for playoff qualification.' };
  if (event.state === 'POOL_REVIEW') return { title: 'Waiting for playoff matchups', detail: 'Pool results are in. The organizer will review standings and start playoffs.' };
  if (event.state === 'PLAYOFFS' && event.fixtures.some((match) => match.phase === 'FINAL' && match.status !== 'SCHEDULED')) {
    return { title: 'Waiting for final results', detail: 'The championship is finished. Final placements appear when the organizer publishes results.' };
  }
  const wonSemi = event.fixtures.some((match) => match.phase === 'SEMIFINAL' && match.winner_team_id === teamId);
  if (event.state === 'PLAYOFFS' && wonSemi && !event.fixtures.some((match) => match.phase === 'FINAL')) {
    return { title: 'You’re through to the final', detail: 'Your championship match appears when the other semifinal finishes.' };
  }
  return { title: 'Your matches are finished', detail: 'Follow the remaining matches in Bracket. Your final placement appears when the organizer publishes results.' };
}

/** Preview the supported template using the same round/wave rules as scheduling. */
export function tournamentPlan(teamCount: number, areaCount: number, slotMinutes: number) {
  const sizes = teamCount <= 5 ? [teamCount] : [Math.ceil(teamCount / 2), Math.floor(teamCount / 2)];
  const rounds = Math.max(...sizes.map((size) => size % 2 === 0 ? size - 1 : size));
  const pairsPerRound = sizes.reduce((sum, size) => sum + Math.floor(size / 2), 0);
  const poolWaves = rounds * Math.ceil(pairsPerRound / areaCount);
  const playoffWaves = sizes.length === 1 ? 1 : areaCount > 1 ? 2 : 3;
  return {
    label: sizes.length === 1 ? `One pool of ${teamCount} · top two play the final` : `Two pools (${sizes.join(' + ')}) · semifinals and final`,
    poolMatches: sizes.reduce((sum, size) => sum + size * (size - 1) / 2, 0),
    minimumPoolMatches: Math.min(...sizes) - 1,
    durationMinutes: (poolWaves + playoffWaves) * slotMinutes,
  };
}
