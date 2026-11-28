/** Shared API fixture for tournament interaction tests. */
import type { TeamTournament } from '@beach-kings/shared';

export function tournamentFixture(overrides: Partial<TeamTournament> = {}): TeamTournament {
  return {
    id: 1, name: 'Saturday beach day', state: 'READY', stats_jobs: null,
    starts_at: '2026-10-25T13:00:00Z', expected_ends_at: '2026-10-25T15:40:00Z',
    location_name: 'Pilot Beach', court_id: null, address: 'North access', latitude: null, longitude: null,
    arrival_notes: 'Arrive at 8:45.', court_names: ['Near net', 'Far net'],
    pool_score_target: 21, pool_score_cap: 23, slot_minutes: 40,
    director_player_id: 1, viewer_is_director: true, viewer_team_id: null,
    director: { id: 1, name: 'Organizer Player', avatar: null },
    teams: [1, 2, 3, 4].map((id) => ({
      id, seed: id, pool_number: 1, placement: null,
      players: [{ id: id * 2, name: `Player ${id * 2}`, avatar: null }, { id: id * 2 + 1, name: `Player ${id * 2 + 1}`, avatar: null }],
    })),
    fixtures: [[1, 2], [3, 4], [1, 3], [2, 4], [1, 4], [2, 3]].map(([first, second], index) => ({
      id: index + 10, phase: 'POOL', pool_number: 1, round_number: Math.floor(index / 2) + 1,
      wave_number: Math.floor(index / 2) + 1, court_number: index % 2 + 1,
      court_name: index % 2 ? 'Far net' : 'Near net', scheduled_at: '2026-10-25T13:00:00Z',
      team1_id: first, team2_id: second, team1_label: `Player ${first * 2} / Player ${first * 2 + 1}`, team2_label: `Player ${second * 2} / Player ${second * 2 + 1}`,
      status: 'SCHEDULED', team1_score: null, team2_score: null, winner_team_id: null,
      result_match_id: null, resolution_note: null,
    })),
    standings: { '1': [1, 2, 3, 4].map((id) => ({ team_id: id, played: 0, wins: 0, losses: 0, points_for: 0, points_against: 0, point_difference: 0 })) },
    pool_complete: { '1': false }, unresolved_pool_ties: {}, pool_tiebreaks: {},
    ...overrides,
  };
}
