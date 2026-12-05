import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { privateKeys, publicKeys } from '@/infrastructure/query/keys';
import { api } from '@/lib/api';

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
    mutationFn: ({ token }: { token: string; userId: number }) => api.claimInvite(token),
    onSuccess: (_, { token, userId }) => {
      void queryClient.invalidateQueries({ queryKey: playerInviteDetails(token).queryKey });
      void queryClient.invalidateQueries({ queryKey: privateKeys.user(userId) });
    },
  });
}
