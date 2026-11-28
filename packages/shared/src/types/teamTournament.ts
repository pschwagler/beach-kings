/** Fixed-partner tournament contract. Separate from rotating-partner KOB. */
import type { StatsJobIds } from './session';

/** Fixed games share a scheduled fixture. Best of three is planning-only. */
export interface TournamentStageFormat {
  readonly kind: 'single_set' | 'two_sets' | 'best_of_three';
  readonly targets: readonly number[];
  readonly win_by: 2;
  readonly cap: number | null;
}

export interface TournamentStageFormats {
  readonly pool: TournamentStageFormat;
  readonly playoff: TournamentStageFormat;
  /** Overrides for pools of 3, 4 or 5 teams; missing sizes use pool. */
  readonly pool_by_size?: Readonly<Record<string, TournamentStageFormat>>;
}

export interface TournamentLiveScore {
  readonly team1_score: number;
  readonly team2_score: number;
  readonly revision: number;
  readonly generation: number;
  readonly scorer_player_id: number | null;
  readonly scorer_name: string | null;
  readonly updated_at: string | null;
  readonly active: boolean;
}

export interface TournamentPreviewInput {
  readonly team_count: number;
  readonly court_count: number;
  readonly starts_at: string;
  readonly stage_formats: TournamentStageFormats;
  readonly team_refereeing_enabled: boolean;
}

export interface TournamentPreview {
  readonly pool_match_count: number;
  readonly pool_wave_count: number;
  readonly playoff_wave_count: number;
  readonly total_match_count: number;
  readonly expected_ends_at: string;
  readonly pool_duration_minutes: number;
  readonly playoff_duration_minutes: number;
  readonly start_blockers: readonly string[];
}

export interface TournamentLiveClaimInput {
  readonly device_id: string;
  readonly game_number?: TournamentGameNumber;
  readonly expected_score_version?: { readonly generation: number; readonly revision: number };
}

export interface TournamentLiveWriteInput {
  readonly game_number?: TournamentGameNumber;
  readonly controller_token: string;
  readonly generation: number;
  readonly revision: number;
  readonly command_id: string;
  readonly team1_score?: number;
  readonly team2_score?: number;
}

export interface TournamentLiveClaimResult {
  readonly tournament: TeamTournament;
  readonly controller_token: string;
  readonly generation: number;
  readonly revision: number;
}

export type TeamTournamentState =
  | 'READY'
  | 'POOL_PLAY'
  | 'POOL_REVIEW'
  | 'PLAYOFFS'
  | 'COMPLETE'
  | 'CANCELLED';

export interface TeamTournamentPlayer {
  readonly id: number | null;
  readonly name: string;
  readonly avatar: string | null;
}

export interface TeamTournamentTeam {
  readonly id: number;
  readonly seed: number;
  readonly pool_number: number;
  readonly placement: number | null;
  readonly players: readonly [TeamTournamentPlayer, TeamTournamentPlayer];
}

export type TournamentGameNumber = 1 | 2;
export type TournamentGameStatus = 'SCHEDULED' | 'PLAYED' | 'FORFEIT';

export interface TeamTournamentFixtureGame {
  readonly game_number: TournamentGameNumber;
  readonly status: TournamentGameStatus;
  readonly scoring_rules: TournamentStageFormat;
  readonly live_score?: TournamentLiveScore | null;
  readonly team1_score: number | null;
  readonly team2_score: number | null;
  readonly winner_team_id: number | null;
  readonly result_match_id: number | null;
  readonly scorer_player_id?: number | null;
  readonly scorer_name?: string | null;
}

export interface TeamTournamentFixture {
  readonly id: number;
  readonly phase: 'POOL' | 'SEMIFINAL' | 'FINAL';
  readonly pool_number: number | null;
  readonly round_number: number;
  readonly wave_number: number;
  readonly court_number: number;
  readonly court_name: string;
  readonly scheduled_at: string;
  readonly scheduled_end_at?: string;
  readonly referee_team_id?: number | null;
  readonly referee_label?: string | null;
  readonly scoring_rules?: TournamentStageFormat;
  readonly games?: readonly TeamTournamentFixtureGame[];
  readonly live_score?: TournamentLiveScore | null;
  readonly team1_id: number | null;
  readonly team2_id: number | null;
  readonly team1_label: string | null;
  readonly team2_label: string | null;
  readonly status: TournamentGameStatus;
  readonly team1_score: number | null;
  readonly team2_score: number | null;
  readonly winner_team_id: number | null;
  readonly result_match_id: number | null;
  readonly resolution_note: string | null;
}

export interface TeamTournamentStanding {
  readonly team_id: number;
  readonly played: number;
  readonly wins: number;
  readonly losses: number;
  readonly points_for: number;
  readonly points_against: number;
  readonly point_difference: number;
}

export interface TournamentPlayoffTie {
  readonly team_ids: readonly number[];
  readonly first_place: number;
  readonly spots: number;
}

export interface TournamentTieResolution {
  readonly team_ids: readonly number[];
  readonly first_place: number;
  readonly method: 'manual' | 'random';
  readonly selected_team_ids: readonly number[];
}

export type TournamentTieResolutionInput = {
  readonly team_ids: readonly number[];
  readonly first_place?: number;
  readonly spots?: number;
} & (
  | { readonly method: 'random' }
  | { readonly method: 'manual'; readonly selected_team_ids: readonly number[] }
);

export interface TeamTournament {
  readonly id: number;
  readonly updated_at?: string;
  readonly name: string;
  readonly state: TeamTournamentState;
  readonly stats_jobs: StatsJobIds | null;
  readonly starts_at: string;
  readonly expected_ends_at: string;
  readonly location_name: string;
  readonly court_id: number | null;
  readonly address: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly arrival_notes: string | null;
  readonly court_names: readonly string[];
  readonly pool_score_target: number;
  readonly pool_score_cap: number | null;
  readonly slot_minutes: number;
  readonly stage_formats?: TournamentStageFormats;
  readonly team_refereeing_enabled?: boolean;
  readonly start_blockers?: readonly string[];
  readonly director_player_id: number | null;
  readonly director: TeamTournamentPlayer;
  readonly viewer_is_director: boolean;
  readonly viewer_team_id: number | null;
  readonly teams: readonly TeamTournamentTeam[];
  readonly fixtures: readonly TeamTournamentFixture[];
  readonly standings: Readonly<Record<string, readonly TeamTournamentStanding[]>>;
  readonly pool_complete: Readonly<Record<string, boolean>>;
  readonly standing_ties?: Readonly<Record<string, readonly (readonly number[])[]>>;
  readonly unresolved_pool_ties: Readonly<Record<string, readonly (readonly number[])[]>>;
  readonly playoff_ties?: Readonly<Record<string, readonly TournamentPlayoffTie[]>>;
  readonly tie_resolutions?: Readonly<Record<string, readonly TournamentTieResolution[]>>;
  readonly pool_tiebreaks: Readonly<Record<string, readonly number[]>>;
}

export interface TeamTournamentCreateInput {
  readonly request_id?: string;
  readonly name: string;
  readonly starts_at: string;
  readonly location_name?: string;
  readonly court_id?: number | null;
  readonly address?: string | null;
  readonly latitude?: number | null;
  readonly longitude?: number | null;
  readonly arrival_notes?: string | null;
  readonly court_names: readonly string[];
  readonly teams: readonly {
    readonly player1: { readonly id: number } | { readonly guest_name: string };
    readonly player2: { readonly id: number } | { readonly guest_name: string };
  }[];
  readonly pool_score_target?: number;
  readonly pool_score_cap?: number | null;
  readonly slot_minutes?: number;
  readonly stage_formats?: TournamentStageFormats;
  readonly team_refereeing_enabled?: boolean;
}

export interface TeamTournamentScoreInput {
  readonly game_number?: TournamentGameNumber;
  readonly team1_score: number;
  readonly team2_score: number;
  readonly correction_reason?: string | null;
}
