import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createQueryClient } from '@/infrastructure/query/client';
import * as SecureStore from 'expo-secure-store';
import type { TeamTournament, TeamTournamentFixtureGame, TournamentGameNumber, TournamentLiveClaimResult, TournamentLiveWriteInput } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { useTournamentScorekeeper } from '@/features/tournaments/useTournamentScorekeeper';
import { tournamentKeys } from '@/features/tournaments/keys';
import { scoreDraftKey } from '@/features/tournaments/liveDraft';
import { tournamentFixture } from '../../../test-support/tournamentFixture';

jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('@/lib/api', () => ({ api: {
  getTeamTournament: jest.fn(), claimTeamTournamentLive: jest.fn(), takeoverTeamTournamentLive: jest.fn(),
  updateTeamTournamentLive: jest.fn(), finishTeamTournamentLive: jest.fn(), releaseTeamTournamentLive: jest.fn(),
} }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

let server: TeamTournament;
let storage: Map<string, string>;

function setLive(generation = 1, revision = 0, first = 0, second = 0): TeamTournament {
  server = { ...server, fixtures: server.fixtures.map((item) => item.id === 10 ? { ...item, live_score: {
    team1_score: first, team2_score: second, generation, revision, active: true,
    scorer_player_id: 1, scorer_name: 'Scorekeeper', updated_at: null,
  } } : item) };
  return server;
}

function claimResult(generation: number): TournamentLiveClaimResult {
  return { tournament: setLive(generation), controller_token: `test-control-${generation}`, generation, revision: 0 };
}

function applyPoints(input: TournamentLiveWriteInput) {
  return setLive(input.generation, input.revision + 1, input.team1_score, input.team2_score);
}

function mount(gameNumber?: TournamentGameNumber) {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  client.setQueryData(tournamentKeys.detail(1, 1), server);
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => {
    const query = useQuery({ queryKey: tournamentKeys.detail(1, 1), queryFn: () => api.getTeamTournament(1), initialData: server, staleTime: Infinity });
    return useTournamentScorekeeper(1, query.data, query.data.fixtures.find((item) => item.id === 10)!, gameNumber);
  }, { wrapper });
  return { ...hook, client };
}

beforeEach(() => {
  jest.clearAllMocks();
  onlineManager.setOnline(true);
  storage = new Map();
  server = tournamentFixture({ state: 'POOL_PLAY', viewer_is_director: false, viewer_team_id: 1 });
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => storage.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { storage.set(key, value); });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => { storage.delete(key); });
  jest.mocked(api.getTeamTournament).mockImplementation(async () => server);
  jest.mocked(api.claimTeamTournamentLive).mockImplementation(async () => claimResult(1));
  jest.mocked(api.takeoverTeamTournamentLive).mockImplementation(async () => claimResult(3));
  jest.mocked(api.updateTeamTournamentLive).mockImplementation(async (_id, _fixture, input) => applyPoints(input));
});

afterEach(() => { onlineManager.setOnline(true); });

it('retains offline points locally and requires review before any reconnect upload', async () => {
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  act(() => { onlineManager.setOnline(false); });
  await act(async () => { await result.current.takeControl(false); });
  expect(api.claimTeamTournamentLive).not.toHaveBeenCalled();
  expect(result.current.draft).toBeNull();
  act(() => { onlineManager.setOnline(true); });
  await act(async () => { await result.current.takeControl(false); });
  await waitFor(() => expect(result.current.hasControl).toBe(true));
  act(() => { onlineManager.setOnline(false); });
  act(() => { result.current.adjust(1, 1); result.current.adjust(2, 1); });
  expect(result.current.draft).toMatchObject({ team1_score: 1, team2_score: 1, dirty: true });
  expect(api.updateTeamTournamentLive).not.toHaveBeenCalled();
  await waitFor(() => expect(JSON.parse(storage.get(scoreDraftKey(1, 1, 10))!)).toMatchObject({ dirty: true, team1_score: 1 }));
  act(() => { onlineManager.setOnline(true); });
  await waitFor(() => expect(result.current.needsReview).toBe(true));
  expect(api.updateTeamTournamentLive).not.toHaveBeenCalled();
  await act(async () => {
    const review = await result.current.reviewLocalScore();
    expect(review?.synced).toMatchObject({ team1_score: 0, team2_score: 0 });
    await result.current.applyLocalScore(review!);
  });
  expect(api.updateTeamTournamentLive).toHaveBeenCalledTimes(1);
  expect(result.current.draft).toMatchObject({ dirty: false, revision: 1, team1_score: 1, team2_score: 1 });
  expect(api.finishTeamTournamentLive).not.toHaveBeenCalled();
  unmount();
});

it('reviews an offline draft after another device takes over and uses a fresh generation', async () => {
  const { result, client, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => { await result.current.takeControl(false); });
  act(() => { onlineManager.setOnline(false); result.current.adjust(1, 1); });
  act(() => { client.setQueryData(tournamentKeys.detail(1, 1), setLive(2, 5, 4, 3)); onlineManager.setOnline(true); });
  expect(result.current.hasControl).toBe(false);
  expect(result.current.needsReview).toBe(true);
  expect(api.updateTeamTournamentLive).not.toHaveBeenCalled();
  await act(async () => {
    const review = await result.current.reviewLocalScore();
    expect(review?.synced).toMatchObject({ team1_score: 4, team2_score: 3 });
    await result.current.applyLocalScore(review!);
  });
  expect(api.takeoverTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({
    expected_score_version: { generation: 2, revision: 5 },
  }));
  expect(api.updateTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({ generation: 3, revision: 0, team1_score: 1 }));
  expect(result.current.draft?.generation).toBe(3);
  unmount();
});

it('fetches before review and never applies a draft over a newer synced score', async () => {
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => { await result.current.takeControl(false); });
  act(() => { onlineManager.setOnline(false); result.current.adjust(1, 1); });
  setLive(2, 5, 4, 3);
  act(() => { onlineManager.setOnline(true); });
  await act(async () => {
    const review = await result.current.reviewLocalScore();
    expect(review?.synced).toMatchObject({ generation: 2, revision: 5, team1_score: 4, team2_score: 3 });
    expect(api.takeoverTeamTournamentLive).not.toHaveBeenCalled();
    setLive(2, 6, 5, 3);
    jest.mocked(api.takeoverTeamTournamentLive).mockRejectedValueOnce(new Error('The synced score changed.'));
    await result.current.applyLocalScore(review!);
  });
  expect(api.takeoverTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({
    expected_score_version: { generation: 2, revision: 5 },
  }));
  expect(api.updateTeamTournamentLive).not.toHaveBeenCalled();
  expect(result.current.needsReview).toBe(true);
  expect(result.current.draft).toMatchObject({ generation: 1, team1_score: 1, dirty: true });
  expect(result.current.message).toBe('The synced score changed.');
  unmount();
});

it('uses the reviewed revision even when this device still controls the score', async () => {
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => { await result.current.takeControl(false); });
  act(() => { onlineManager.setOnline(false); result.current.adjust(1, 1); });
  setLive(1, 5, 4, 3);
  act(() => { onlineManager.setOnline(true); });
  await act(async () => {
    const review = await result.current.reviewLocalScore();
    expect(review?.synced).toMatchObject({ generation: 1, revision: 5, team1_score: 4, team2_score: 3 });
    setLive(1, 6, 5, 3);
    jest.mocked(api.updateTeamTournamentLive).mockRejectedValueOnce(new Error('The synced score changed.'));
    await result.current.applyLocalScore(review!);
  });
  expect(api.takeoverTeamTournamentLive).not.toHaveBeenCalled();
  expect(api.updateTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({ generation: 1, revision: 5 }));
  expect(result.current.needsReview).toBe(true);
  expect(result.current.draft).toMatchObject({ generation: 1, team1_score: 1, dirty: true });
  unmount();
});

it('serializes rapid taps so an acknowledgement cannot discard newer local points', async () => {
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => { await result.current.takeControl(false); });
  let complete!: (event: TeamTournament) => void;
  jest.mocked(api.updateTeamTournamentLive).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
  act(() => { result.current.adjust(1, 1); });
  await waitFor(() => expect(api.updateTeamTournamentLive).toHaveBeenCalledTimes(1));
  act(() => { result.current.adjust(1, 1); });
  expect(result.current.draft?.team1_score).toBe(2);
  await act(async () => { complete(setLive(1, 1, 1, 0)); });
  await waitFor(() => expect(result.current.draft?.dirty).toBe(false));
  expect(api.updateTeamTournamentLive).toHaveBeenCalledTimes(2);
  expect(api.updateTeamTournamentLive).toHaveBeenLastCalledWith(1, 10, expect.objectContaining({ team1_score: 2, revision: 1 }));
  expect(result.current.draft?.team1_score).toBe(2);
  unmount();
});

it('does not persist a controller returned after its account screen unmounts', async () => {
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.loaded).toBe(true));
  let complete!: (result: TournamentLiveClaimResult) => void;
  jest.mocked(api.claimTeamTournamentLive).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.takeControl(false); });
  await waitFor(() => expect(api.claimTeamTournamentLive).toHaveBeenCalledTimes(1));
  unmount();
  await act(async () => { complete(claimResult(1)); await pending; });
  expect(storage.has(scoreDraftKey(1, 1, 10))).toBe(false);
});

it('isolates Game 2 live commands and its offline draft from Game 1', async () => {
  const game1: TeamTournamentFixtureGame = {
    game_number: 1, status: 'SCHEDULED',
    scoring_rules: { kind: 'single_set', targets: [15], win_by: 2, cap: 17 },
    team1_score: null, team2_score: null, winner_team_id: null, result_match_id: null,
  };
  const game2: TeamTournamentFixtureGame = { ...game1, game_number: 2 };
  const fixture = { ...server.fixtures[0], games: [game1, game2] };
  server = { ...server, fixtures: [fixture] };
  function game2Live(first: number, revision: number) {
    server = { ...server, fixtures: [{ ...fixture, games: [game1, { ...game2, live_score: {
      team1_score: first, team2_score: 7, generation: 1, revision, active: true,
      scorer_player_id: 1, scorer_name: 'Scorekeeper', updated_at: null,
    } }] }] };
    return server;
  }
  jest.mocked(api.claimTeamTournamentLive).mockImplementationOnce(async () => ({
    tournament: game2Live(4, 0), controller_token: 'test-control-game2', generation: 1, revision: 0,
  }));
  jest.mocked(api.updateTeamTournamentLive).mockImplementationOnce(async (_id, _fixture, input) => (
    game2Live(input.team1_score ?? 0, input.revision + 1)
  ));
  jest.mocked(api.finishTeamTournamentLive).mockResolvedValueOnce(server);
  const { result, unmount } = mount(2);
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => { await result.current.takeControl(false); });
  await waitFor(() => expect(result.current.hasControl).toBe(true));
  expect(api.claimTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({ game_number: 2 }));
  expect(result.current.draft).toMatchObject({ team1_score: 4, team2_score: 7 });

  act(() => { onlineManager.setOnline(false); result.current.adjust(1, 1); });
  const game2Key = scoreDraftKey(1, 1, 10, 2);
  await waitFor(() => expect(JSON.parse(storage.get(game2Key)!)).toMatchObject({ dirty: true, team1_score: 5 }));
  expect(storage.has(scoreDraftKey(1, 1, 10, 1))).toBe(false);
  unmount();
  const otherGame = mount(1);
  await waitFor(() => expect(otherGame.result.current.loaded).toBe(true));
  expect(otherGame.result.current.draft).toBeNull();
  otherGame.unmount();
  const restored = mount(2);
  await waitFor(() => expect(restored.result.current.draft).toMatchObject({ dirty: true, team1_score: 5 }));
  act(() => { onlineManager.setOnline(true); });
  await waitFor(() => expect(restored.result.current.needsReview).toBe(true));
  expect(api.updateTeamTournamentLive).not.toHaveBeenCalled();
  await act(async () => {
    const review = await restored.result.current.reviewLocalScore();
    expect(review?.synced).toMatchObject({ team1_score: 4, team2_score: 7 });
    await restored.result.current.applyLocalScore(review!);
  });
  expect(api.updateTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({ game_number: 2, team1_score: 5 }));
  await act(async () => { await restored.result.current.finishGame([15, 7]); });
  expect(api.finishTeamTournamentLive).toHaveBeenCalledWith(1, 10, expect.objectContaining({ game_number: 2, team1_score: 15 }));
  await waitFor(() => expect(storage.has(game2Key)).toBe(false));
});
