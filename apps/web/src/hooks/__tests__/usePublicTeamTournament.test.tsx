import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { tournamentFixture } from '../../../../mobile/test-support/tournamentFixture';
import { getPublicTeamTournament } from '../../services/endpoints/teamTournaments';
import { usePublicTeamTournament } from '../usePublicTeamTournament';

vi.mock('../../services/endpoints/teamTournaments', () => ({ getPublicTeamTournament: vi.fn() }));
vi.mock('../../services/tournamentLive', async (load) => ({
  ...await load<typeof import('../../services/tournamentLive')>(),
  publicTournamentSocketUrl: () => Promise.resolve('ws://localhost/example'),
}));

class TestSocket {
  static current: TestSocket;
  onclose?: (event: CloseEvent) => void;
  close = vi.fn();
  constructor() { TestSocket.current = this; }
}

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it.each([401, 403, 404])('clears already displayed results after HTTP %s', async status => {
  vi.stubGlobal('WebSocket', TestSocket);
  const event = tournamentFixture();
  vi.mocked(getPublicTeamTournament).mockResolvedValueOnce(event);
  const { result } = renderHook(() => usePublicTeamTournament(event.id));
  await waitFor(() => expect(result.current.event).toEqual(event));

  vi.mocked(getPublicTeamTournament).mockRejectedValueOnce({response: {status}});
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(result.current.event).toBeNull());
  expect(TestSocket.current.close).toHaveBeenCalled();
  expect(result.current.error).toBe(status === 404 ? 'Tournament not found.' : 'Tournament access is unavailable.');
});

it('clears a revoked stream immediately and ignores its outstanding HTTP snapshot', async () => {
  vi.stubGlobal('WebSocket', TestSocket);
  const event = tournamentFixture();
  vi.mocked(getPublicTeamTournament).mockResolvedValueOnce(event);
  const { result } = renderHook(() => usePublicTeamTournament(event.id));
  await waitFor(() => expect(result.current.event).toEqual(event));

  let finish!: (value: typeof event) => void;
  vi.mocked(getPublicTeamTournament).mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  act(() => { TestSocket.current.onclose?.(new CloseEvent('close', {code:1008, reason:'Feature unavailable'})); });
  await act(async () => { finish(event); });
  expect(result.current.event).toBeNull();
  expect(result.current.error).toBe('Tournament access is unavailable.');
});

it('allows HTTP credential renewal to finish when the stream token expires', async () => {
  vi.stubGlobal('WebSocket', TestSocket);
  const event = tournamentFixture();
  let finish!: (value: typeof event) => void;
  vi.mocked(getPublicTeamTournament).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result } = renderHook(() => usePublicTeamTournament(event.id));
  await act(async () => { await Promise.resolve(); });
  act(() => { TestSocket.current.onclose?.(new CloseEvent('close', {code:4401})); });
  await act(async () => { finish(event); });
  expect(result.current.event).toEqual(event);
  expect(result.current.error).toBeNull();
});
