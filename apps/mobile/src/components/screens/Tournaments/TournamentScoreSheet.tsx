/** Fixtures open as match details; final entry and live scorekeeping are explicit actions. */
import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useState } from 'react';
import { Keyboard, Modal, Pressable, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TeamTournament, TeamTournamentFixture, TournamentGameNumber } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import TopNav from '@/components/ui/TopNav';
import { useAuth } from '@/contexts/AuthContext';
import { fixtureGame, gameScoreLabel, winningTeamLabel } from '@/features/tournaments/fixtureGames';
import { isFixtureOpen } from '@/features/tournaments/presentation';
import { useTournamentScorekeeper } from '@/features/tournaments/useTournamentScorekeeper';
import TournamentMatchBoard, { formatRules, matchRules } from './TournamentMatchBoard';
import TournamentResultEntry from './TournamentResultEntry';
import TournamentRefereeCard from './TournamentRefereeCard';
import TournamentLiveControls from './TournamentLiveControls';

interface Props {
  readonly event: TeamTournament;
  readonly fixture: TeamTournamentFixture | null;
  readonly onClose: () => void;
}
const time = (date: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(date));

function MatchContent({ event, fixture, onClose, userId, gameNumber, onSelectGame }: Props & {
  fixture: TeamTournamentFixture;
  userId: number;
  gameNumber?: TournamentGameNumber;
  onSelectGame: (gameNumber: TournamentGameNumber) => void;
}) {
  const keeper = useTournamentScorekeeper(userId, event, fixture, gameNumber);
  const game = fixtureGame(fixture, gameNumber);
  const grouped = (fixture.games?.length ?? 0) > 1;
  const [editing, setEditing] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const returnToDetails = () => {
    Keyboard.dismiss();
    setKeyboardFocused(false);
    setEditing(false);
  };
  const onSaved = grouped ? returnToDetails : onClose;
  const open = isFixtureOpen(event, fixture);
  const involved = event.viewer_team_id != null && [fixture.team1_id, fixture.team2_id, fixture.referee_team_id].includes(event.viewer_team_id);
  const eligible = userId > 0 && (event.viewer_is_director || involved);
  const mayWrite = eligible && open && game.status === 'SCHEDULED';
  const mayCorrect = event.viewer_is_director && open && game.status === 'PLAYED';
  const live = game.live_score;
  const rules = game.scoring_rules ?? matchRules(event, fixture);
  const displayDraft = keeper.hasControl || Boolean(keeper.draft?.dirty);
  const first = game.team1_score ?? (displayDraft ? keeper.draft?.team1_score : live?.team1_score) ?? 0;
  const second = game.team2_score ?? (displayDraft ? keeper.draft?.team2_score : live?.team2_score) ?? 0;
  const selectedWinner = winningTeamLabel(fixture, game);
  const scorer = 'scorer_name' in game ? game.scorer_name : null;

  return <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="tournament-score-sheet">
    <OfflineBanner />
    <TopNav title="Match details" leftAction={<Pressable testID="tournament-score-close" accessibilityRole="button"
      accessibilityLabel="Close match" onPress={onClose} className="min-h-[44px] min-w-[44px] justify-center">
      <AppText className="text-[14px] font-semibold text-inverse">Close</AppText>
    </Pressable>} rightAction={editing && keyboardFocused ? <Pressable
      testID="tournament-keyboard-done" accessibilityRole="button" accessibilityLabel="Done editing reason"
      onPress={() => { Keyboard.dismiss(); setKeyboardFocused(false); }} className="min-h-[44px] min-w-[44px] items-end justify-center">
      <AppText className="text-[14px] font-semibold text-inverse">Done</AppText>
    </Pressable> : undefined} />
    <KeyboardAwareScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" bottomOffset={24} contentContainerStyle={{ padding: 16, paddingBottom: 44 }}>
      <AppText className="text-[12px] font-bold uppercase tracking-wide text-brand-teal">
        {fixture.phase === 'POOL' ? `Pool ${fixture.pool_number === 1 ? 'A' : 'B'}` : fixture.phase === 'SEMIFINAL' ? 'Semifinal' : 'Championship'} · {fixture.court_name}
      </AppText>
      {!editing && <AppText className="mt-2 text-[14px] text-default">{time(fixture.scheduled_at)}{fixture.scheduled_end_at ? `–${time(fixture.scheduled_end_at)}` : ''}</AppText>}
      {grouped && !editing && <View className="mt-4 flex-row gap-2">
        {fixture.games?.map((item) => {
          const winner = winningTeamLabel(fixture, item);
          const gameScorer = item.status === 'PLAYED' ? item.scorer_name : item.live_score?.scorer_name;
          return <Pressable key={item.game_number}
          testID={`tournament-game-${item.game_number}`} accessibilityRole="tab"
          accessibilityState={{ selected: item.game_number === gameNumber, disabled: keeper.working || keeper.syncing }}
          disabled={keeper.working || keeper.syncing}
          onPress={() => onSelectGame(item.game_number)}
          className={`min-h-[48px] flex-1 justify-center rounded-lg border px-3 py-2 ${item.game_number === gameNumber ? 'border-brand-teal bg-info-tint' : 'border-divider bg-surface'}`}>
          <AppText className="text-[13px] font-bold text-default">Game {item.game_number}</AppText>
          <AppText className="text-[12px] text-muted">{gameScoreLabel(item)}</AppText>
          {winner && <AppText className="mt-1 text-[12px] font-semibold text-brand-teal">Won by {winner}</AppText>}
          {gameScorer && item.status !== 'FORFEIT' && <AppText className="text-[12px] text-muted">{item.status === 'PLAYED' ? 'Scored by' : 'Scorekeeper ·'} {gameScorer}</AppText>}
        </Pressable>;
        })}
      </View>}
      {grouped && editing && <AppText className="mt-2 text-[13px] font-semibold text-muted">Game {gameNumber}</AppText>}
      {!editing && <AppText className="mt-1 text-[13px] text-muted">{formatRules(rules, grouped ? gameNumber : undefined)}</AppText>}
      {rules.kind === 'best_of_three' && <AppText className="mt-2 text-[13px] text-warning">Planning only — multiple-set scoring is coming in a future update.</AppText>}
      {game.status === 'FORFEIT' ? <>
        <View className="mt-4 rounded-xl bg-warning-tint p-4">
          <AppText className="font-semibold text-default">{selectedWinner ? `${selectedWinner} won by forfeit` : 'Forfeit'}</AppText>
          <AppText className="mt-2 text-[13px] text-muted">{fixture.resolution_note}</AppText>
        </View>
        {keeper.draft?.dirty && <TournamentLiveControls keeper={keeper} fixture={fixture} mayWrite={false}
          first={first} second={second} rules={rules} gameNumber={gameNumber} onSaved={onSaved} />}
      </> : editing ? <TournamentResultEntry event={event} fixture={fixture} gameNumber={gameNumber} onSaved={onSaved}
        onCancel={returnToDetails}
        onKeyboardFocusChange={setKeyboardFocused} ownsLive={keeper.hasControl} finishLive={keeper.finishGame} externalBusy={keeper.working || keeper.syncing} /> : <>
        <View className="mt-4 overflow-hidden rounded-xl"><TournamentMatchBoard event={event} fixture={fixture} first={first} second={second} /></View>
        <AppText className="mt-2 text-center text-[13px] font-semibold text-muted">
          {game.status === 'PLAYED' ? (scorer && !grouped ? `Final score · ${scorer}` : 'Final score')
            : keeper.draft?.dirty ? 'Unsynced · saved on this device'
            : live ? `${live.active ? 'Live' : 'Paused'}${live.scorer_name && !grouped ? ` · ${live.scorer_name}` : ''}`
            : 'Score not entered'}
        </AppText>
        {!grouped && game.status === 'PLAYED' && selectedWinner && (
          <AppText className="mt-1 text-center text-[14px] font-bold text-brand-teal">Won by {selectedWinner}</AppText>
        )}
        <TournamentLiveControls keeper={keeper} fixture={fixture} mayWrite={mayWrite} first={first} second={second} rules={rules} gameNumber={gameNumber} onSaved={onSaved} />
        {(mayCorrect || (mayWrite && (!live?.active || keeper.hasControl))) && <View className="mt-3"><Button title={mayCorrect ? 'Edit score' : 'Enter score'}
          testID="tournament-enter-score" variant="outline" disabled={keeper.working || Boolean(live?.active && !keeper.hasControl)} onPress={() => setEditing(true)} /></View>}
        {mayWrite && event.viewer_is_director && live?.active && !keeper.hasControl && <View className="mt-3">
          <Button title={grouped ? 'Forfeit remaining games' : 'Record a forfeit'} variant="outline"
            testID="tournament-open-forfeit" disabled={keeper.working} onPress={() => setEditing(true)} />
        </View>}
        {!open && game.status === 'SCHEDULED' && <AppText className="mt-4 text-[13px] text-muted">
          {event.state === 'READY' ? 'Scores open when the organizer starts the tournament.' : event.state === 'CANCELLED' ? 'This tournament has been cancelled. No matches will be played.' : 'This stage is not accepting scores.'}
        </AppText>}

      </>}
      {!editing && <TournamentRefereeCard event={event} fixture={fixture} />}
      {keeper.message && <AppText accessibilityRole="alert" className="mt-4 text-[13px] text-danger">{keeper.message}</AppText>}
    </KeyboardAwareScrollView>
  </SafeAreaView>;
}

function MatchSelection({ event, fixture, onClose, userId }: Props & { fixture: TeamTournamentFixture; userId: number }) {
  const [gameNumber, selectGame] = useState(() => fixture.games?.find((game) => game.live_score?.active)?.game_number
    ?? fixture.games?.find((game) => game.status === 'SCHEDULED')?.game_number ?? fixture.games?.[0]?.game_number);
  return <MatchContent key={gameNumber ?? 1} event={event} fixture={fixture} onClose={onClose} userId={userId}
    gameNumber={gameNumber} onSelectGame={selectGame} />;
}

export default function TournamentScoreSheet({ event, fixture, onClose }: Props) {
  const { user } = useAuth();
  if (!fixture) return null;
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    {/* Each identity/fixture gets its own mounted controller; old async work cannot enter a new account. */}
    <MatchSelection key={`${user?.id ?? 0}/${event.id}/${fixture.id}`} event={event} fixture={fixture} onClose={onClose} userId={user?.id ?? 0} />
  </Modal>;
}
