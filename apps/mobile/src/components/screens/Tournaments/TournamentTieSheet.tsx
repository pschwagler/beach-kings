import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useCallback, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TeamTournament, TournamentPlayoffTie, TournamentTieResolutionInput } from '@beach-kings/shared';
import { playoffTies, tieStakes } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import TopNav from '@/components/ui/TopNav';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { tournamentError } from '@/features/tournaments/liveDraft';
import TournamentCoinButton from './TournamentCoinButton';
import TournamentCoinToss from './TournamentCoinToss';
import { poolName } from './TournamentViewParts';

export type SaveTie = (pool: number, input: TournamentTieResolutionInput) => Promise<TeamTournament>;

export function tournamentTeamLabel(event: TeamTournament, id: number) {
  return event.teams.find(team => team.id === id)?.players.map(player => player.name).join(' / ') ?? 'Team';
}

export default function TournamentTieSheet({ event, pool, tie, onClose, onResolve }: {
  event: TeamTournament;
  pool: number;
  tie: TournamentPlayoffTie;
  onClose: () => void;
  onResolve: SaveTie;
}) {
  const [method, setMethod] = useState<'manual' | 'random' | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const pending = useRef(false);
  const reducedMotion = useReducedMotion();
  const finish = useCallback(() => setPlaying(false), []);
  const sameGroup = (group: { first_place: number; team_ids: readonly number[] }) =>
    group.first_place === tie.first_place && group.team_ids.length === tie.team_ids.length &&
    group.team_ids.every((id, index) => id === tie.team_ids[index]);
  const result = event.tie_resolutions?.[String(pool)]?.find(group => sameGroup(group) && group.selected_team_ids.length === tie.spots);
  const current = playoffTies(event, pool).find(group => sameGroup(group) && group.spots === tie.spots);
  const canWrite = Boolean(current && event.viewer_is_director && event.pool_complete[String(pool)] &&
    (event.state === 'POOL_PLAY' || event.state === 'POOL_REVIEW'));
  const ids = result?.team_ids ?? tie.team_ids;
  const two = ids.length === 2;
  const coin = two && result?.method === 'random';
  const animating = Boolean(coin && playing && !reducedMotion);
  const teamName = (id: number) => tournamentTeamLabel(event, id);
  const selections = [...selected];
  if (selections.length === ids.length - 1 && tie.spots === ids.length) {
    selections.push(ids.find(id => !selections.includes(id))!);
  }

  const submit = async () => {
    if (pending.current || !current || !canWrite || result || !method) return;
    if (method === 'manual' && selections.length !== tie.spots) return;
    const group = { team_ids: tie.team_ids, first_place: tie.first_place, spots: tie.spots };
    pending.current = true;
    setSaving(true);
    setError(null);
    setPlaying(two && method === 'random' && !reducedMotion);
    try {
      await onResolve(pool, method === 'random' ? { ...group, method } :
        { ...group, method, selected_team_ids: selections });
    } catch (cause) {
      setPlaying(false);
      setError(tournamentError(cause));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return <Modal visible animationType={reducedMotion ? 'none' : 'slide'} presentationStyle="pageSheet"
    onRequestClose={saving ? undefined : onClose}>
    <SafeAreaView className="flex-1 bg-page" edges={['top']}>
      <TopNav title={result ? 'Tiebreak result' : 'Resolve playoff tie'} rightAction={
        <Pressable onPress={onClose} disabled={saving} accessibilityRole="button" accessibilityLabel="Close tiebreak"
          className="min-h-[44px] justify-center px-1"><AppText className="font-semibold text-inverse">Done</AppText></Pressable>
      } />
      <OfflineBanner />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        <AppText className="text-[13px] font-bold text-brand-teal">{poolName(pool)}</AppText>
        {result ? <>
          {coin && <TournamentCoinToss side={ids[0] === result.selected_team_ids[0] ? 0 : 1} playing={animating} onFinish={finish} />}
          <AppText accessibilityRole="header" accessibilityLiveRegion="polite" className="text-[22px] font-bold text-default">
            {animating ? 'Flipping the coin…' : coin ? (ids[0] === result.selected_team_ids[0] ? 'Heads' : 'Tails') :
              result.method === 'random' ? 'Draw result' : 'Organizer’s selection'}
          </AppText>
          {!animating && <View className="gap-3 rounded-xl border border-divider bg-surface p-4">
            {result.selected_team_ids.map((id, index) => <View key={id}>
              <AppText className="text-[12px] font-semibold text-muted">{coin ? (id === ids[0] ? 'Heads · ' : 'Tails · ') : ''}{poolName(pool)} #{result.first_place + index} seed{result.selected_team_ids.length < ids.length ? ' · Advances' : ''}</AppText>
              <AppText className="mt-1 text-[17px] font-bold text-default">{teamName(id)}</AppText>
            </View>)}
            {ids.filter(id => !result.selected_team_ids.includes(id)).map(id => <View key={id}>
              <AppText className="text-[12px] text-muted">{coin ? (id === ids[0] ? 'Heads · ' : 'Tails · ') : ''}Didn’t qualify</AppText>
              <AppText className="mt-1 text-[15px] text-default">{teamName(id)}</AppText>
            </View>)}
          </View>}
          {coin && !animating && !reducedMotion && <Button title="Watch replay" variant="outline" onPress={() => setPlaying(true)} />}
        </> : canWrite ? <>
          <AppText accessibilityRole="header" className="text-[21px] font-bold text-default">{tieStakes(tie)}</AppText>
          {!method && two && <AppText className="text-[14px] text-muted">Choose the team for {poolName(pool)} #{tie.first_place}, or use a coin flip.</AppText>}
          {method === 'manual' && <AppText className="text-[14px] text-muted">
            {two || tie.spots === 1 ? `Choose the team for ${poolName(pool)} #${tie.first_place}.` :
              `Choose ${tie.spots} teams in playoff seed order. Tap a selection to undo it.`}
          </AppText>}
          {method === 'random' && two && <TournamentCoinToss side={0} idle playing={false} onFinish={finish} />}
          {method === 'random' && two && <AppText className="text-[14px] text-muted">The winning side gets {poolName(pool)} #{tie.first_place}.</AppText>}
          <View className="overflow-hidden rounded-xl border border-divider bg-surface">
            {ids.map((id, index) => {
              const rank = selections.indexOf(id);
              const label = method === 'random' && two ? (index === 0 ? 'Heads' : 'Tails') :
                method === 'manual' && rank >= 0 ? `${poolName(pool)} #${tie.first_place + rank}` : null;
              const content = <>
                {label && <AppText className="text-[12px] font-bold text-brand-teal">{label}</AppText>}
                <AppText className="text-[15px] font-semibold text-default">{teamName(id)}</AppText>
              </>;
              const className = `justify-center gap-1 px-4 py-3 ${index ? 'border-t border-divider' : ''} ${method === 'manual' && rank >= 0 ? 'bg-info-tint' : ''}`;
              if (method !== 'manual' && !(two && !method)) return <View key={id} className={className}>{content}</View>;
              const disabled = saving || (!two && rank < 0 && selected.length >= tie.spots);
              return <Pressable key={id} accessibilityRole="button" accessibilityLabel={teamName(id)}
                accessibilityState={{ selected: rank >= 0, disabled }} disabled={disabled} className={`${className} flex-row items-center justify-between gap-3`}
                onPress={() => {
                  setMethod('manual');
                  setSelected(old => two || tie.spots === 1 ? [id] :
                    old.includes(id) ? old.filter(item => item !== id) : [...old, id]);
                }}>
                <View className="flex-1 gap-1">{content}</View>
                <View className={`h-6 w-6 items-center justify-center rounded-full border ${rank >= 0 ? 'border-brand-teal bg-brand-teal' : 'border-divider bg-surface'}`}>
                  {rank >= 0 && <AppText className="text-[12px] font-bold text-on-brand-teal">✓</AppText>}
                </View>
              </Pressable>;
            })}
          </View>
          {method ? <>
            <AppText className="text-[13px] text-muted">{method === 'random' && two ? 'Flipping locks in the playoff result. It can’t be changed.' : 'This result will be saved to the standings.'}</AppText>
            {error && <AppText accessibilityRole="alert" className="text-danger">{error}</AppText>}
            {method === 'random' && two ? <TournamentCoinButton commit loading={saving} onPress={submit} /> :
              <Button title={method === 'manual' ? 'Confirm selection' : 'Draw playoff spots'}
                onPress={submit} loading={saving} disabled={saving || (method === 'manual' && selections.length !== tie.spots)} />}
            <Button title="Back" variant="ghost" disabled={saving} onPress={() => { setMethod(null); setSelected([]); setError(null); }} />
          </> : <>
            {!two && <Button title={tie.spots === 1 ? 'Choose advancing team' : 'Choose playoff order'} variant="primary" onPress={() => setMethod('manual')} />}
            {two ? <TournamentCoinButton onPress={() => setMethod('random')} /> :
              <Button title="Use a random draw" variant="outline" onPress={() => setMethod('random')} />}
          </>}
        </> : <AppText className="text-default">The standings have changed. Close this view to see the current playoff positions.</AppText>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
