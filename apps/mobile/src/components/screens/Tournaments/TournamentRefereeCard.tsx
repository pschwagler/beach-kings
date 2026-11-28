import React, { useState } from 'react';
import { View } from 'react-native';
import type { TeamTournament, TeamTournamentFixture } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Avatar from '@/components/ui/Avatar';
import Button from '@/components/ui/Button';
import { useAssignTournamentReferee } from '@/features/tournaments/mutations';
import { tournamentError } from '@/features/tournaments/liveDraft';

export default function TournamentRefereeCard({ event, fixture }: { event: TeamTournament; fixture: TeamTournamentFixture }) {
  const assignment = useAssignTournamentReferee();
  const [choosing, setChoosing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const ref = event.teams.find((team) => team.id === fixture.referee_team_id);
  const open = fixture.status === 'SCHEDULED' && !['CANCELLED', 'COMPLETE'].includes(event.state);
  if (!open && !ref) return null;
  const eligible = event.teams.filter((team) => team.id !== fixture.team1_id && team.id !== fixture.team2_id
    && !event.fixtures.some((other) => other.id !== fixture.id && other.status !== 'FORFEIT'
      && other.phase === fixture.phase && other.wave_number === fixture.wave_number
      && [other.team1_id, other.team2_id, other.referee_team_id].includes(team.id)));
  return <View className="mt-4 rounded-xl bg-surface p-3">
    <Button title={ref ? `Refs: ${ref.players.map(p => p.name).join(' / ')}` : event.team_refereeing_enabled ? 'Ref team needed' : 'Organizer provides referees'} variant="ghost" onPress={() => setExpanded(v => !v)} />
    {expanded && ref && <View className="mt-2 gap-2">{ref.players.map(player => <View key={player.id ?? player.name} className="flex-row items-center gap-2"><Avatar name={player.name} imageUrl={player.avatar} size="sm" /><AppText className="flex-1 text-[14px] text-default">{player.name}</AppText></View>)}</View>}
    {expanded && event.viewer_is_director && event.team_refereeing_enabled && open
      && <Button title="Change ref team" variant="ghost" onPress={() => setChoosing(!choosing)} />}
    {choosing && open && <View className="mt-2 gap-2">{eligible.map((team) => <Button key={team.id}
      title={team.players.map((player) => player.name).join(' / ')} variant="outline" disabled={assignment.isPending}
      onPress={() => { setMessage(null); void assignment.mutateAsync({ id: event.id, fixtureId: fixture.id,
        input: { referee_team_id: team.id } }).then(() => setChoosing(false)).catch((error: unknown) => setMessage(tournamentError(error))); }} />)}
      {eligible.length === 0 && <AppText className="text-[13px] text-muted">Every other team is playing or refereeing in this time slot. A nonplaying team is required.</AppText>}
    </View>}
    {message && <AppText accessibilityRole="alert" className="mt-2 text-[13px] text-danger">{message}</AppText>}
  </View>;
}
