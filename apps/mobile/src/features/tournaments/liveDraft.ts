/** Device-local input drafts. Authoritative tournament data stays in Query. */
import * as SecureStore from 'expo-secure-store';
import type { TournamentGameNumber, TournamentStageFormat } from '@beach-kings/shared';

export interface TournamentScoreDraft {
  readonly controller_token: string;
  readonly generation: number;
  readonly revision: number;
  readonly team1_score: number;
  readonly team2_score: number;
  readonly synced1: number;
  readonly synced2: number;
  readonly dirty: boolean;
}

const writes = new Map<string, Promise<void>>();
export const scoreDraftKey = (userId: number, eventId: number, fixtureId: number, gameNumber: TournamentGameNumber = 1) =>
  `tournament-score-u${userId}-e${eventId}-f${fixtureId}${gameNumber === 1 ? '' : `-g${gameNumber}`}`;

export function isScoreDraft(value: unknown): value is TournamentScoreDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as TournamentScoreDraft;
  return typeof draft.controller_token === 'string' && draft.controller_token.length > 0
    && Number.isInteger(draft.generation) && draft.generation >= 0
    && Number.isInteger(draft.revision) && draft.revision >= 0
    && [draft.team1_score, draft.team2_score, draft.synced1, draft.synced2]
      .every((score) => Number.isInteger(score) && score >= 0 && score <= 99)
    && typeof draft.dirty === 'boolean';
}

export async function readScoreDraft(key: string): Promise<TournamentScoreDraft | null> {
  await writes.get(key);
  const stored = await SecureStore.getItemAsync(key);
  if (!stored) return null;
  try {
    const draft: unknown = JSON.parse(stored);
    return isScoreDraft(draft) ? draft : null;
  } catch { return null; }
}

/** Serialize writes so a slower old write cannot replace a newer courtside tap. */
export function writeScoreDraft(key: string, draft: TournamentScoreDraft | null): Promise<void> {
  const next = (writes.get(key) ?? Promise.resolve()).catch(() => undefined).then(() =>
    draft ? SecureStore.setItemAsync(key, JSON.stringify(draft)) : SecureStore.deleteItemAsync(key));
  writes.set(key, next);
  void next.finally(() => { if (writes.get(key) === next) writes.delete(key); }).catch(() => undefined);
  return next;
}

export function isCompletedSingleSet(first: number, second: number, rules: TournamentStageFormat): boolean {
  if (rules.kind !== 'single_set' || first === second || Math.min(first, second) < 0) return false;
  const high = Math.max(first, second);
  const gap = Math.abs(first - second);
  const target = rules.targets[0];
  return high >= target && (rules.cap == null || high <= rules.cap)
    && (gap >= rules.win_by || high === rules.cap)
    && !(high > target && gap > rules.win_by);
}

export function tournamentError(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  return error instanceof Error ? error.message : 'Could not save. Check your connection and try again.';
}
