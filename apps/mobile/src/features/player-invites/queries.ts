import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { privateKeys, publicKeys } from '@/infrastructure/query/keys';
import { api } from '@/lib/api';

// Observations never delay sign-in, trigger a retry, or enter the query cache.
export async function recordInviteProgress(
  token: string, stage: 'opened' | 'started' | 'authenticated' | 'email_verified',
) {
  try {
    await api.recordInviteProgress(token, stage);
  } catch { /* Best effort. Never log an invite token. */ }
}

export interface PlayerInviteDetails {
  readonly inviter_name: string;
  readonly placeholder_name: string;
  readonly match_count: number;
  readonly league_names: readonly string[];
  readonly status: string;
  readonly inherited_rating?: number;
}

export function playerInviteDetails(token: string) {
  return queryOptions({
    queryKey: [...publicKeys.root, 'player-invite', token],
    queryFn: (): Promise<PlayerInviteDetails> => api.getInviteDetails(token),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useClaimPlayerInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ token }: { token: string; userId: number; hasGames: boolean }) => api.claimInvite(token),
    onSuccess: (_, { token, userId }) => {
      void queryClient.invalidateQueries({ queryKey: playerInviteDetails(token).queryKey });
      void queryClient.invalidateQueries({ queryKey: privateKeys.user(userId) });
    },
  });
}
