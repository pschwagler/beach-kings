/**
 * Types for the My Stats screen payload (GET /api/users/me/stats).
 *
 * Mirror the Python Pydantic schemas in apps/backend/models/schemas/.
 * Shape-contract tests in the backend test suite enforce that these two
 * stay in sync.
 */

export interface EloTimelinePoint {
  readonly date: string;
  readonly rating: number;
}

export interface MyStatsOverall {
  readonly wins: number;
  readonly losses: number;
  readonly games_played: number;
  readonly rating: number;
  readonly peak_rating: number;
  readonly win_rate: number;
  readonly current_streak: number;
  readonly avg_point_diff: number;
}

export interface MyStatsTrophy {
  readonly league_id: number;
  readonly league_name: string;
  readonly season_name: string;
  readonly place: number;
}

/** Stats row for a single partner or opponent relationship. No rating_diff. */
export interface MyStatsRelationStat {
  readonly player_id: number;
  readonly display_name: string;
  /** Full identity when permitted by the endpoint; older servers may omit it. */
  readonly full_name?: string | null;
  readonly initials: string;
  readonly avatar_url?: string | null;
  readonly games_played: number;
  readonly wins: number;
  readonly losses: number;
  readonly ties?: number;
  readonly win_rate: number;
}

export interface MyStatsPayload {
  readonly player_name: string;
  readonly player_avatar_url?: string | null;
  readonly player_city: string | null;
  readonly player_level: string | null;
  readonly overall: MyStatsOverall;
  readonly trophies: readonly MyStatsTrophy[];
  readonly partners: readonly MyStatsRelationStat[];
  readonly opponents: readonly MyStatsRelationStat[];
  readonly elo_timeline: readonly EloTimelinePoint[];
}

export interface MyStatsMatchupPlayer {
  readonly player_id: number | null;
  readonly name: string;
}

export interface MyStatsSharedRecord {
  readonly games_played: number;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly win_rate: number;
}

export interface MyStatsMatchupRecord extends MyStatsSharedRecord {
  readonly avg_point_diff: number;
}

export interface MyStatsMatchupRow extends MyStatsMatchupRecord {
  readonly players: readonly MyStatsMatchupPlayer[];
}

export interface MyStatsPartnerMatchups {
  readonly partner: MyStatsMatchupPlayer;
  readonly record: MyStatsMatchupRecord;
  readonly teams: readonly MyStatsMatchupRow[];
  readonly opponents: readonly MyStatsMatchupRow[];
}

export interface MyStatsMatchupGame {
  readonly id: number;
  readonly session_date: string | null;
  readonly my_score: number;
  readonly opponent_score: number;
  readonly result: 'W' | 'L' | 'D';
  readonly opponents: readonly MyStatsMatchupPlayer[];
}

export interface MyStatsMatchupCursor {
  readonly session_date: string | null;
  readonly id: number;
}

export interface MyStatsMatchupHistory {
  readonly partner: MyStatsMatchupPlayer;
  readonly opponents: readonly MyStatsMatchupPlayer[];
  readonly games: readonly MyStatsMatchupGame[];
  readonly next_cursor: MyStatsMatchupCursor | null;
}

export type MyStatsRelationship = 'partner' | 'opponent';

export interface MyStatsSharedGame extends MyStatsMatchupGame {
  readonly teammate: MyStatsMatchupPlayer;
}

export interface MyStatsSharedHistory {
  readonly player: MyStatsMatchupPlayer;
  readonly record: MyStatsSharedRecord;
  readonly has_hidden_games: boolean;
  readonly games: readonly MyStatsSharedGame[];
  readonly next_cursor: MyStatsMatchupCursor | null;
}
