import React from 'react';
import { tournamentFormatLabel } from '@beach-kings/shared';
import type { TeamTournament, TeamTournamentFixture, TournamentStageFormat } from '@beach-kings/shared';
import ScoreBoard from '../Games/ScoreBoard';
import type { PlayerSlot } from '../Games/scoreGameModel';

export function matchRules(event: TeamTournament, fixture: TeamTournamentFixture): TournamentStageFormat {
  return fixture.scoring_rules ?? event.stage_formats?.[fixture.phase === 'POOL' ? 'pool' : 'playoff']
    ?? { kind: 'single_set', targets: [event.pool_score_target], win_by: 2, cap: event.pool_score_cap };
}

export function formatRules(rules: TournamentStageFormat, gameNumber?: number): string {
  const label = rules.kind === 'single_set' && gameNumber
    ? `Game ${gameNumber} to ${rules.targets[0]}`
    : tournamentFormatLabel(rules);
  return `${label} · win by ${rules.win_by}${rules.cap != null ? ` · cap ${rules.cap}` : ''}`;
}

export default function TournamentMatchBoard({ event, fixture, first, second, activeTeam, onScorePress }: {
  event: TeamTournament;
  fixture: TeamTournamentFixture;
  first: number;
  second: number;
  activeTeam?: 1 | 2 | null;
  onScorePress?: (team: 1 | 2) => void;
}) {
  const slots = (id: number | null): readonly [PlayerSlot, PlayerSlot] => {
    const team = event.teams.find((candidate) => candidate.id === id);
    return (team?.players ?? [{ id: null, name: 'TBD', avatar: null }, { id: null, name: 'TBD', avatar: null }])
      .map((player) => ({ player_id: player.id, display_name: player.name,
        initials: player.name.split(' ').map((part) => part[0]).slice(0, 2).join(''), avatar_url: player.avatar })) as [PlayerSlot, PlayerSlot];
  };
  return <ScoreBoard dense rosterLocked team1Slots={slots(fixture.team1_id)} team2Slots={slots(fixture.team2_id)}
    score1={first} score2={second} isBuilding={false} activeScoreTeam={activeTeam} onScoreTeamPress={onScorePress} />;
}
