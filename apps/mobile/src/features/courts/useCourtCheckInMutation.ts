import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ActiveCourtCheckIn } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { courtKeys } from './keys';

export function useCourtCheckInMutation(userId: number) {
  const queryClient = useQueryClient();
  const queryKey = courtKeys.myCheckIn(userId);
  const findStatus = () => queryClient.getQueryCache().find({ queryKey, exact: true });

  return useMutation({
    networkMode: 'always',
    mutationFn: (courtId: number) => api.checkInToCourt(courtId),
    onMutate: () => {
      const query = findStatus();
      return { query, observedReads: query?.state.dataUpdateCount };
    },
    onSuccess: async ({ court_id, expires_at }, _courtId, previous) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      const query = findStatus();
      // A completed read may have observed a later check-in or a cleared status.
      if (query != null && previous?.query === query && previous.observedReads === query.state.dataUpdateCount) {
        queryClient.setQueryData<ActiveCourtCheckIn>(queryKey, { court_id, expires_at });
      }
    },
    onSettled: async () => {
      // Checking in can also remove the player from a different court.
      const attendanceKey = courtKeys.attendance();
      await Promise.all([
        queryClient.cancelQueries({ queryKey: attendanceKey }),
        queryClient.cancelQueries({ queryKey, exact: true }),
      ]);
      void queryClient.invalidateQueries({ queryKey: attendanceKey });
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}
