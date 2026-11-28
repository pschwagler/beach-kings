import React from 'react';
import { Alert, Pressable, View } from 'react-native';
import type { TeamTournamentFixture, TournamentGameNumber, TournamentStageFormat } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import { isCompletedSingleSet } from '@/features/tournaments/liveDraft';
import { fixtureGame } from '@/features/tournaments/fixtureGames';
import type { useTournamentScorekeeper } from '@/features/tournaments/useTournamentScorekeeper';

export default function TournamentLiveControls({ keeper, fixture, mayWrite, first, second, rules, gameNumber, onSaved }: {
  keeper: ReturnType<typeof useTournamentScorekeeper>;
  fixture: TeamTournamentFixture;
  mayWrite: boolean;
  first: number;
  second: number;
  rules: TournamentStageFormat;
  gameNumber?: TournamentGameNumber;
  onSaved: () => void;
}) {
  const draft = keeper.draft;
  const game = fixtureGame(fixture, gameNumber);
  const live = game.live_score;
  const takeOver = () => Alert.alert('Take over scorekeeping?',
    'This device will control the score. The previous scorer may have unsynced points; compare scores before continuing.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Take over', onPress: () => { void keeper.takeControl(true); } },
    ]);
  const reviewLocal = async () => {
    const review = await keeper.reviewLocalScore();
    if (!review) return;
    const { local, synced } = review;
    Alert.alert('Apply this local score?',
      `Your draft is ${local.team1_score}–${local.team2_score}. The synced score is ${synced?.team1_score ?? 0}–${synced?.team2_score ?? 0}. This will take control if needed and replace the synced points.`, [
        { text: 'Keep reviewing', style: 'cancel' }, { text: 'Apply local score', onPress: () => { void keeper.applyLocalScore(review); } },
      ]);
  };

  return <>
    {!keeper.online && <AppText accessibilityRole="text" className="mt-2 text-center text-[13px] text-warning">
      {keeper.hasControl ? 'Offline. Keep scoring here; viewers see the last synced score.' : 'Offline. Showing the last synced score.'}
    </AppText>}
    {draft?.dirty && keeper.needsReview && <View className="mt-4 rounded-xl bg-warning-tint p-4">
      <AppText className="font-semibold text-default">Review unsynced points</AppText>
      <AppText className="mt-2 text-[13px] text-default">Last synced here: {draft.synced1}–{draft.synced2}{'\n'}Current synced score: {live?.team1_score ?? game.team1_score ?? 0}–{live?.team2_score ?? game.team2_score ?? 0}{'\n'}Your local draft: {draft.team1_score}–{draft.team2_score}</AppText>
      <View className="mt-3 gap-2"><Button title="Use synced score" onPress={() => { void keeper.useSyncedScore(); }} variant="outline" disabled={!keeper.online || keeper.working || keeper.syncing} />
        {mayWrite && <Button title="Review local score…" onPress={() => { void reviewLocal(); }} variant="secondary" disabled={!keeper.online || keeper.working || keeper.syncing} />}</View>
      {!mayWrite && <AppText className="mt-2 text-[13px] text-muted">This draft can’t be submitted here. Use the synced score or contact the organizer.</AppText>}
    </View>}
    {mayWrite && keeper.hasControl && <View className="mt-4 gap-3">
      <View className="flex-row gap-3">{([1, 2] as const).map((side) => <View key={side} className="flex-1 flex-row gap-2">
        {([-1, 1] as const).map((delta) => <Pressable key={delta} testID={`live-team${side}-${delta > 0 ? 'plus' : 'minus'}`}
          accessibilityRole="button" accessibilityLabel={`${delta > 0 ? 'Add' : 'Remove'} point for ${side === 1 ? fixture.team1_label : fixture.team2_label}`}
          disabled={keeper.working} onPress={() => keeper.adjust(side, delta)}
          className={`min-h-[64px] flex-1 items-center justify-center rounded-xl ${side === 1 ? 'bg-brand-teal' : 'bg-brand-gold'}`}>
          <AppText className={`text-[28px] font-bold ${side === 1 ? 'text-on-brand-teal' : 'text-on-brand-gold'}`}>{delta > 0 ? '+' : '−'}</AppText>
        </Pressable>)}
      </View>)}</View>
      <Button title="Finish game" testID="tournament-live-finish" variant="secondary" loading={keeper.working}
        disabled={!keeper.online || keeper.needsReview || keeper.syncing || !isCompletedSingleSet(first, second, rules)} onPress={() => {
          void keeper.finishGame().then((saved) => { if (saved) onSaved(); });
        }} />
      <Button title="Release scorekeeping" variant="ghost" disabled={!keeper.online || keeper.working || Boolean(draft?.dirty)} onPress={() => { void keeper.releaseControl(); }} />
    </View>}
    {mayWrite && !keeper.hasControl && !draft?.dirty && <View className="mt-4"><Button
      title={live?.active ? 'Take over scorekeeping' : live ? 'Resume scorekeeping' : '＋ Keep score'} testID="tournament-keep-score" variant={live?.active ? "outline" : "secondary"}
      disabled={!keeper.online || !keeper.loaded} loading={keeper.working}
      onPress={() => { if (live?.active) takeOver(); else void keeper.takeControl(false); }} /></View>}
  </>;
}
