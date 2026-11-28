import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  TeamTournament,
  TeamTournamentCreateInput,
  TeamTournamentScoreInput,
  TournamentLiveWriteInput,
  TournamentTieResolutionInput,
} from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { matchKeys } from '@/features/matches/keys';
import { waitForStatsJobs } from '@/features/matches/cache';
import { playerKeys } from '@/features/player/keys';
import { statsKeys } from '@/features/stats/keys';
import { api } from '@/lib/api';
import { tournamentKeys } from './keys';
import { cacheTournament } from './cache';

function useTournamentWrite<TInput>(write: (input: TInput) => Promise<TeamTournament>, invalidateDerived = true) {
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...tournamentKeys.root(userId), 'write'] as const,
    // Tournament writes are explicit courtside decisions, not an offline
    // queue. Fail visibly instead of retaining a spinner and submitting later.
    networkMode: 'always',
    mutationFn: (input: TInput) => {
      if (!onlineManager.isOnline()) return Promise.reject(new Error('No connection. Reconnect and try again.'));
      return write(input);
    },
    onMutate: () => ({}),
    onSuccess: async (event, _input, context) => {
      // AuthContext clears this cache on account transitions. A response from
      // an older identity must not repopulate it after that boundary.
      if (!queryClient.getMutationCache().getAll().some((mutation) => mutation.state.context === context)) return;
      cacheTournament(queryClient, userId, event);
      if (!invalidateDerived) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: tournamentKeys.mine(userId) }),
        queryClient.invalidateQueries({ queryKey: matchKeys.all(userId) }),
        queryClient.invalidateQueries({ queryKey: playerKeys.all(userId) }),
        queryClient.invalidateQueries({ queryKey: statsKeys.root(userId) }),
      ]);
      if (event.stats_jobs?.global_job_id) {
        // Completion starts the existing asynchronous ratings calculation.
        // Refresh derived views again after it finishes, without delaying the
        // successful tournament result or allowing an old account to return.
        void waitForStatsJobs(event.stats_jobs).then(async (completed) => {
          if (!queryClient.getMutationCache().getAll().some((mutation) => mutation.state.context === context)) return;
          const refetchType = completed ? 'active' : 'none';
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: playerKeys.all(userId), refetchType }),
            queryClient.invalidateQueries({ queryKey: statsKeys.root(userId), refetchType }),
            queryClient.invalidateQueries({ queryKey: matchKeys.all(userId), refetchType }),
          ]);
        }).catch(() => undefined);
      }
    },
  });
}

export function useCreateTournament() {
  return useTournamentWrite((input: TeamTournamentCreateInput) => api.createTeamTournament(input));
}

export function useStartTournament() {
  return useTournamentWrite((id: number) => api.startTeamTournament(id));
}

export function useUpdateTournament() {
  return useTournamentWrite((args: { id: number; input: TeamTournamentCreateInput }) => api.updateTeamTournament(args.id, args.input));
}

export function useCancelTournament() {
  return useTournamentWrite((id: number) => api.cancelTeamTournament(id));
}

export function useScoreTournamentFixture() {
  return useTournamentWrite((args: {
    id: number;
    fixtureId: number;
    score: TeamTournamentScoreInput;
  }) => api.scoreTeamTournamentFixture(args.id, args.fixtureId, args.score));
}

export function useForfeitTournamentFixture() {
  return useTournamentWrite((args: {
    id: number;
    fixtureId: number;
    winnerTeamId: number;
    reason: string;
  }) => api.forfeitTeamTournamentFixture(args.id, args.fixtureId, args.winnerTeamId, args.reason));
}

export function useAdvanceTournament() {
  return useTournamentWrite(({ id, matchups }: { id: number; matchups: number[][] }) => api.advanceTeamTournament(id, matchups));
}

export function useCompleteTournament() {
  return useTournamentWrite((id: number) => api.completeTeamTournament(id));
}

export function useResolveTournamentTie() {
  return useTournamentWrite(({ id, pool, input }: { id: number; pool: number; input: TournamentTieResolutionInput }) =>
    api.resolveTeamTournamentTie(id, pool, input));
}

export function useSeedTournament() {
  return useTournamentWrite((args: { id: number; input: { team_ids: readonly number[] } }) => api.seedTeamTournament(args.id, args.input), false);
}

export function useUpdateTournamentNotes() {
  return useTournamentWrite((args: { id: number; input: { arrival_notes: string | null } }) => api.updateTeamTournamentNotes(args.id, args.input), false);
}

export function useAssignTournamentReferee() {
  return useTournamentWrite((args: { id: number; fixtureId: number; input: { referee_team_id: number } }) => api.assignTeamTournamentReferee(args.id, args.fixtureId, args.input), false);
}

type LiveWriteArgs = { id: number; fixtureId: number; input: TournamentLiveWriteInput };

export function useTournamentLiveRelease() {
  return useTournamentWrite((args: LiveWriteArgs) => api.releaseTeamTournamentLive(args.id, args.fixtureId, args.input), false);
}

export function useTournamentLivePoints() {
  return useTournamentWrite((args: LiveWriteArgs) => api.updateTeamTournamentLive(args.id, args.fixtureId, args.input), false);
}

export function useTournamentLiveFinish() {
  return useTournamentWrite((args: LiveWriteArgs) => api.finishTeamTournamentLive(args.id, args.fixtureId, args.input));
}

export { useTournamentLiveClaim, useTournamentLiveTakeover } from './liveMutations';
