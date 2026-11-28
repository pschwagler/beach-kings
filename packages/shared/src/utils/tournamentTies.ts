import type { TeamTournament, TournamentPlayoffTie } from '../types/teamTournament';

export function playoffTies(event: TeamTournament, pool: number): readonly TournamentPlayoffTie[] {
  const key = String(pool);
  if (event.playoff_ties) return event.playoff_ties[key] ?? [];
  // Older snapshots contain all unresolved groups and their ordered standing rows.
  const rows = event.standings[key] ?? [];
  return (event.unresolved_pool_ties[key] ?? []).flatMap(team_ids => {
    const start = rows.findIndex(row => team_ids.includes(row.team_id));
    return start >= 0 && start < 2
      ? [{ team_ids, first_place: start + 1, spots: Math.min(2 - start, team_ids.length) }]
      : [];
  });
}

export function poolsWithPlayoffTies(event: TeamTournament): number[] {
  return Object.keys(event.standings).map(Number).sort((a, b) => a - b)
    .filter(pool => playoffTies(event, pool).length > 0);
}

export function poolRankLabel(event: TeamTournament, pool: number, teamId: number): string {
  const rows = event.standings[String(pool)] ?? [];
  const groups = event.standing_ties ?? event.unresolved_pool_ties;
  const group = groups[String(pool)]?.find(ids => ids.includes(teamId));
  const index = rows.findIndex(row => row.team_id === teamId);
  if (index < 0) return '—';
  return group ? `T${1 + rows.findIndex(row => group.includes(row.team_id))}` : String(index + 1);
}

export function showAdvancementCutoff(event: TeamTournament, pool: number): boolean {
  return Boolean(event.pool_complete[String(pool)]) &&
    !playoffTies(event, pool).some(tie => tie.team_ids.length > tie.spots);
}

export function tieStakes(tie: TournamentPlayoffTie): string {
  if (tie.team_ids.length === tie.spots) return 'Both teams advance · playoff order pending';
  return `${tie.spots} playoff ${tie.spots === 1 ? 'spot' : 'spots'} for ${tie.team_ids.length} teams`;
}

export function tournamentFaq(event: TeamTournament): { question: string; answer: string }[] {
  const pools = [...new Set(event.teams.map(team => team.pool_number))];
  const twoGames = pools.some(pool => {
    const size = event.teams.filter(team => team.pool_number === pool).length;
    return (event.stage_formats?.pool_by_size?.[String(size)] ?? event.stage_formats?.pool)?.kind === 'two_sets';
  }) || event.fixtures.some(match => match.phase === 'POOL' && (match.games?.length ?? 0) === 2);
  return [
    { question: 'How do pool games count?', answer: twoGames
      ? 'Each game counts as one win or loss. If two teams split a two-game matchup, each adds one win and one loss to its record.'
      : 'Each pool game counts as one win or loss. Standings are ranked by the percentage of games each team wins.' },
    { question: 'How many teams advance?', answer: pools.length > 1
      ? 'The top two teams in each pool advance. Each pool winner plays the runner-up from the other pool, and the semifinal winners meet in the championship.'
      : 'The top two teams in the pool meet in the championship.' },
    { question: 'How are ties broken?', answer: 'Teams are ranked by win percentage. For two tied teams, head-to-head wins come first. The next checks are game difference (wins minus losses) and point difference in games between tied teams, then overall pool point difference. If the tie still affects a playoff spot or seed, the organizer records the courtside decision or uses a coin flip for two teams or a random draw for a larger group. A coin flip locks in the playoff result. Other teams can share a place.' },
  ];
}
