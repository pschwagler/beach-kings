import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query';
import type { TournamentLiveClaimInput, TournamentLiveClaimResult, TournamentLiveWriteInput } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { cacheTournament } from './cache';
import { tournamentKeys } from './keys';

type ClaimArgs = { id: number; fixtureId: number; input: TournamentLiveClaimInput };
type WriteArgs = { id: number; fixtureId: number; input: TournamentLiveWriteInput };

function useLiveClaim(takeover: boolean) {
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...tournamentKeys.root(userId), 'live-claim', takeover] as const,
    networkMode: 'always',
    mutationFn: (args: ClaimArgs): Promise<TournamentLiveClaimResult> => {
      if (!onlineManager.isOnline()) return Promise.reject(new Error('Reconnect before taking scorekeeping control.'));
      return takeover ? api.takeoverTeamTournamentLive(args.id, args.fixtureId, args.input)
        : api.claimTeamTournamentLive(args.id, args.fixtureId, args.input);
    },
    onMutate: () => ({}),
    onSuccess: (result, _args, context) => {
      if (!client.getMutationCache().getAll().some((mutation) => mutation.state.context === context)) return;
      cacheTournament(client, userId, result.tournament);
    },
  });
}

export function useTournamentLiveClaim() { return useLiveClaim(false); }
export function useTournamentLiveTakeover() { return useLiveClaim(true); }
export type { WriteArgs as TournamentLiveWriteArgs };
