import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StatsCalculationJobStatus, TeamTournament, TeamTournamentCreateInput } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { useCompleteTournament, useCreateTournament, useTournamentLiveClaim, useTournamentLivePoints } from '@/features/tournaments/mutations';
import { statsKeys } from '@/features/stats/keys';
import { tournamentKeys } from '@/features/tournaments/keys';
import { tournamentFixture } from '../../../test-support/tournamentFixture';

jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
jest.mock('@/lib/api', () => ({ api: { createTeamTournament: jest.fn(), completeTeamTournament: jest.fn(), getStatsCalculationStatus: jest.fn(), claimTeamTournamentLive: jest.fn(), updateTeamTournamentLive: jest.fn() } }));

const input: TeamTournamentCreateInput = {
  name: 'Ready teams', starts_at: '2026-10-25T13:00:00Z', location_name: 'Pilot Beach', court_names: ['Net 1'],
  teams: [1, 2, 3, 4].map((id) => ({ player1: { id: id * 2 }, player2: { id: id * 2 + 1 } })),
};

beforeEach(() => jest.clearAllMocks());
afterEach(() => onlineManager.setOnline(true));

function setup<TResult,>(hook: () => TResult) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(hook, { wrapper }) };
}

it('stores viewer capabilities only under the authenticated account key', async () => {
  const event = tournamentFixture();
  jest.mocked(api.createTeamTournament).mockResolvedValue(event);
  const { client, result } = setup(useCreateTournament);
  await act(async () => { await result.current.mutateAsync(input); });
  expect(client.getQueryData(tournamentKeys.detail(7, 1))).toEqual(event);
  expect(client.getQueryData(tournamentKeys.detail(8, 1))).toBeUndefined();
  expect(client.getQueryData(tournamentKeys.detail(0, 1))).toBeUndefined();
});

it('rejects an offline action immediately instead of silently submitting on reconnect', async () => {
  onlineManager.setOnline(false);
  const { result } = setup(useCreateTournament);
  await act(async () => { await expect(result.current.mutateAsync(input)).rejects.toThrow('No connection.'); });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.isPaused).toBe(false);
  expect(api.createTeamTournament).not.toHaveBeenCalled();
  act(() => onlineManager.setOnline(true));
  expect(api.createTeamTournament).not.toHaveBeenCalled();
});

it('does not repopulate a cleared cache when a pre-logout request finishes', async () => {
  let finish!: (event: TeamTournament) => void;
  jest.mocked(api.createTeamTournament).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const { client, result } = setup(useCreateTournament);
  let pending!: Promise<TeamTournament>;
  await act(async () => { pending = result.current.mutateAsync(input); });
  act(() => client.clear());
  await act(async () => { finish(tournamentFixture()); await pending; });
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});

it('refreshes derived stats after the completion calculation finishes', async () => {
  let finishJob!: (value: StatsCalculationJobStatus) => void;
  jest.mocked(api.completeTeamTournament).mockResolvedValue(tournamentFixture({ state: 'COMPLETE', stats_jobs: { global_job_id: 77 } }));
  jest.mocked(api.getStatsCalculationStatus).mockImplementation(() => new Promise((resolve) => { finishJob = resolve; }));
  const { client, result } = setup(useCompleteTournament);
  await act(async () => { await result.current.mutateAsync(1); });
  expect(api.getStatsCalculationStatus).toHaveBeenCalledWith(77);
  client.setQueryData(statsKeys.my(7), { marker: 'Fetched before calculation finished' });
  expect(client.getQueryState(statsKeys.my(7))?.isInvalidated).toBe(false);
  await act(async () => { finishJob({ id: 77, calc_type: 'global', league_id: null, status: 'completed', created_at: null, started_at: null, completed_at: null, error_message: null }); });
  await waitFor(() => expect(client.getQueryState(statsKeys.my(7))?.isInvalidated).toBe(true));
});

it('updates live points without invalidating history or ratings', async () => {
  const event = tournamentFixture();
  jest.mocked(api.updateTeamTournamentLive).mockResolvedValue(event);
  const { client, result } = setup(useTournamentLivePoints);
  client.setQueryData(statsKeys.my(7), { marker: 'Stable ratings' });
  await act(async () => { await result.current.mutateAsync({ id: 1, fixtureId: 1, input: {
    controller_token: 'local-test-controller', generation: 1, revision: 0, command_id: 'point-1', team1_score: 1, team2_score: 0,
  } }); });
  expect(client.getQueryData(tournamentKeys.detail(7, 1))).toEqual(event);
  expect(client.getQueryState(statsKeys.my(7))?.isInvalidated).toBe(false);
});

it('does not cache controller credentials or repopulate a cleared account', async () => {
  let finish!: (value: Awaited<ReturnType<typeof api.claimTeamTournamentLive>>) => void;
  jest.mocked(api.claimTeamTournamentLive).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const { client, result } = setup(useTournamentLiveClaim);
  let pending!: Promise<Awaited<ReturnType<typeof api.claimTeamTournamentLive>>>;
  await act(async () => { pending = result.current.mutateAsync({ id: 1, fixtureId: 1, input: { device_id: 'test-device' } }); });
  act(() => client.clear());
  await act(async () => { finish({ tournament: tournamentFixture(), controller_token: 'test-only', generation: 1, revision: 0 }); await pending; });
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});
