import { QueryClient } from '@tanstack/react-query';
import { acceptTournamentSnapshot, type TournamentLiveScore } from '@beach-kings/shared';
import { cacheTournament, newerTournament } from '@/features/tournaments/cache';
import { tournamentKeys } from '@/features/tournaments/keys';
import { tournamentFixture } from '../../../test-support/tournamentFixture';

const score = (generation: number, revision: number): TournamentLiveScore => ({
  generation, revision, team1_score: revision, team2_score: 0,
  scorer_player_id: 1, scorer_name: 'Scorer', updated_at: null, active: true,
});

it('keeps newer points when an earlier HTTP response arrives late', () => {
  const event = tournamentFixture();
  const current = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(1, 4) }] };
  const older = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(1, 3) }] };
  expect(newerTournament(current, older)).toBe(current);
  const takeover = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(2, 0) }] };
  expect(newerTournament(current, takeover)).toBe(takeover);
});

it('cannot revert a submitted result through a provisional response', () => {
  const event = tournamentFixture();
  const complete = { ...event, fixtures: [{ ...event.fixtures[0], status: 'PLAYED' as const, team1_score: 21, team2_score: 15 }] };
  const provisional = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(1, 20) }] };
  expect(newerTournament(complete, provisional)).toBe(complete);
});

it('protects event metadata using the server update version', () => {
  const current = tournamentFixture({ updated_at: '2026-10-24T12:01:00+00:00', arrival_notes: 'Updated meeting point' });
  const delayed = tournamentFixture({ updated_at: '2026-10-24T12:00:00+00:00', arrival_notes: 'Old meeting point' });
  expect(newerTournament(current, delayed)).toBe(current);
});

it('updates only the intended account detail cache', () => {
  const client = new QueryClient();
  const event = tournamentFixture();
  cacheTournament(client, 7, event);
  expect(client.getQueryData(tournamentKeys.detail(7, event.id))).toEqual(event);
  expect(client.getQueryData(tournamentKeys.detail(8, event.id))).toBeUndefined();
  expect(client.getQueryData(tournamentKeys.detail(0, event.id))).toBeUndefined();
});

it('rejects a previous controller even when its revision is higher', () => {
  const event = tournamentFixture();
  const current = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(3, 1) }] };
  const delayed = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(2, 30) }] };
  expect(acceptTournamentSnapshot(current, delayed)).toBe(false);
  expect(newerTournament(current, delayed)).toBe(current);
});

it('accepts a finalized result over a provisional score', () => {
  const event = tournamentFixture();
  const current = { ...event, fixtures: [{ ...event.fixtures[0], live_score: score(1, 20) }] };
  const finalized = { ...event, fixtures: [{ ...event.fixtures[0], status: 'PLAYED' as const, team1_score: 21, team2_score: 17, live_score: { ...score(2, 21), active: false } }] };
  expect(acceptTournamentSnapshot(current, finalized)).toBe(true);
  expect(newerTournament(current, finalized)).toBe(finalized);
});

it('preserves each game’s result and live revision while its fixture is still scheduled', () => {
  const event = tournamentFixture();
  const fixture = event.fixtures[0];
  const first = {
    game_number: 1 as const, status: 'SCHEDULED' as const,
    scoring_rules: { kind: 'single_set' as const, targets: [15], win_by: 2 as const, cap: 17 },
    team1_score: null, team2_score: null, winner_team_id: null, result_match_id: null,
  };
  const second = { ...first, game_number: 2 as const };
  const current = { ...event, fixtures: [{ ...fixture, games: [
    { ...first, status: 'PLAYED' as const, team1_score: 15, team2_score: 10 },
    { ...second, live_score: score(1, 4) },
  ] }] };
  const staleResult = { ...event, fixtures: [{ ...fixture, games: [first, { ...second, live_score: score(1, 4) }] }] };
  const staleLive = { ...event, fixtures: [{ ...fixture, games: [current.fixtures[0].games[0], { ...second, live_score: score(1, 3) }] }] };

  expect(newerTournament(current, staleResult)).toBe(current);
  expect(newerTournament(current, staleLive)).toBe(current);
});
