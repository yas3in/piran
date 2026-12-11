export type PlayerColor = 'white' | 'black';

export type MoveClassification =
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'great'
  | 'brilliant'
  | 'miss';

export type AnalysisLevel = 'quick' | 'normal' | 'deep';

export type JobStatus =
  | 'pending'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type GameResult = 'WhiteWin' | 'BlackWin' | 'Draw' | 'Ongoing';

export type WhiteEvaluation =
  | { type: 'centipawns'; value: number }
  | { type: 'mate'; value: number };

export interface GameHeaders {
  white: string;
  black: string;
  event: string | null;
  site: string | null;
  date: string | null;
  round: string | null;
  extra: Record<string, string>;
}

export interface ParsedPly {
  ply_index: number;
  move_number: number;
  player_color: PlayerColor;
  san: string;
  uci: string;
  fen_before: string;
  fen_after: string;
}

export interface CreateGameResponse {
  game_id: string;
  headers: GameHeaders;
  initial_fen: string;
  total_plies: number;
  result: GameResult;
}

export interface GameSummary {
  game_id: string;
  white: string;
  black: string;
  result: GameResult;
  total_plies: number;
  has_report: boolean;
}

export interface GameDetailResponse {
  game_id: string;
  headers: GameHeaders;
  initial_fen: string;
  result: GameResult;
  plies: ParsedPly[];
}

export interface StartAnalysisResponse {
  job_id: string;
  game_id: string;
  status: JobStatus;
}

export interface JobStatusResponse {
  job_id: string;
  game_id: string;
  status: JobStatus;
  progress: number;
  error_message: string | null;
}

export interface CandidateLine {
  multipv_rank: number;
  best_move_uci: string;
  white_evaluation: WhiteEvaluation;
  depth: number;
  nodes: number;
  principal_variation: string[];
}

export interface AnalyzedPly {
  ply_index: number;
  move_number: number;
  player_color: PlayerColor;
  fen_before: string;
  fen_after: string;
  actual_move_san: string;
  actual_move_uci: string;
  best_move_uci: string;
  evaluation_before: WhiteEvaluation;
  evaluation_after: WhiteEvaluation;
  centipawn_loss: number;
  expected_points_loss: number;
  search_depth: number;
  nodes: number;
  principal_variation: string[];
  candidate_lines: CandidateLine[];
}

export interface ClassificationReason {
  code: string;
  source: 'rule' | 'model';
}

export interface ClassificationResult {
  classification: MoveClassification;
  confidence: number;
  ml_prediction: MoveClassification;
  ml_confidence: number;
  reasons: ClassificationReason[];
}

export interface ClassifiedPly {
  analysis: AnalyzedPly;
  classification: ClassificationResult;
}

export interface ClassificationCounts {
  best: number;
  excellent: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  great: number;
  brilliant: number;
  miss: number;
}

export interface EvalGraphPoint {
  ply_index: number;
  white_cp: number;
  expected_points_white: number;
}

export interface GameReport {
  game_id: string;
  engine_version: string;
  model_version: string;
  white_accuracy: number;
  black_accuracy: number;
  white_counts: ClassificationCounts;
  black_counts: ClassificationCounts;
  plies: ClassifiedPly[];
  evaluation_graph: EvalGraphPoint[];
}

export interface ModelMetadata {
  model_id: string;
  version: string;
  feature_schema_version: string;
  status: string;
  supported_classes: MoveClassification[];
}

export interface PositionEvalResponse {
  white_evaluation: WhiteEvaluation;
  best_move_uci: string | null;
  depth: number;
  principal_variation: string[];
}

export interface ChessComPlayerProfile {
  username: string;
  avatar: string | null;
  title: string | null;
  url: string;
}

export interface ChessComAccuracies {
  white: number;
  black: number;
}

export interface ChessComPlayerSide {
  username: string;
  rating: number;
  result: string;
}

export interface ChessComGameItem {
  url: string;
  time_class: string;
  time_control: string;
  end_time: number;
  white: ChessComPlayerSide;
  black: ChessComPlayerSide;
  accuracies: ChessComAccuracies | null;
  has_chesscom_review: boolean;
  pgn: string;
}

export interface ChessComPlayerGames {
  profile: ChessComPlayerProfile;
  games: ChessComGameItem[];
}

export interface BotMoveResponse {
  move_uci: string;
  move_san: string;
  fen_after: string;
  white_evaluation: WhiteEvaluation;
  is_check: boolean;
  is_checkmate: boolean;
  is_game_over: boolean;
}

export interface PerClassMetric {
  precision: number;
  recall: number;
  'f1-score': number;
  support: number;
}

export interface ArtifactMetadata {
  model_id: string;
  version: string;
  dataset_version: string;
  feature_schema_version: string;
  trained_at: string;
  supported_classes: MoveClassification[];
  hyperparameters?: Record<string, string | number>;
  sample_counts: {
    total: number;
    train: number;
    val: number;
    test: number;
  };
  label_distribution: Record<string, number>;
  metrics: {
    accuracy?: number;
    macro_f1: number;
    weighted_f1: number;
    estimated_review_elo?: number;
    per_class: Record<string, PerClassMetric>;
    confusion_matrix_labels: string[];
    confusion_matrix: number[][];
  };
}

export interface AdminBenchmarkResponse {
  active_model: ModelMetadata;
  reference_engine: string;
  artifact_metadata: ArtifactMetadata | null;
}

export type ArenaActor = 'piran_model' | 'stockfish_max';

export interface ArenaStepResponse {
  move_uci: string;
  move_san: string;
  fen_after: string;
  white_evaluation: WhiteEvaluation;
  is_check: boolean;
  is_checkmate: boolean;
  is_game_over: boolean;
  model_score: number | null;
}
