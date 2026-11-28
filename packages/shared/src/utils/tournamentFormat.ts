import type { TeamTournament, TeamTournamentFixture, TournamentStageFormat } from '../types/teamTournament';

export function tournamentFormatLabel({ kind, targets }: Pick<TournamentStageFormat, 'kind' | 'targets'>): string {
  if (kind === 'best_of_three') return `Best of three · ${targets.join(', ')}`;
  if (kind === 'single_set') return `One game to ${targets[0]}`;
  return targets[0] === targets[1]
    ? `Two games to ${targets[0]}`
    : `Two games to ${targets[0]} and ${targets[1]}`;
}

export function fixtureFormatLabel(event: TeamTournament, fixture: TeamTournamentFixture): string {
  if (fixture.games?.length && fixture.scoring_rules?.kind !== 'best_of_three') {
    const targets = [...fixture.games].sort((a, b) => a.game_number - b.game_number)
      .map(game => game.scoring_rules.targets[0]);
    return tournamentFormatLabel({ kind: targets.length === 1 ? 'single_set' : 'two_sets', targets });
  }
  const formats = event.stage_formats;
  const poolSize = event.teams.filter(team => team.pool_number === fixture.pool_number).length;
  const stage = fixture.phase === 'POOL' ? formats?.pool_by_size?.[String(poolSize)] ?? formats?.pool : formats?.playoff;
  return tournamentFormatLabel(fixture.scoring_rules ?? stage ?? { kind: 'single_set', targets: [event.pool_score_target] });
}

export function secondGameUpNext(fixture: TeamTournamentFixture): boolean {
  const first = fixture.games?.find(game => game.game_number === 1);
  const second = fixture.games?.find(game => game.game_number === 2);
  return first?.status === 'PLAYED' && second?.status === 'SCHEDULED' && !second.live_score;
}
