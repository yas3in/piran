-- Piran initial relational schema

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS games (
    id UUID PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    white_player TEXT NOT NULL,
    black_player TEXT NOT NULL,
    result TEXT NOT NULL,
    pgn TEXT NOT NULL,
    initial_fen TEXT NOT NULL,
    total_plies INTEGER NOT NULL CHECK (total_plies >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_games_user_id ON games(user_id);
CREATE INDEX IF NOT EXISTS idx_games_created_at ON games(created_at DESC);

CREATE TABLE IF NOT EXISTS analysis_jobs (
    id UUID PRIMARY KEY,
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    analysis_level TEXT NOT NULL,
    engine_version TEXT NOT NULL,
    model_version TEXT NOT NULL,
    progress SMALLINT NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_game_id ON analysis_jobs(game_id);
CREATE INDEX IF NOT EXISTS idx_analysis_jobs_status ON analysis_jobs(status);

CREATE TABLE IF NOT EXISTS move_analyses (
    id UUID PRIMARY KEY,
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    ply_index INTEGER NOT NULL CHECK (ply_index >= 1),
    move_number INTEGER NOT NULL CHECK (move_number >= 1),
    player_color TEXT NOT NULL CHECK (player_color IN ('white', 'black')),
    fen_before TEXT NOT NULL,
    fen_after TEXT NOT NULL,
    actual_move TEXT NOT NULL,
    best_move TEXT NOT NULL,
    evaluation_before_cp INTEGER,
    evaluation_after_cp INTEGER,
    mate_before INTEGER,
    mate_after INTEGER,
    centipawn_loss INTEGER NOT NULL CHECK (centipawn_loss >= 0),
    expected_points_loss DOUBLE PRECISION NOT NULL CHECK (expected_points_loss >= 0.0 AND expected_points_loss <= 1.0),
    classification TEXT NOT NULL,
    ml_prediction TEXT,
    ml_confidence DOUBLE PRECISION,
    classification_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    principal_variation JSONB NOT NULL DEFAULT '[]'::jsonb,
    UNIQUE (game_id, ply_index)
);

CREATE INDEX IF NOT EXISTS idx_move_analyses_game_ply ON move_analyses(game_id, ply_index);

CREATE TABLE IF NOT EXISTS game_reports (
    id UUID PRIMARY KEY,
    game_id UUID NOT NULL UNIQUE REFERENCES games(id) ON DELETE CASCADE,
    white_accuracy DOUBLE PRECISION NOT NULL CHECK (white_accuracy >= 0.0 AND white_accuracy <= 100.0),
    black_accuracy DOUBLE PRECISION NOT NULL CHECK (black_accuracy >= 0.0 AND black_accuracy <= 100.0),
    white_blunders INTEGER NOT NULL DEFAULT 0,
    black_blunders INTEGER NOT NULL DEFAULT 0,
    white_mistakes INTEGER NOT NULL DEFAULT 0,
    black_mistakes INTEGER NOT NULL DEFAULT 0,
    white_brilliant_moves INTEGER NOT NULL DEFAULT 0,
    black_brilliant_moves INTEGER NOT NULL DEFAULT 0,
    white_great_moves INTEGER NOT NULL DEFAULT 0,
    black_great_moves INTEGER NOT NULL DEFAULT 0,
    evaluation_graph_data JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ml_models (
    id UUID PRIMARY KEY,
    model_name TEXT NOT NULL,
    version TEXT NOT NULL,
    dataset_version TEXT NOT NULL,
    feature_schema_version TEXT NOT NULL,
    artifact_location TEXT NOT NULL,
    metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (model_name, version)
);

CREATE TABLE IF NOT EXISTS training_datasets (
    id UUID PRIMARY KEY,
    dataset_name TEXT NOT NULL,
    source TEXT NOT NULL,
    version TEXT NOT NULL,
    sample_count INTEGER NOT NULL CHECK (sample_count >= 0),
    label_distribution JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (dataset_name, version)
);
