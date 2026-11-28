import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { playoffTies, tieStakes, tournamentFaq } from '@beach-kings/shared';
import type { TeamTournament, TournamentPlayoffTie } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import TournamentTieSheet, { tournamentTeamLabel, type SaveTie } from './TournamentTieSheet';
import { poolName } from './TournamentViewParts';

export default function TournamentPoolTies({ event, pool, onResolve }: {
  event: TeamTournament; pool: number; onResolve: SaveTie;
}) {
  const [active, setActive] = useState<TournamentPlayoffTie | null>(null);
  const [help, setHelp] = useState(false);
  const complete = event.pool_complete[String(pool)];
  const groups = playoffTies(event, pool);
  const results = event.tie_resolutions?.[String(pool)] ?? [];
  const canResolve = event.viewer_is_director && (event.state === 'POOL_PLAY' || event.state === 'POOL_REVIEW');
  const faq = tournamentFaq(event).at(-1)!;
  return <View className="mx-4 mt-3 gap-2">
    {complete && groups.map(tie => <View key={tie.team_ids.join('-')} className="gap-2 rounded-xl border border-divider bg-surface p-4">
      <AppText className="text-[15px] font-bold text-default">{tieStakes(tie)}</AppText>
      {tie.team_ids.map(id => <AppText key={id} className="text-[14px] text-default">{tournamentTeamLabel(event, id)}</AppText>)}
      {canResolve ? <Button title="Resolve playoff tie" variant="secondary"
        testID={`tournament-resolve-tie-${pool}-${tie.first_place}`} onPress={() => setActive(tie)} /> :
        <AppText className="text-[13px] text-muted">Awaiting the organizer’s tiebreak.</AppText>}
    </View>)}
    {results.map(result => {
      const coin = result.method === 'random' && result.team_ids.length === 2;
      return <View key={result.team_ids.join('-')} className="gap-2 rounded-xl border border-divider bg-surface p-4">
        <AppText className="text-[15px] font-bold text-default">{result.method === 'manual' ? 'Organizer’s selection' : coin ? 'Coin toss result' : 'Random draw result'}</AppText>
        {result.selected_team_ids.map((id, index) => <AppText key={id} className="text-[14px] text-default">
          {poolName(pool)} #{result.first_place + index} · {tournamentTeamLabel(event, id)}
        </AppText>)}
        <Button title={coin ? 'View coin toss' : 'View tiebreak'} variant="outline"
          onPress={() => setActive({ ...result, spots: result.selected_team_ids.length })} />
      </View>;
    })}
    {!results.length && Boolean(event.pool_tiebreaks[String(pool)]?.length) &&
      <AppText className="text-[13px] text-muted">The organizer drew the tied order.</AppText>}
    {complete && !groups.length && (event.unresolved_pool_ties[String(pool)]?.length ?? 0) > 0 &&
      <AppText className="text-[13px] text-muted">The remaining tie doesn’t affect playoff spots or seeding.</AppText>}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: help }} onPress={() => setHelp(!help)}
      className="min-h-[44px] justify-center">
      <AppText className="text-[14px] font-semibold text-brand-teal">{faq.question}</AppText>
    </Pressable>
    {help && <AppText className="text-[14px] text-muted">{faq.answer}</AppText>}
    {active && <TournamentTieSheet event={event} pool={pool} tie={active} onResolve={onResolve} onClose={() => setActive(null)} />}
  </View>;
}
