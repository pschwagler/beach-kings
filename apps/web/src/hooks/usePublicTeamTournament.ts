'use client';

import { useCallback, useEffect, useState } from 'react';
import type { TeamTournament } from '@beach-kings/shared';
import { getPublicTeamTournament } from '../services/endpoints/teamTournaments';
import { publicTournamentSocketUrl, acceptTournamentSnapshot } from '../services/tournamentLive';
import { getStoredTokens } from '../services/api-client';

interface EventState {
  id: number;
  event: TeamTournament | null;
  loading: boolean;
  error: string | null;
}

export function usePublicTeamTournament(id: number) {
  const [state, setState] = useState<EventState>({ id, event: null, loading: true, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) return;
    const controller = new AbortController();
    let inFlight = false;
    let latest: TeamTournament | null = null;
    let socket: WebSocket | null = null;
    let connected = false;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let failures = 0;
    const stopViewing = (error: string) => {
      controller.abort();
      clearTimeout(reconnect);
      clearInterval(heartbeat);
      socket?.close();
      latest = null;
      setState({ id, event: null, loading: false, error });
    };
    const apply = (event: TeamTournament) => {
      if (controller.signal.aborted || !acceptTournamentSnapshot(latest, event)) return;
      latest = event;
      setState({ id, event, loading: false, error: null });
    };
    const refresh = async () => {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const event = await getPublicTeamTournament(id, controller.signal);
        if (!controller.signal.aborted) {
          apply(event);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const status = (error as { response?: { status?: number } })?.response?.status;
          if (status === 401 || status === 403 || status === 404) {
            stopViewing(status === 404 ? 'Tournament not found.' : 'Tournament access is unavailable.');
            return;
          }
          setState((previous) => ({ id, event: previous.id === id ? previous.event : null, loading: false, error: 'Could not refresh the tournament. Check your connection and try again.' }));
        }
      } finally {
        inFlight = false;
      }
    };
    const connect = async () => {
      try {
        const url = await publicTournamentSocketUrl(id);
        if (controller.signal.aborted) return;
        socket = new WebSocket(url);
        socket.onopen = () => {
          socket?.send(JSON.stringify({ type: 'auth', token: getStoredTokens().accessToken }));
          connected = true;
          failures = 0;
          void refresh();
          heartbeat = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping'); }, 20_000);
        };
        socket.onmessage = (message) => {
          try {
            const data = JSON.parse(message.data);
            if (data.type === 'tournament_live' && data.tournament?.id === id && Array.isArray(data.tournament.fixtures)) apply(data.tournament);
          } catch { /* Non-JSON ping/pong frames do not affect the snapshot. */ }
        };
        socket.onclose = (message) => {
          connected = false;
          clearInterval(heartbeat);
          if (controller.signal.aborted) return;
          // HTTP can refresh an expired credential. A definitive denial clears the viewer.
          if (message.code === 4401) void refresh();
          if (message.code === 1008) {
            stopViewing(message.reason === 'Tournament not found' ? 'Tournament not found.' : 'Tournament access is unavailable.');
            return;
          }
          if (latest?.state !== 'COMPLETE' && latest?.state !== 'CANCELLED') {
            reconnect = setTimeout(() => { void connect(); }, Math.min(30_000, 2_000 * 2 ** failures++));
          }
        };
        socket.onerror = () => { socket?.close(); };
      } catch {
        if (!controller.signal.aborted) reconnect = setTimeout(() => { void connect(); }, 5_000);
      }
    };
    void refresh();
    void connect();
    let elapsed = 0;
    const timer = window.setInterval(() => {
      elapsed += 5_000;
      if (!document.hidden && latest?.state !== 'COMPLETE' && latest?.state !== 'CANCELLED' && (!connected || elapsed >= 15_000)) {
        elapsed = 0;
        void refresh();
      }
    }, 5_000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearTimeout(reconnect);
      clearInterval(heartbeat);
      socket?.close();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, attempt]);

  if (!Number.isInteger(id) || id <= 0) return { event: null, loading: false, error: 'Tournament not found.', retry };
  return { ...(state.id === id ? state : { event: null, loading: true, error: null }), retry };
}
