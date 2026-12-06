-- Frozen PostgreSQL schema from the consolidated 001 models at fb009fc1.
-- Includes league_requests from 48489015, which previously reached fresh
-- databases via the live models and has no subsequent CREATE TABLE revision.

CREATE TYPE sessionstatus AS ENUM ('ACTIVE', 'SUBMITTED', 'EDITED');

CREATE TYPE opensignupsmode AS ENUM ('AUTO_AFTER_LAST_SESSION', 'SPECIFIC_DAY_TIME', 'ALWAYS_OPEN');

CREATE TYPE signupeventtype AS ENUM ('SIGNUP', 'DROPOUT');

CREATE TYPE statscalculationjobstatus AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

CREATE TABLE locations (
    id SERIAL NOT NULL,
    name VARCHAR NOT NULL,
    city VARCHAR,
    state VARCHAR,
    country VARCHAR,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id)
);

CREATE INDEX idx_locations_name ON locations (name);

CREATE TABLE users (
    id SERIAL NOT NULL,
    phone_number VARCHAR NOT NULL,
    password_hash VARCHAR NOT NULL,
    email VARCHAR,
    is_verified BOOLEAN NOT NULL,
    failed_verification_attempts INTEGER NOT NULL,
    locked_until VARCHAR,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    UNIQUE (phone_number)
);

CREATE INDEX idx_users_phone ON users (phone_number);

CREATE INDEX idx_users_phone_verified ON users (phone_number, is_verified);

CREATE TABLE players (
    id SERIAL NOT NULL,
    full_name VARCHAR NOT NULL,
    user_id INTEGER,
    nickname VARCHAR,
    gender VARCHAR,
    level VARCHAR,
    date_of_birth DATE,
    height VARCHAR,
    preferred_side VARCHAR,
    default_location_id INTEGER,
    profile_picture_url VARCHAR,
    avatar VARCHAR,
    "avp_playerProfileId" INTEGER,
    status VARCHAR,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE INDEX idx_players_avp_id ON players ("avp_playerProfileId");

CREATE INDEX idx_players_location ON players (default_location_id);

CREATE INDEX idx_players_name ON players (full_name);

CREATE INDEX idx_players_user ON players (user_id);

CREATE TABLE verification_codes (
    id SERIAL NOT NULL,
    phone_number VARCHAR NOT NULL,
    code VARCHAR NOT NULL,
    expires_at VARCHAR NOT NULL,
    used BOOLEAN NOT NULL,
    password_hash VARCHAR,
    name VARCHAR,
    email VARCHAR,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE INDEX idx_verification_codes_phone ON verification_codes (phone_number);

CREATE INDEX idx_verification_codes_expires ON verification_codes (expires_at);

CREATE TABLE leagues (
    id SERIAL NOT NULL,
    name VARCHAR NOT NULL,
    description TEXT,
    location_id INTEGER,
    is_open BOOLEAN NOT NULL,
    whatsapp_group_id VARCHAR,
    gender VARCHAR,
    level VARCHAR,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(location_id) REFERENCES locations (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_leagues_location ON leagues (location_id);

CREATE TABLE courts (
    id SERIAL NOT NULL,
    name VARCHAR NOT NULL,
    address VARCHAR,
    location_id INTEGER NOT NULL,
    "geoJson" TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(location_id) REFERENCES locations (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_courts_location ON courts (location_id);

CREATE TABLE friends (
    id SERIAL NOT NULL,
    player1_id INTEGER NOT NULL,
    player2_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    PRIMARY KEY (id),
    UNIQUE (player1_id, player2_id),
    CHECK (player1_id < player2_id),
    FOREIGN KEY(player1_id) REFERENCES players (id),
    FOREIGN KEY(player2_id) REFERENCES players (id),
    FOREIGN KEY(created_by) REFERENCES players (id)
);

CREATE INDEX idx_friends_player2 ON friends (player2_id);

CREATE INDEX idx_friends_player1 ON friends (player1_id);

CREATE TABLE partnership_stats (
    player_id INTEGER NOT NULL,
    partner_id INTEGER NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    points INTEGER NOT NULL,
    win_rate FLOAT NOT NULL,
    avg_point_diff FLOAT NOT NULL,
    PRIMARY KEY (player_id, partner_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(partner_id) REFERENCES players (id)
);

CREATE INDEX idx_partnership_stats_player ON partnership_stats (player_id);

CREATE INDEX idx_partnership_stats_partner ON partnership_stats (partner_id);

CREATE TABLE opponent_stats (
    player_id INTEGER NOT NULL,
    opponent_id INTEGER NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    points INTEGER NOT NULL,
    win_rate FLOAT NOT NULL,
    avg_point_diff FLOAT NOT NULL,
    PRIMARY KEY (player_id, opponent_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(opponent_id) REFERENCES players (id)
);

CREATE INDEX idx_opponent_stats_player ON opponent_stats (player_id);

CREATE INDEX idx_opponent_stats_opponent ON opponent_stats (opponent_id);

CREATE TABLE settings (
    key VARCHAR NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_by INTEGER,
    PRIMARY KEY (key),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE TABLE refresh_tokens (
    id SERIAL NOT NULL,
    user_id INTEGER NOT NULL,
    token VARCHAR NOT NULL,
    expires_at VARCHAR NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
    UNIQUE (token)
);

CREATE INDEX idx_refresh_tokens_expires ON refresh_tokens (expires_at);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE INDEX idx_refresh_tokens_token ON refresh_tokens (token);

CREATE TABLE password_reset_tokens (
    id SERIAL NOT NULL,
    user_id INTEGER NOT NULL,
    token VARCHAR NOT NULL,
    expires_at VARCHAR NOT NULL,
    used BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
    UNIQUE (token)
);

CREATE INDEX idx_password_reset_tokens_token ON password_reset_tokens (token);

CREATE INDEX idx_password_reset_tokens_expires ON password_reset_tokens (expires_at);

CREATE INDEX idx_password_reset_tokens_user ON password_reset_tokens (user_id);

CREATE TABLE feedback (
    id SERIAL NOT NULL,
    user_id INTEGER,
    feedback_text TEXT NOT NULL,
    email VARCHAR,
    is_resolved BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX idx_feedback_user_id ON feedback (user_id);

CREATE INDEX idx_feedback_created_at ON feedback (created_at);

CREATE TABLE league_configs (
    id SERIAL NOT NULL,
    league_id INTEGER NOT NULL,
    point_system TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    UNIQUE (league_id),
    FOREIGN KEY(league_id) REFERENCES leagues (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_league_configs_league ON league_configs (league_id);

CREATE TABLE league_members (
    id SERIAL NOT NULL,
    league_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    role VARCHAR NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    PRIMARY KEY (id),
    UNIQUE (league_id, player_id),
    FOREIGN KEY(league_id) REFERENCES leagues (id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(created_by) REFERENCES players (id)
);

CREATE INDEX idx_league_members_league ON league_members (league_id);

CREATE INDEX idx_league_members_player ON league_members (player_id);

CREATE TABLE seasons (
    id SERIAL NOT NULL,
    league_id INTEGER NOT NULL,
    name VARCHAR,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    point_system TEXT,
    is_active BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(league_id) REFERENCES leagues (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_seasons_league ON seasons (league_id);

CREATE INDEX idx_seasons_active ON seasons (is_active);

CREATE TABLE league_messages (
    id SERIAL NOT NULL,
    league_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    message_text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    FOREIGN KEY(league_id) REFERENCES leagues (id),
    FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX idx_league_messages_created_at ON league_messages (created_at);

CREATE INDEX idx_league_messages_league_id ON league_messages (league_id);

CREATE TABLE league_requests (
    id SERIAL NOT NULL,
    league_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    status VARCHAR NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    CONSTRAINT uq_league_request_league_player UNIQUE (league_id, player_id),
    FOREIGN KEY(league_id) REFERENCES leagues (id),
    FOREIGN KEY(player_id) REFERENCES players (id)
);

CREATE INDEX idx_league_requests_league_id ON league_requests (league_id);

CREATE INDEX idx_league_requests_player_id ON league_requests (player_id);

CREATE INDEX idx_league_requests_status ON league_requests (status);

CREATE TABLE player_season_stats (
    id SERIAL NOT NULL,
    player_id INTEGER NOT NULL,
    season_id INTEGER NOT NULL,
    current_elo FLOAT NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    points INTEGER NOT NULL,
    win_rate FLOAT NOT NULL,
    avg_point_diff FLOAT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    PRIMARY KEY (id),
    UNIQUE (player_id, season_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id)
);

CREATE INDEX idx_player_season_stats_season ON player_season_stats (season_id);

CREATE INDEX idx_player_season_stats_player ON player_season_stats (player_id);

CREATE TABLE sessions (
    id SERIAL NOT NULL,
    date VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    status sessionstatus NOT NULL,
    season_id INTEGER,
    court_id INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id),
    FOREIGN KEY(court_id) REFERENCES courts (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_sessions_date ON sessions (date);

CREATE INDEX idx_sessions_status ON sessions (status);

CREATE INDEX idx_sessions_season ON sessions (season_id);

CREATE INDEX idx_sessions_court ON sessions (court_id);

CREATE TABLE weekly_schedules (
    id SERIAL NOT NULL,
    season_id INTEGER NOT NULL,
    day_of_week INTEGER NOT NULL,
    start_time VARCHAR NOT NULL,
    duration_hours FLOAT NOT NULL,
    court_id INTEGER,
    open_signups_mode opensignupsmode NOT NULL,
    open_signups_day_of_week INTEGER,
    open_signups_time VARCHAR,
    end_date DATE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id),
    FOREIGN KEY(court_id) REFERENCES courts (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_weekly_schedules_season ON weekly_schedules (season_id);

CREATE INDEX idx_weekly_schedules_day ON weekly_schedules (day_of_week);

CREATE TABLE partnership_stats_season (
    player_id INTEGER NOT NULL,
    partner_id INTEGER NOT NULL,
    season_id INTEGER NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    points INTEGER NOT NULL,
    win_rate FLOAT NOT NULL,
    avg_point_diff FLOAT NOT NULL,
    PRIMARY KEY (player_id, partner_id, season_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(partner_id) REFERENCES players (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id)
);

CREATE INDEX idx_partnership_stats_season_player ON partnership_stats_season (player_id);

CREATE INDEX idx_partnership_stats_season_partner ON partnership_stats_season (partner_id);

CREATE INDEX idx_partnership_stats_season_season ON partnership_stats_season (season_id);

CREATE TABLE opponent_stats_season (
    player_id INTEGER NOT NULL,
    opponent_id INTEGER NOT NULL,
    season_id INTEGER NOT NULL,
    games INTEGER NOT NULL,
    wins INTEGER NOT NULL,
    points INTEGER NOT NULL,
    win_rate FLOAT NOT NULL,
    avg_point_diff FLOAT NOT NULL,
    PRIMARY KEY (player_id, opponent_id, season_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(opponent_id) REFERENCES players (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id)
);

CREATE INDEX idx_opponent_stats_season_player ON opponent_stats_season (player_id);

CREATE INDEX idx_opponent_stats_season_opponent ON opponent_stats_season (opponent_id);

CREATE INDEX idx_opponent_stats_season_season ON opponent_stats_season (season_id);

CREATE TABLE stats_calculation_jobs (
    id SERIAL NOT NULL,
    calc_type VARCHAR NOT NULL,
    season_id INTEGER,
    status statscalculationjobstatus NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    error_message TEXT,
    PRIMARY KEY (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id)
);

CREATE INDEX idx_stats_calculation_jobs_type_season ON stats_calculation_jobs (calc_type, season_id);

CREATE INDEX idx_stats_calculation_jobs_created_at ON stats_calculation_jobs (created_at);

CREATE INDEX idx_stats_calculation_jobs_status ON stats_calculation_jobs (status);

CREATE TABLE matches (
    id SERIAL NOT NULL,
    session_id INTEGER,
    date VARCHAR NOT NULL,
    team1_player1_id INTEGER NOT NULL,
    team1_player2_id INTEGER NOT NULL,
    team2_player1_id INTEGER NOT NULL,
    team2_player2_id INTEGER NOT NULL,
    team1_score INTEGER NOT NULL,
    team2_score INTEGER NOT NULL,
    winner INTEGER NOT NULL,
    is_public BOOLEAN NOT NULL,
    is_ranked BOOLEAN NOT NULL,
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(session_id) REFERENCES sessions (id),
    FOREIGN KEY(team1_player1_id) REFERENCES players (id),
    FOREIGN KEY(team1_player2_id) REFERENCES players (id),
    FOREIGN KEY(team2_player1_id) REFERENCES players (id),
    FOREIGN KEY(team2_player2_id) REFERENCES players (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_matches_team2_p2 ON matches (team2_player2_id);

CREATE INDEX idx_matches_team1_p1 ON matches (team1_player1_id);

CREATE INDEX idx_matches_team1_p2 ON matches (team1_player2_id);

CREATE INDEX idx_matches_session ON matches (session_id);

CREATE INDEX idx_matches_team2_p1 ON matches (team2_player1_id);

CREATE INDEX idx_matches_date ON matches (date);

CREATE TABLE signups (
    id SERIAL NOT NULL,
    season_id INTEGER NOT NULL,
    scheduled_datetime TIMESTAMP WITH TIME ZONE NOT NULL,
    duration_hours FLOAT NOT NULL,
    court_id INTEGER,
    open_signups_at TIMESTAMP WITH TIME ZONE,
    weekly_schedule_id INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_by INTEGER,
    updated_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(season_id) REFERENCES seasons (id),
    FOREIGN KEY(court_id) REFERENCES courts (id),
    FOREIGN KEY(weekly_schedule_id) REFERENCES weekly_schedules (id),
    FOREIGN KEY(created_by) REFERENCES players (id),
    FOREIGN KEY(updated_by) REFERENCES players (id)
);

CREATE INDEX idx_signups_season ON signups (season_id);

CREATE INDEX idx_signups_scheduled_datetime ON signups (scheduled_datetime);

CREATE INDEX idx_signups_open_signups_at ON signups (open_signups_at);

CREATE INDEX idx_signups_weekly_schedule ON signups (weekly_schedule_id);

CREATE TABLE elo_history (
    player_id INTEGER NOT NULL,
    match_id INTEGER NOT NULL,
    date VARCHAR NOT NULL,
    elo_after FLOAT NOT NULL,
    elo_change FLOAT NOT NULL,
    PRIMARY KEY (player_id, match_id),
    FOREIGN KEY(player_id) REFERENCES players (id),
    FOREIGN KEY(match_id) REFERENCES matches (id)
);

CREATE INDEX idx_elo_history_player ON elo_history (player_id);

CREATE INDEX idx_elo_history_match ON elo_history (match_id);

CREATE TABLE signup_players (
    signup_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    signed_up_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (signup_id, player_id),
    UNIQUE (signup_id, player_id),
    FOREIGN KEY(signup_id) REFERENCES signups (id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES players (id) ON DELETE CASCADE
);

CREATE INDEX idx_signup_players_signup ON signup_players (signup_id);

CREATE INDEX idx_signup_players_player ON signup_players (player_id);

CREATE TABLE signup_events (
    id SERIAL NOT NULL,
    signup_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    event_type signupeventtype NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    created_by INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(signup_id) REFERENCES signups (id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES players (id) ON DELETE CASCADE,
    FOREIGN KEY(created_by) REFERENCES players (id)
);

CREATE INDEX idx_signup_events_created_at ON signup_events (created_at);

CREATE INDEX idx_signup_events_signup ON signup_events (signup_id);

CREATE INDEX idx_signup_events_player ON signup_events (player_id);

ALTER TABLE locations ADD FOREIGN KEY(created_by) REFERENCES players (id);

ALTER TABLE players ADD FOREIGN KEY(user_id) REFERENCES users (id);

ALTER TABLE players ADD FOREIGN KEY(default_location_id) REFERENCES locations (id);

ALTER TABLE locations ADD FOREIGN KEY(updated_by) REFERENCES players (id);
