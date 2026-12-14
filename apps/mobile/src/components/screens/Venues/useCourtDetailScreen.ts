import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import { useEffect, useReducer } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { courtQueries, useCourtCheckInMutation } from '@/features/courts';
import { useHomeCourtMutations } from '@/features/player';
import { useCurrentPlayer } from '@/hooks/useCurrentPlayer';
import { hapticMedium } from '@/utils/haptics';

const refreshOptions = { cancelRefetch: false } as const;

export function useCourtDetailScreen(idOrSlug: number | string) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isFocused = useIsFocused();
  const userId = user?.id ?? 0;
  const player = useCurrentPlayer();
  const currentPlayerId = player.data?.id ?? null;
  const detail = useQuery(courtQueries.detail(userId, idOrSlug));
  const courtId = Number(detail.data?.id ?? 0);
  const hasPlayer = userId > 0 && currentPlayerId != null;
  const attendance = useQuery(courtQueries.checkIns(courtId, detail.data?.slug || courtId, isFocused));
  const status = useQuery(courtQueries.myCheckIn(userId, isFocused && courtId > 0 && hasPlayer));
  const checkIn = useCourtCheckInMutation(userId);
  const { setCourtSaved } = useHomeCourtMutations(currentPlayerId ?? 0);

  const expiresAt = status.data?.court_id === courtId ? status.data.expires_at : null;
  const [, renderExpiry] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const remaining = expiresAt == null ? 0 : Date.parse(expiresAt) - Date.now();
    if (!(remaining > 0)) return;
    const timer = setTimeout(renderExpiry, remaining);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const activeUntil = expiresAt != null && Date.parse(expiresAt) > Date.now() ? expiresAt : null;
  const awaitingCheckInConfirmation = checkIn.data?.court_id === courtId &&
    Date.parse(checkIn.data.expires_at) > Date.now() && (status.isFetching || status.isPaused);
  const resetCheckIn = checkIn.reset;
  useEffect(() => {
    if (checkIn.isSuccess && status.fetchStatus === 'idle') resetCheckIn();
  }, [checkIn.isSuccess, resetCheckIn, status.fetchStatus]);
  const save = detail.data != null && !detail.data.is_saved;
  const canToggleSaved = hasPlayer && courtId > 0;

  return {
    hasViewer: userId > 0,
    court: detail.data,
    isLoading: detail.isLoading,
    error: detail.error,
    currentPlayerId,
    onRetry: () => detail.refetch(refreshOptions),
    onRefresh: () => Promise.all([
      detail.refetch(refreshOptions),
      attendance.refetch(refreshOptions),
      hasPlayer ? status.refetch(refreshOptions) : undefined,
    ]),
    savedControl: {
      available: canToggleSaved,
      saved: detail.data?.is_saved === true,
      busy: setCourtSaved.isPending,
      onToggle: () => {
        if (!canToggleSaved || setCourtSaved.isPending) return;
        void hapticMedium();
        setCourtSaved.mutate({ courtId, idOrSlug, save }, {
          onSuccess: ({ saved }) => {
            showToast(saved ? 'Added to Home Courts.' : 'Removed from Home Courts.', 'success');
          },
          onError: () => {
            showToast('Could not update Home Courts. Please try again.', 'error');
          },
        });
      },
    },
    attendanceSection: {
      attendance: attendance.data,
      attendanceError: shouldShowQueryError(attendance),
      onRetryAttendance: () => { void attendance.refetch(refreshOptions); },
      activeUntil,
      canCheckIn: hasPlayer,
      isStatusLoading: userId > 0 && (player.isPending || (hasPlayer && (status.isPending || awaitingCheckInConfirmation))),
      statusError: shouldShowQueryError(status) || shouldShowQueryError(player),
      onRetryStatus: () => {
        if (player.isError) void player.refetch(refreshOptions);
        else void status.refetch(refreshOptions);
      },
      isCheckingIn: checkIn.isPending,
      checkInFailed: checkIn.isError && checkIn.variables === courtId && activeUntil == null,
      onCheckIn: () => {
        if (!hasPlayer || courtId <= 0 || activeUntil != null || !status.isSuccess ||
            checkIn.isPending || awaitingCheckInConfirmation) return;
        void hapticMedium();
        checkIn.mutate(courtId, {
          onSuccess: () => {
            if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility('Checked in for 4 hours.');
          },
          onError: () => {
            if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility('Could not check in. Please try again.');
          },
        });
      },
    },
  };
}
