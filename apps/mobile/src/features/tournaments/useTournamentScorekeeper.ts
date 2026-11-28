import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { TeamTournament, TeamTournamentFixture, TournamentGameNumber, TournamentLiveScore, TournamentLiveWriteInput } from '@beach-kings/shared';
import {
  useTournamentLiveClaim, useTournamentLiveTakeover, useTournamentLivePoints,
  useTournamentLiveRelease, useTournamentLiveFinish,
} from './mutations';
import { tournamentQueries } from './queries';
import { fixtureGame } from './fixtureGames';
import { isFixtureOpen } from './presentation';
import { readScoreDraft, scoreDraftKey, tournamentError, writeScoreDraft, type TournamentScoreDraft } from './liveDraft';

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const onlineSnapshot = () => onlineManager.isOnline();

interface ScoreDraftReview {
  local: TournamentScoreDraft;
  synced: TournamentLiveScore | null;
}

async function scoringDeviceId(): Promise<string> {
  const key = 'tournament-scoring-device';
  const existing = await SecureStore.getItemAsync(key);
  if (existing) return existing;
  const id = Crypto.randomUUID();
  await SecureStore.setItemAsync(key, id);
  return id;
}

/** A local input controller, not a second owner of server snapshots. */
export function useTournamentScorekeeper(userId: number, event: TeamTournament, fixture: TeamTournamentFixture, gameNumber?: TournamentGameNumber) {
  const game = fixtureGame(fixture, gameNumber);
  const gameInput = gameNumber == null ? {} : { game_number: gameNumber };
  const client = useQueryClient();
  const claim = useTournamentLiveClaim();
  const takeover = useTournamentLiveTakeover();
  const points = useTournamentLivePoints();
  const release = useTournamentLiveRelease();
  const finish = useTournamentLiveFinish();
  const online = useSyncExternalStore(subscribeOnline, onlineSnapshot, onlineSnapshot);
  const [draft, setDraft] = useState<TournamentScoreDraft | null>(null);
  const draftRef = useRef<TournamentScoreDraft | null>(null);
  const gameRef = useRef(game);
  gameRef.current = game;
  const alive = useRef(true);
  const sending = useRef(false);
  const reviewRequired = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [working, setWorking] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const key = scoreDraftKey(userId, event.id, fixture.id, gameNumber);

  const snapshotGame = (snapshot: TeamTournament) => {
    const row = snapshot.fixtures.find((item) => item.id === fixture.id);
    return row ? fixtureGame(row, gameNumber) : undefined;
  };

  const remember = (next: TournamentScoreDraft | null) => {
    if (!alive.current) return;
    draftRef.current = next;
    setDraft(next);
    void writeScoreDraft(key, next).catch(() => {
      if (alive.current) setMessage('Could not save this draft on your device. Keep this screen open until scores sync.');
    });
  };

  useEffect(() => {
    alive.current = true;
    void (async () => {
      if (userId <= 0) return null;
      const saved = await readScoreDraft(key);
      if (!saved || saved.dirty || !onlineManager.isOnline()) return saved;
      const snapshot = await client.fetchQuery({ ...tournamentQueries.detail(userId, event.id), staleTime: 0 });
      if (!alive.current) return null;
      const current = snapshotGame(snapshot);
      const score = current?.live_score;
      if (current?.status !== 'SCHEDULED' || !score?.active || score.generation !== saved.generation) return null;
      return { ...saved, revision: score.revision, team1_score: score.team1_score, team2_score: score.team2_score,
        synced1: score.team1_score, synced2: score.team2_score };
    })().then((saved) => {
      if (!alive.current) return;
      draftRef.current = saved;
      setDraft(saved);
      reviewRequired.current = Boolean(saved?.dirty);
      setNeedsReview(Boolean(saved?.dirty));
    }).catch(() => {
      if (alive.current) setMessage('Could not restore the device draft. Check the synced score before continuing.');
    }).finally(() => { if (alive.current) setLoaded(true); });
    return () => { alive.current = false; };
  // MatchContent is keyed by account, event, fixture and game, so this effect owns one identity for its entire mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    // Reconnection never automatically replays unacknowledged points.
    if (draftRef.current?.dirty) {
      reviewRequired.current = true;
      if (online) setNeedsReview(true);
    }
  }, [online]);

  const fetchSnapshot = async () => {
    if (!onlineManager.isOnline()) throw new Error('Reconnect before reviewing or submitting scores.');
    const options = tournamentQueries.detail(userId, event.id);
    const snapshot = await client.fetchQuery({ ...options, staleTime: 0 });
    return client.getQueryData(options.queryKey) ?? snapshot;
  };

  const writeInput = (current: TournamentScoreDraft): TournamentLiveWriteInput => ({
    ...gameInput,
    controller_token: current.controller_token,
    generation: current.generation,
    revision: current.revision,
    command_id: Crypto.randomUUID(),
    team1_score: current.team1_score,
    team2_score: current.team2_score,
  });

  const flush = async (): Promise<boolean> => {
    if (sending.current || reviewRequired.current) return false;
    sending.current = true;
    try {
      while (alive.current && draftRef.current?.dirty && onlineManager.isOnline() && !reviewRequired.current) {
        const sent = draftRef.current;
        const result = await points.mutateAsync({ id: event.id, fixtureId: fixture.id, input: writeInput(sent) });
        if (!alive.current) return false;
        const snapshot = snapshotGame(result)?.live_score;
        const latest = draftRef.current;
        if (!snapshot || !latest || latest.generation !== sent.generation) return false;
        remember({ ...latest, revision: snapshot.revision, synced1: sent.team1_score, synced2: sent.team2_score,
          dirty: latest.team1_score !== sent.team1_score || latest.team2_score !== sent.team2_score });
      }
      return !draftRef.current?.dirty;
    } catch (error) {
      if (alive.current) { reviewRequired.current = true; setNeedsReview(true); setMessage(tournamentError(error)); }
      return false;
    } finally { sending.current = false; }
  };

  const takeControl = async (force: boolean) => {
    setWorking(true);
    setMessage(null);
    try {
      const device_id = await scoringDeviceId();
      if (!alive.current) return;
      const result = await (force ? takeover : claim).mutateAsync({ id: event.id, fixtureId: fixture.id, input: { ...gameInput, device_id } });
      if (!alive.current) return;
      const score = snapshotGame(result.tournament)?.live_score;
      remember({ controller_token: result.controller_token, generation: result.generation, revision: result.revision,
        team1_score: score?.team1_score ?? 0, team2_score: score?.team2_score ?? 0,
        synced1: score?.team1_score ?? 0, synced2: score?.team2_score ?? 0, dirty: false });
      setNeedsReview(false);
      reviewRequired.current = false;
    } catch (error) { if (alive.current) setMessage(tournamentError(error)); }
    finally { if (alive.current) setWorking(false); }
  };

  const adjust = (side: 1 | 2, delta: number) => {
    const current = draftRef.current;
    const live = gameRef.current.live_score;
    if (!current || !live?.active || current.generation !== live.generation || gameRef.current.status !== 'SCHEDULED') return;
    const name = side === 1 ? 'team1_score' : 'team2_score';
    remember({ ...current, [name]: Math.min(99, Math.max(0, current[name] + delta)), dirty: true });
    if (!onlineManager.isOnline()) reviewRequired.current = true;
    if (onlineManager.isOnline() && !reviewRequired.current) void flush();
  };

  const useSyncedScore = async () => {
    if (sending.current) { setMessage('Wait for the current score update before reviewing the draft.'); return; }
    setWorking(true);
    try {
      const currentEvent = await fetchSnapshot();
      if (!alive.current) return;
      const current = snapshotGame(currentEvent);
      const local = draftRef.current;
      const score = current?.live_score;
      if (local && current?.status === 'SCHEDULED' && score?.active && score.generation === local.generation) {
        remember({ ...local, revision: score.revision, team1_score: score.team1_score, team2_score: score.team2_score,
          synced1: score.team1_score, synced2: score.team2_score, dirty: false });
      } else remember(null);
      setNeedsReview(false);
      reviewRequired.current = false;
      setMessage(null);
    } catch (error) { if (alive.current) setMessage(tournamentError(error)); }
    finally { if (alive.current) setWorking(false); }
  };

  const reviewLocalScore = async (): Promise<ScoreDraftReview | null> => {
    if (!alive.current || !draftRef.current?.dirty || sending.current) return null;
    setWorking(true);
    setMessage(null);
    try {
      const currentEvent = await fetchSnapshot();
      const local = draftRef.current;
      if (!alive.current || !local?.dirty) return null;
      const row = currentEvent.fixtures.find((item) => item.id === fixture.id);
      const current = row && fixtureGame(row, gameNumber);
      if (!row || current?.status !== 'SCHEDULED' || !isFixtureOpen(currentEvent, row)) {
        throw new Error('This game is closed. Use the synced score to discard the local draft.');
      }
      return { local, synced: current.live_score ?? null };
    } catch (error) {
      if (alive.current) setMessage(tournamentError(error));
      return null;
    } finally { if (alive.current) setWorking(false); }
  };

  const applyLocalScore = async ({ local, synced }: ScoreDraftReview) => {
    if (!alive.current || sending.current) return;
    if (draftRef.current !== local) {
      setMessage('Your local draft changed. Review the scores again.');
      return;
    }
    setWorking(true);
    setMessage(null);
    try {
      let token = local.controller_token;
      let generation = local.generation;
      let revision = synced?.revision ?? 0;
      if (!synced?.active || synced.generation !== generation) {
        const device_id = await scoringDeviceId();
        if (!alive.current) return;
        const result = await takeover.mutateAsync({ id: event.id, fixtureId: fixture.id, input: {
          ...gameInput,
          device_id,
          expected_score_version: { generation: synced?.generation ?? 0, revision },
        } });
        if (!alive.current) return;
        token = result.controller_token;
        generation = result.generation;
        revision = result.revision;
      }
      remember({ ...local, controller_token: token, generation, revision, dirty: true });
      reviewRequired.current = false;
      if (await flush()) { setNeedsReview(false); setMessage(null); }
      else reviewRequired.current = true;
    } catch (error) { if (alive.current) setMessage(tournamentError(error)); }
    finally { if (alive.current) setWorking(false); }
  };

  const finishGame = async (scores?: readonly [number, number]): Promise<boolean> => {
    if (!onlineManager.isOnline() || needsReview || sending.current) {
      setMessage('Reconnect and review any unsynced points before submitting the result.');
      return false;
    }
    setWorking(true);
    setMessage(null);
    try {
      if (draftRef.current?.dirty && !(await flush())) return false;
      const current = draftRef.current;
      if (!current) throw new Error('Take scorekeeping control before submitting this live result.');
      const input = writeInput(current);
      await finish.mutateAsync({ id: event.id, fixtureId: fixture.id,
        input: scores ? { ...input, team1_score: scores[0], team2_score: scores[1] } : input });
      if (!alive.current) return false;
      remember(null);
      return true;
    } catch (error) { if (alive.current) setMessage(tournamentError(error)); return false; }
    finally { if (alive.current) setWorking(false); }
  };

  const releaseControl = async () => {
    if (needsReview || draftRef.current?.dirty || sending.current) {
      setMessage('Sync or review your draft before releasing scorekeeping.');
      return;
    }
    const current = draftRef.current;
    if (!current) return;
    setWorking(true);
    try {
      await release.mutateAsync({ id: event.id, fixtureId: fixture.id, input: writeInput(current) });
      if (alive.current) remember(null);
    } catch (error) { if (alive.current) setMessage(tournamentError(error)); }
    finally { if (alive.current) setWorking(false); }
  };

  const hasControl = Boolean(draft && game.live_score?.active && draft.generation === game.live_score.generation);
  const lostControl = Boolean(draft && !hasControl);
  return { draft, loaded, online, working, syncing: points.isPending, needsReview: needsReview || (lostControl && Boolean(draft?.dirty)),
    hasControl, message, takeControl, adjust, finishGame, releaseControl, useSyncedScore, reviewLocalScore, applyLocalScore };
}
