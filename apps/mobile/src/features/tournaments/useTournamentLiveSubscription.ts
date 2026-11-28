import { useCallback, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { apiWebSocketUrl } from '@/config/apiOrigin';
import useWebSocket from '@/hooks/useWebSocket';
import { tournamentKeys } from './keys';
import { api } from '@/lib/api';
import { Platform } from 'react-native';

const authenticate = async () => ({ type: 'auth', token: (await api.getStoredTokens()).accessToken, platform: Platform.OS });

/** Public socket snapshots invalidate the personalized GET; they never replace capabilities. */
export function useTournamentLiveSubscription(id: number, enabled: boolean) {
  const { user } = useAuth();
  const client = useQueryClient();
  const userId = user?.id ?? 0;
  const onMessage = useCallback((data: unknown) => {
    if (!data || typeof data !== 'object' || (data as { type?: string }).type !== 'tournament_live') return;
    void client.invalidateQueries({ queryKey: tournamentKeys.detail(userId, id), exact: true });
  }, [client, id, userId]);
  const connection = useWebSocket({ url: apiWebSocketUrl(`/api/tournaments/${id}/live`), enabled: enabled && id > 0, onMessage, initialMessage: authenticate });
  useEffect(() => {
    if (!enabled) return;
    // Refresh after reconnect and retain a short fallback when streaming is unavailable.
    if (connection.isConnected) {
      void client.invalidateQueries({ queryKey: tournamentKeys.detail(userId, id), exact: true });
      return;
    }
    const timer = setInterval(() => {
      void client.invalidateQueries({ queryKey: tournamentKeys.detail(userId, id), exact: true });
    }, 5_000);
    return () => clearInterval(timer);
  }, [client, id, userId, enabled, connection.isConnected]);
  return connection.isConnected;
}
