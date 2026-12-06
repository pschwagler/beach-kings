import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import type { Court, PlayerHomeCourt } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { courtKeys } from '@/features/courts/keys';
import { invalidateCourtQueries } from '@/features/courts/cache';
import { playerKeys } from './keys';

export class HomeCourtsChangedError extends Error {}

/** Mutations for membership and ordering of the owner's home courts. */
export function useHomeCourtMutations(playerId: number) {
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const queryClient = useQueryClient();
  const homeCourtsKey = playerKeys.homeCourts(userId, playerId);
  const scope = { id: `home-courts:${userId}:${playerId}` };
  const refreshHomeCourts = async () => {
    // A read started before the write could otherwise supply the first cached result.
    await Promise.all([
      queryClient.cancelQueries({ queryKey: homeCourtsKey }),
      queryClient.cancelQueries({ queryKey: courtKeys.all(userId) }),
    ]);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: homeCourtsKey, refetchType: 'all' }),
      invalidateCourtQueries(queryClient, userId),
    ]);
  };
  const reconcileHomeCourts = (_data: unknown, error: Error | null) => {
    const refresh = refreshHomeCourts();
    if (error == null) return refresh;
    // Surface a known failure even when follow-up reads have to wait for connectivity.
    void refresh;
  };

  const setHomeCourts = useMutation({
    scope,
    mutationFn: async ({ courtIds, originalIds }: {
      courtIds: readonly number[];
      originalIds: readonly number[];
    }) => {
      try {
        return await api.setPlayerHomeCourts(playerId, courtIds, originalIds);
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 409) {
          throw new HomeCourtsChangedError('Your Home Courts changed while you were editing.');
        }
        throw error;
      }
    },
    onSuccess: async (courts: PlayerHomeCourt[]) => {
      await queryClient.cancelQueries({ queryKey: homeCourtsKey });
      queryClient.setQueryData<PlayerHomeCourt[]>(homeCourtsKey, (current) => current && courts);
    },
    onSettled: reconcileHomeCourts,
  });

  const setCourtSaved = useMutation({
    scope,
    networkMode: 'always',
    mutationFn: ({ courtId, save }: {
      courtId: number;
      idOrSlug: number | string;
      save: boolean;
    }) => save ? api.saveCourt(courtId) : api.unsaveCourt(courtId),
    onSuccess: async ({ saved }, { idOrSlug }) => {
      const queryKey = courtKeys.detail(userId, idOrSlug);
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData<Court>(queryKey, (court) => court && { ...court, is_saved: saved });
    },
    onSettled: reconcileHomeCourts,
  });

  return { setHomeCourts, setCourtSaved };
}
