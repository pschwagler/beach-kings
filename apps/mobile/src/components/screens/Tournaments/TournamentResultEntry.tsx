import React, { useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, TextInput, View } from 'react-native';
import type { TeamTournament, TeamTournamentFixture, TournamentGameNumber } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import { useForfeitTournamentFixture, useScoreTournamentFixture } from '@/features/tournaments/mutations';
import { fixtureGame } from '@/features/tournaments/fixtureGames';
import { isCompletedSingleSet, tournamentError } from '@/features/tournaments/liveDraft';
import { usePaletteColors } from '@/theme/usePaletteColors';
import ScoreNumpad from '../Games/ScoreNumpad';
import TournamentMatchBoard, { matchRules } from './TournamentMatchBoard';

export default function TournamentResultEntry({ event, fixture, gameNumber, onSaved, onCancel, finishLive, ownsLive, externalBusy = false, onKeyboardFocusChange }: {
  event: TeamTournament;
  fixture: TeamTournamentFixture;
  gameNumber?: TournamentGameNumber;
  onSaved: () => void;
  onCancel: () => void;
  finishLive: (scores: readonly [number, number]) => Promise<boolean>;
  ownsLive: boolean;
  externalBusy?: boolean;
  onKeyboardFocusChange?: (focused: boolean) => void;
}) {
  const palette = usePaletteColors();
  const game = fixtureGame(fixture, gameNumber);
  const grouped = (fixture.games?.length ?? 0) > 1;
  const score = useScoreTournamentFixture();
  const forfeit = useForfeitTournamentFixture();
  const [values, setValues] = useState<readonly [string, string]>([
    String(game.team1_score ?? game.live_score?.team1_score ?? 0),
    String(game.team2_score ?? game.live_score?.team2_score ?? 0),
  ]);
  const [active, setActive] = useState<1 | 2 | null>(1);
  const replaceDigit = useRef(true);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const correction = game.status === 'PLAYED';
  const busy = externalBusy || score.isPending || forfeit.isPending;
  const first = Number(values[0]);
  const second = Number(values[1]);
  const completed = isCompletedSingleSet(first, second, game.scoring_rules ?? matchRules(event, fixture));

  const save = async () => {
    if (!completed) { setMessage('Enter a completed score that follows this match’s scoring rules.'); return; }
    if (correction && reason.trim().length < 3) { setMessage('Explain this correction.'); return; }
    if (!correction && game.live_score?.active && !ownsLive) {
      setMessage('Another device is keeping score. Return to match details to take over first.'); return;
    }
    setMessage(null);
    try {
      if (!correction && game.live_score?.active) {
        if (await finishLive([first, second])) onSaved();
      } else {
        await score.mutateAsync({ id: event.id, fixtureId: fixture.id, score: {
          ...(gameNumber == null ? {} : { game_number: gameNumber }),
          team1_score: first, team2_score: second, correction_reason: correction ? reason.trim() : undefined,
        } });
        onSaved();
      }
    } catch (error) { setMessage(tournamentError(error)); }
  };

  const submitScore = () => {
    if (!correction) { void save(); return; }
    const gameLabel = grouped ? `Game ${gameNumber}` : 'final';
    Alert.alert(`Correct ${gameLabel} score?`, [
      `${fixture.team1_label ?? 'Team 1'}: ${game.team1_score} → ${first}`,
      `${fixture.team2_label ?? 'Team 2'}: ${game.team2_score} → ${second}`,
      '',
      'This updates standings and game history.',
    ].join('\n'), [
      { text: 'Go back', style: 'cancel' },
      { text: 'Confirm correction', onPress: () => { void save(); } },
    ]);
  };

  const awardForfeit = (winner: number, label: string) => {
    if (reason.trim().length < 3) { setMessage('Explain why this match will not be played.'); return; }
    Alert.alert(grouped ? 'Award remaining games by forfeit?' : 'Award match by forfeit?',
      grouped ? `${label} is awarded each unfinished game. Played results stay in the record.` : `${label} wins. No played game or points will be recorded.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm forfeit', onPress: () => { void forfeit.mutateAsync({ id: event.id, fixtureId: fixture.id,
        winnerTeamId: winner, reason: reason.trim() }).then(onSaved).catch((error: unknown) => setMessage(tournamentError(error))); } },
    ]);
  };

  const reasonInput = <TextInput
      testID="tournament-correction-reason" accessibilityLabel={correction ? 'Correction reason' : 'Forfeit reason'}
      value={reason} onChangeText={setReason} maxLength={300} placeholder={correction ? 'Why is this result changing?' : 'Reason, if awarding a forfeit'}
      onFocus={() => { setActive(null); onKeyboardFocusChange?.(true); }}
      onBlur={() => onKeyboardFocusChange?.(false)}
      returnKeyType="done" onSubmitEditing={() => { Keyboard.dismiss(); onKeyboardFocusChange?.(false); }}
      placeholderTextColor={palette.textTertiary} className="min-h-[52px] rounded-xl border border-divider bg-surface px-4 text-[14px] text-default" />;

  const otherScorekeeper = game.live_score?.active && !ownsLive && !correction;
  return <View className="mt-4 gap-3">
    {!otherScorekeeper && <>
    <AppText className="font-semibold text-default">{correction ? 'Correct final score' : 'Enter final score'}</AppText>
    <TournamentMatchBoard event={event} fixture={fixture} first={first} second={second} activeTeam={active}
      onScorePress={(team) => { Keyboard.dismiss(); onKeyboardFocusChange?.(false); setActive(team); replaceDigit.current = true; }} />
    {active != null && <ScoreNumpad compact activeTeam={active} onDigit={(digit) => {
      const side = active - 1;
      setValues((previous) => {
        const next = [...previous] as [string, string];
        next[side] = replaceDigit.current || next[side] === '0' || next[side].length === 2 ? String(digit) : next[side] + digit;
        replaceDigit.current = false;
        return next;
      });
    }} onDelete={() => setValues((previous) => {
      const next = [...previous] as [string, string];
      next[active - 1] = next[active - 1].slice(0, -1) || '0';
      return next;
    })} onNext={() => { setActive(active === 1 ? 2 : null); replaceDigit.current = true; }} />}
    {correction && <View className="gap-1">
      <AppText className="text-[13px] font-semibold text-default">Reason for correction (required)</AppText>
      {reasonInput}
    </View>}
    <Button title={correction ? 'Save correction' : 'Save final score'} testID="tournament-score-save"
      onPress={submitScore}
      disabled={!completed || busy || (correction && reason.trim().length < 3)} loading={busy} variant="secondary" />
    </>}
    {event.viewer_is_director && game.status === 'SCHEDULED' && <View className="mt-4 rounded-xl border border-divider p-3">
      <AppText className="font-semibold text-default">{grouped ? 'Forfeit remaining games' : 'No-show / forfeit'}</AppText>
      <AppText className="my-2 text-[13px] text-muted">Enter a reason, then choose the winning team.</AppText>
      {reasonInput}
      {[{ id: fixture.team1_id, label: fixture.team1_label }, { id: fixture.team2_id, label: fixture.team2_label }].map((team) => team.id != null &&
        <Pressable key={team.id} disabled={busy} accessibilityRole="button" accessibilityLabel={`${team.label} wins by forfeit`}
          onPress={() => awardForfeit(team.id!, team.label ?? 'Team')} className="mt-2 min-h-[48px] justify-center rounded-xl bg-surface px-3">
          <AppText className="text-[13px] font-semibold text-brand-teal">{team.label} wins by forfeit</AppText>
        </Pressable>)}
    </View>}
    {message && <AppText accessibilityRole="alert" className="text-[13px] text-danger">{message}</AppText>}
    <Button title="Back to match" variant="outline" onPress={onCancel} disabled={busy} />
  </View>;
}
