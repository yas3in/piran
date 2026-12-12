use std::collections::HashMap;
use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use thiserror::Error;
use tokio::sync::RwLock;
use tower_http::{cors::CorsLayer, trace::TraceLayer};
use uuid::Uuid;

use crate::chess::Position;
use crate::chesscom::{ChessComClient, ChessComError, ChessComPlayerGames, FakeChessComClient};
use crate::classifier::{ClassifierError, HybridClassifier};
use crate::database;
use crate::domain::{AnalysisLevel, GameId, GameResult, JobId, JobStatus};
use crate::engine::{BotMoveRequest, EngineAnalyzer, FakeEngineAdapter, WhiteEvaluation};
use crate::jobs::{InMemoryJobQueue, JobError};
use crate::ml_client::{MlClientError, ModelMetadata, MoveClassifierModel, RuleFallbackModel};
use crate::pgn::{self, GameHeaders, ParsedGame, PgnError, PgnLimits};
use crate::reports::{self, ClassifiedPly, GameReport};

#[derive(Clone)]
pub struct StoredGame {
    pub id: GameId,
    pub parsed: ParsedGame,
    pub raw_pgn: String,
    pub latest_job_id: Option<JobId>,
}

#[derive(Clone)]
pub struct AppState {
    pub db_pool: Option<PgPool>,
    pub games: Arc<RwLock<HashMap<GameId, StoredGame>>>,
    pub reports: Arc<RwLock<HashMap<GameId, GameReport>>>,
    pub job_queue: InMemoryJobQueue,
    pub engine: Arc<dyn EngineAnalyzer>,
    pub model: Arc<dyn MoveClassifierModel>,
    pub chesscom: Arc<dyn ChessComClient>,
    pub piran_search: Arc<tokio::sync::Mutex<crate::piran_engine::SearchEngine>>,
    pub pgn_limits: PgnLimits,
}

impl AppState {
    pub fn new(
        db_pool: Option<PgPool>,
        engine: Arc<dyn EngineAnalyzer>,
        model: Arc<dyn MoveClassifierModel>,
        chesscom: Arc<dyn ChessComClient>,
        pgn_limits: PgnLimits,
    ) -> Self {
        Self {
            db_pool,
            games: Arc::new(RwLock::new(HashMap::new())),
            reports: Arc::new(RwLock::new(HashMap::new())),
            job_queue: InMemoryJobQueue::new(Arc::clone(&engine)),
            engine,
            model,
            chesscom,
            piran_search: Arc::new(tokio::sync::Mutex::new({
                let mut s = crate::piran_engine::SearchEngine::new();
                let threads = std::thread::available_parallelism()
                    .map(|n| n.get().min(4))
                    .unwrap_or(2);
                s.set_threads(threads);
                s
            })),
            pgn_limits,
        }
    }

    pub fn for_testing() -> Self {
        let engine = Arc::new(FakeEngineAdapter::new(WhiteEvaluation::Centipawns(
            crate::domain::WhiteCentipawns(15),
        )));
        let model = Arc::new(RuleFallbackModel::new());
        let chesscom = Arc::new(FakeChessComClient);
        Self::new(None, engine, model, chesscom, PgnLimits::default())
    }
}

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("service dependency unavailable: {0}")]
    ServiceUnavailable(String),

    #[error("invalid PGN: {0}")]
    BadRequest(String),

    #[error("resource not found: {0}")]
    NotFound(String),

    #[error("analysis not ready: {0}")]
    Conflict(String),

    #[error("internal classification error: {0}")]
    Internal(String),
}

impl From<PgnError> for ApiError {
    fn from(err: PgnError) -> Self {
        Self::BadRequest(err.to_string())
    }
}

impl From<JobError> for ApiError {
    fn from(err: JobError) -> Self {
        Self::NotFound(err.to_string())
    }
}

impl From<ClassifierError> for ApiError {
    fn from(err: ClassifierError) -> Self {
        Self::Internal(err.to_string())
    }
}

impl From<MlClientError> for ApiError {
    fn from(err: MlClientError) -> Self {
        Self::Internal(err.to_string())
    }
}

impl From<ChessComError> for ApiError {
    fn from(err: ChessComError) -> Self {
        match err {
            ChessComError::InvalidUsername(_) => Self::BadRequest(err.to_string()),
            ChessComError::PlayerNotFound(_) => Self::NotFound(err.to_string()),
            ChessComError::Upstream(_) => Self::ServiceUnavailable(err.to_string()),
        }
    }
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match &self {
            Self::ServiceUnavailable(_) => StatusCode::SERVICE_UNAVAILABLE,
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::Conflict(_) => StatusCode::CONFLICT,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (
            status,
            Json(ErrorBody {
                error: self.to_string(),
            }),
        )
            .into_response()
    }
}

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub version: &'static str,
    pub database: &'static str,
}

#[derive(Debug, Deserialize)]
pub struct CreateGameRequest {
    pub pgn: String,
}

#[derive(Debug, Serialize)]
pub struct CreateGameResponse {
    pub game_id: GameId,
    pub headers: GameHeaders,
    pub initial_fen: String,
    pub total_plies: usize,
    pub result: GameResult,
}

#[derive(Debug, Serialize)]
pub struct GameSummary {
    pub game_id: GameId,
    pub white: String,
    pub black: String,
    pub result: GameResult,
    pub total_plies: usize,
    pub has_report: bool,
}

#[derive(Debug, Serialize)]
pub struct GameDetailResponse {
    pub game_id: GameId,
    pub headers: GameHeaders,
    pub initial_fen: String,
    pub result: GameResult,
    pub plies: Vec<pgn::ParsedPly>,
}

#[derive(Debug, Deserialize)]
pub struct StartAnalysisRequest {
    #[serde(default = "default_level")]
    pub level: AnalysisLevel,
}

fn default_level() -> AnalysisLevel {
    AnalysisLevel::Normal
}

#[derive(Debug, Serialize)]
pub struct StartAnalysisResponse {
    pub job_id: JobId,
    pub game_id: GameId,
    pub status: JobStatus,
}

#[derive(Debug, Serialize)]
pub struct JobStatusResponse {
    pub job_id: JobId,
    pub game_id: GameId,
    pub status: JobStatus,
    pub progress: u8,
    pub error_message: Option<String>,
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(health_handler))
        .route("/api/v1/games", post(create_game).get(list_games))
        .route("/api/v1/games/{game_id}", get(get_game))
        .route(
            "/api/v1/games/{game_id}/analysis",
            post(start_analysis).get(get_game_analysis),
        )
        .route("/api/v1/games/{game_id}/dataset", get(export_game_dataset))
        .route(
            "/api/v1/games/{game_id}/plies/{ply_index}",
            get(get_ply_analysis),
        )
        .route(
            "/api/v1/games/{game_id}/moves/{ply_index}",
            get(get_ply_analysis),
        )
        .route("/api/v1/analysis/{job_id}", get(get_job_status))
        .route("/api/v1/models/current", get(get_current_model))
        .route("/api/v1/admin/benchmark", get(get_admin_benchmark))
        .route("/api/v1/arena/step", post(arena_step_handler))
        .route("/api/v1/bot/move", post(play_bot_move_handler))
        .route("/api/v1/engine/eval", post(eval_position_handler))
        .route(
            "/api/v1/chesscom/players/{username}/games",
            get(fetch_chesscom_player_games),
        )
        .with_state(state)
        .layer(TraceLayer::new_for_http())
        .layer(CorsLayer::permissive())
}

async fn health_handler(State(state): State<AppState>) -> Result<Json<HealthResponse>, ApiError> {
    let db_status = match &state.db_pool {
        Some(pool) => {
            database::check_health(pool)
                .await
                .map_err(|err| ApiError::ServiceUnavailable(err.to_string()))?;
            "connected"
        }
        None => "not_configured",
    };

    Ok(Json(HealthResponse {
        status: "ok",
        service: "piran-backend",
        version: env!("CARGO_PKG_VERSION"),
        database: db_status,
    }))
}

async fn create_game(
    State(state): State<AppState>,
    Json(payload): Json<CreateGameRequest>,
) -> Result<(StatusCode, Json<CreateGameResponse>), ApiError> {
    let parsed = pgn::parse_pgn(&payload.pgn, state.pgn_limits)?;
    let game_id = GameId::new();

    let response = CreateGameResponse {
        game_id,
        headers: parsed.headers.clone(),
        initial_fen: parsed.initial_fen.clone(),
        total_plies: parsed.plies.len(),
        result: parsed.result.clone(),
    };

    state.games.write().await.insert(
        game_id,
        StoredGame {
            id: game_id,
            parsed,
            raw_pgn: payload.pgn,
            latest_job_id: None,
        },
    );

    Ok((StatusCode::CREATED, Json(response)))
}

async fn list_games(State(state): State<AppState>) -> Json<Vec<GameSummary>> {
    let games = state.games.read().await;
    let reports = state.reports.read().await;

    let summaries = games
        .values()
        .map(|g| GameSummary {
            game_id: g.id,
            white: g.parsed.headers.white.clone(),
            black: g.parsed.headers.black.clone(),
            result: g.parsed.result.clone(),
            total_plies: g.parsed.plies.len(),
            has_report: reports.contains_key(&g.id),
        })
        .collect();

    Json(summaries)
}

async fn get_game(
    State(state): State<AppState>,
    Path(game_id): Path<Uuid>,
) -> Result<Json<GameDetailResponse>, ApiError> {
    let id = GameId(game_id);
    let games = state.games.read().await;
    let game = games
        .get(&id)
        .ok_or_else(|| ApiError::NotFound(format!("game `{game_id}` not found")))?;

    Ok(Json(GameDetailResponse {
        game_id: game.id,
        headers: game.parsed.headers.clone(),
        initial_fen: game.parsed.initial_fen.clone(),
        result: game.parsed.result.clone(),
        plies: game.parsed.plies.clone(),
    }))
}

async fn start_analysis(
    State(state): State<AppState>,
    Path(game_id): Path<Uuid>,
    Json(payload): Json<StartAnalysisRequest>,
) -> Result<(StatusCode, Json<StartAnalysisResponse>), ApiError> {
    let id = GameId(game_id);
    let previous_job = {
        let games = state.games.read().await;
        games
            .get(&id)
            .ok_or_else(|| ApiError::NotFound(format!("game `{game_id}` not found")))?
            .latest_job_id
    };

    if let Some(prev_id) = previous_job {
        let _ = state.job_queue.cancel_job(prev_id).await;
    }

    let parsed_game = {
        let games = state.games.read().await;
        games
            .get(&id)
            .ok_or_else(|| ApiError::NotFound(format!("game `{game_id}` not found")))?
            .parsed
            .clone()
    };

    let job_id = state
        .job_queue
        .enqueue_analysis(id, parsed_game, payload.level)
        .await;

    if let Some(game) = state.games.write().await.get_mut(&id) {
        game.latest_job_id = Some(job_id);
    }
    state.reports.write().await.remove(&id);

    Ok((
        StatusCode::ACCEPTED,
        Json(StartAnalysisResponse {
            job_id,
            game_id: id,
            status: JobStatus::Queued,
        }),
    ))
}

async fn get_job_status(
    State(state): State<AppState>,
    Path(job_id): Path<Uuid>,
) -> Result<Json<JobStatusResponse>, ApiError> {
    let snap = state.job_queue.get_job(JobId(job_id)).await?;
    Ok(Json(JobStatusResponse {
        job_id: snap.job_id,
        game_id: snap.game_id,
        status: snap.status,
        progress: snap.progress,
        error_message: snap.error_message,
    }))
}

async fn ensure_report_built(state: &AppState, game_id: GameId) -> Result<GameReport, ApiError> {
    if let Some(existing) = state.reports.read().await.get(&game_id).cloned() {
        return Ok(existing);
    }

    let latest_job_id = {
        let games = state.games.read().await;
        let game = games
            .get(&game_id)
            .ok_or_else(|| ApiError::NotFound(format!("game `{}` not found", game_id.0)))?;
        game.latest_job_id
            .ok_or_else(|| ApiError::Conflict("analysis has not been requested".to_string()))?
    };

    let snap = state.job_queue.get_job(latest_job_id).await?;
    match snap.status {
        JobStatus::Completed => {
            let raw = snap
                .result
                .ok_or_else(|| ApiError::Internal("completed job missing output".to_string()))?;
            let classifier = HybridClassifier::new(Arc::clone(&state.model));
            let report = reports::build_game_report(game_id, raw, &classifier).await?;
            state.reports.write().await.insert(game_id, report.clone());
            Ok(report)
        }
        JobStatus::Failed => Err(ApiError::Internal(
            snap.error_message
                .unwrap_or_else(|| "analysis job failed".to_string()),
        )),
        JobStatus::Cancelled => Err(ApiError::Conflict("analysis job was cancelled".to_string())),
        JobStatus::Pending | JobStatus::Queued | JobStatus::Running => Err(ApiError::Conflict(
            "analysis job is still running".to_string(),
        )),
    }
}

async fn get_game_analysis(
    State(state): State<AppState>,
    Path(game_id): Path<Uuid>,
) -> Result<Json<GameReport>, ApiError> {
    let report = ensure_report_built(&state, GameId(game_id)).await?;
    Ok(Json(report))
}

async fn get_ply_analysis(
    State(state): State<AppState>,
    Path((game_id, ply_index)): Path<(Uuid, usize)>,
) -> Result<Json<ClassifiedPly>, ApiError> {
    let report = ensure_report_built(&state, GameId(game_id)).await?;
    let ply = report
        .plies
        .into_iter()
        .find(|p| p.analysis.ply_index == ply_index)
        .ok_or_else(|| ApiError::NotFound(format!("ply `{ply_index}` not found")))?;
    Ok(Json(ply))
}

#[derive(Debug, Serialize)]
pub struct DatasetExportRow {
    pub game_id: GameId,
    pub ply_index: usize,
    pub player_color: crate::domain::PlayerColor,
    pub fen_before: String,
    pub move_uci: String,
    pub fen_after: String,
    pub features: crate::features::FeatureVector,
    pub label: crate::domain::MoveClassification,
    pub source: &'static str,
}

async fn export_game_dataset(
    State(state): State<AppState>,
    Path(game_id): Path<Uuid>,
) -> Result<Json<Vec<DatasetExportRow>>, ApiError> {
    let report = ensure_report_built(&state, GameId(game_id)).await?;
    let rows = report
        .plies
        .into_iter()
        .map(|p| DatasetExportRow {
            game_id: report.game_id,
            ply_index: p.analysis.ply_index,
            player_color: p.analysis.player_color,
            fen_before: p.analysis.fen_before,
            move_uci: p.analysis.actual_move_uci,
            fen_after: p.analysis.fen_after,
            features: p.features,
            label: p.classification.classification,
            source: "piran_review",
        })
        .collect();
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArenaActor {
    PiranModel,
    StockfishMax,
}

#[derive(Debug, Deserialize)]
pub struct ArenaStepRequest {
    pub fen: String,
    pub actor: ArenaActor,
}

#[derive(Debug, Serialize)]
pub struct ArenaStepResponse {
    pub move_uci: String,
    pub move_san: String,
    pub fen_after: String,
    pub white_evaluation: WhiteEvaluation,
    pub is_check: bool,
    pub is_checkmate: bool,
    pub is_game_over: bool,
    pub model_score: Option<f64>,
}

async fn arena_step_handler(
    State(state): State<AppState>,
    Json(payload): Json<ArenaStepRequest>,
) -> Result<Json<ArenaStepResponse>, ApiError> {
    let mut pos =
        Position::from_fen(&payload.fen).map_err(|err| ApiError::BadRequest(err.to_string()))?;

    if pos.is_game_over() {
        return Err(ApiError::Conflict("game is already over".to_string()));
    }

    let side_to_move = pos.side_to_move();

    match payload.actor {
        ArenaActor::StockfishMax => {
            let bot_res = state
                .engine
                .play_bot_move(BotMoveRequest {
                    fen: payload.fen,
                    side_to_move,
                    target_elo: 3200,
                })
                .await
                .map_err(|err| ApiError::Internal(err.to_string()))?;

            let applied = pos
                .play_uci(&bot_res.move_uci)
                .map_err(|err| ApiError::Internal(err.to_string()))?;

            Ok(Json(ArenaStepResponse {
                move_uci: applied.uci,
                move_san: applied.san,
                fen_after: applied.fen_after,
                white_evaluation: bot_res.white_evaluation,
                is_check: pos.is_check(),
                is_checkmate: pos.is_checkmate(),
                is_game_over: pos.is_game_over(),
                model_score: None,
            }))
        }
        ArenaActor::PiranModel => {
            let fen_for_search = payload.fen.clone();
            let search_lock = Arc::clone(&state.piran_search);
            let search_res = tokio::task::spawn_blocking(move || {
                let mut engine = search_lock.blocking_lock();
                crate::piran_engine::search_position_fen_with(
                    &mut engine,
                    &fen_for_search,
                    crate::piran_engine::SearchLimits {
                        max_depth: 10,
                        time_limit_ms: Some(900),
                    },
                )
            })
            .await
            .map_err(|err| ApiError::Internal(err.to_string()))?
            .map_err(ApiError::Internal)?;

            let applied = pos
                .play_uci(&search_res.best_move_uci)
                .map_err(|err| ApiError::Internal(err.to_string()))?;

            let normalized_score = ((search_res.score_cp as f64) / 400.0).tanh() * 0.5 + 0.5;

            Ok(Json(ArenaStepResponse {
                move_uci: applied.uci,
                move_san: applied.san,
                fen_after: applied.fen_after,
                white_evaluation: search_res.white_eval,
                is_check: pos.is_check(),
                is_checkmate: pos.is_checkmate(),
                is_game_over: pos.is_game_over(),
                model_score: Some(normalized_score),
            }))
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct BotMoveHttpRequest {
    pub fen: String,
    pub target_elo: u16,
    #[serde(default)]
    pub use_piran_engine: bool,
}

#[derive(Debug, Serialize)]
pub struct BotMoveHttpResponse {
    pub move_uci: String,
    pub move_san: String,
    pub fen_after: String,
    pub white_evaluation: WhiteEvaluation,
    pub is_check: bool,
    pub is_checkmate: bool,
    pub is_game_over: bool,
}

async fn play_bot_move_handler(
    State(state): State<AppState>,
    Json(payload): Json<BotMoveHttpRequest>,
) -> Result<Json<BotMoveHttpResponse>, ApiError> {
    let mut pos =
        Position::from_fen(&payload.fen).map_err(|err| ApiError::BadRequest(err.to_string()))?;

    if pos.is_game_over() {
        return Err(ApiError::Conflict("game is already over".to_string()));
    }

    let side_to_move = pos.side_to_move();
    let (move_uci, white_evaluation) = if payload.use_piran_engine {
        let mut piran = state.piran_search.clone().lock_owned().await;
        let fen = payload.fen.clone();
        let outcome = tokio::task::spawn_blocking(move || {
            crate::piran_engine::search_position_fen_with(
                &mut piran,
                &fen,
                crate::piran_engine::SearchLimits {
                    max_depth: 16,
                    time_limit_ms: Some(400),
                },
            )
        })
        .await
        .map_err(|err| ApiError::Internal(err.to_string()))?
        .map_err(ApiError::Internal)?;
        (outcome.best_move_uci, outcome.white_eval)
    } else {
        let bot_res = state
            .engine
            .play_bot_move(BotMoveRequest {
                fen: payload.fen,
                side_to_move,
                target_elo: payload.target_elo,
            })
            .await
            .map_err(|err| ApiError::Internal(err.to_string()))?;
        (bot_res.move_uci, bot_res.white_evaluation)
    };

    let applied = pos
        .play_uci(&move_uci)
        .map_err(|err| ApiError::Internal(err.to_string()))?;

    Ok(Json(BotMoveHttpResponse {
        move_uci: applied.uci,
        move_san: applied.san,
        fen_after: applied.fen_after,
        white_evaluation,
        is_check: pos.is_check(),
        is_checkmate: pos.is_checkmate(),
        is_game_over: pos.is_game_over(),
    }))
}

#[derive(Debug, Deserialize)]
pub struct PositionEvalRequest {
    pub fen: String,
}

#[derive(Debug, Serialize)]
pub struct PositionEvalResponse {
    pub white_evaluation: WhiteEvaluation,
    pub best_move_uci: Option<String>,
    pub depth: u32,
    pub principal_variation: Vec<String>,
}

async fn eval_position_handler(
    State(state): State<AppState>,
    Json(payload): Json<PositionEvalRequest>,
) -> Result<Json<PositionEvalResponse>, ApiError> {
    let pos =
        Position::from_fen(&payload.fen).map_err(|err| ApiError::BadRequest(err.to_string()))?;
    if pos.is_game_over() {
        let eval = if pos.is_checkmate() {
            let winner_is_white = pos.side_to_move() == crate::domain::PlayerColor::Black;
            WhiteEvaluation::Mate(if winner_is_white { 1 } else { -1 })
        } else {
            WhiteEvaluation::Centipawns(crate::domain::WhiteCentipawns(0))
        };
        return Ok(Json(PositionEvalResponse {
            white_evaluation: eval,
            best_move_uci: None,
            depth: 0,
            principal_variation: Vec::new(),
        }));
    }

    let res = state
        .engine
        .analyze_position(crate::engine::EngineSearchRequest {
            fen: payload.fen,
            side_to_move: pos.side_to_move(),
            level: crate::domain::AnalysisLevel::Quick,
            multi_pv: 1,
        })
        .await
        .map_err(|err| ApiError::Internal(err.to_string()))?;

    let top = res
        .lines
        .first()
        .ok_or_else(|| ApiError::Internal("engine returned no evaluation lines".to_string()))?;
    Ok(Json(PositionEvalResponse {
        white_evaluation: top.white_evaluation,
        best_move_uci: Some(top.best_move_uci.clone()),
        depth: top.depth,
        principal_variation: top.principal_variation.clone(),
    }))
}

async fn get_current_model(State(state): State<AppState>) -> Json<ModelMetadata> {
    Json(state.model.metadata().clone())
}

#[derive(Debug, Serialize)]
pub struct AdminBenchmarkResponse {
    pub active_model: ModelMetadata,
    pub reference_engine: &'static str,
    pub artifact_metadata: Option<serde_json::Value>,
}

async fn get_admin_benchmark(State(state): State<AppState>) -> Json<AdminBenchmarkResponse> {
    let candidate_paths = [
        "ml/artifacts/current/metadata.json",
        "../ml/artifacts/current/metadata.json",
    ];
    let mut artifact_metadata = None;
    for path in candidate_paths {
        if let Ok(raw) = tokio::fs::read_to_string(path).await {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                artifact_metadata = Some(parsed);
                break;
            }
        }
    }

    Json(AdminBenchmarkResponse {
        active_model: state.model.metadata().clone(),
        reference_engine: "Stockfish (UCI)",
        artifact_metadata,
    })
}

#[derive(Debug, Deserialize)]
struct ChessComGamesQuery {
    #[serde(default)]
    reviewed_only: bool,
    limit: Option<usize>,
}

async fn fetch_chesscom_player_games(
    State(state): State<AppState>,
    Path(username): Path<String>,
    Query(query): Query<ChessComGamesQuery>,
) -> Result<Json<ChessComPlayerGames>, ApiError> {
    let max_games = query.limit.unwrap_or(50).clamp(1, 100);
    let data = state
        .chesscom
        .fetch_player_games(&username, max_games, query.reviewed_only)
        .await?;
    Ok(Json(data))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::Request,
    };
    use tower::util::ServiceExt;

    #[tokio::test]
    async fn health_endpoint_returns_ok_without_db_pool() {
        let app = router(AppState::for_testing());
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn full_game_upload_analysis_and_report_flow() {
        let state = AppState::for_testing();
        let app = router(state.clone());

        // 1. Reject invalid PGN
        let bad_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/games")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"pgn":"   "}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_res.status(), StatusCode::BAD_REQUEST);

        // 2. Upload valid PGN
        let create_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/games")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"pgn":"[White \"A\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 e5 *"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create_res.status(), StatusCode::CREATED);
        let bytes = to_bytes(create_res.into_body(), 1024 * 64).await.unwrap();
        let created: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let game_id = created["game_id"].as_str().unwrap();

        // 3. Start analysis
        let start_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/v1/games/{game_id}/analysis"))
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"level":"quick"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(start_res.status(), StatusCode::ACCEPTED);
        let start_bytes = to_bytes(start_res.into_body(), 1024 * 64).await.unwrap();
        let started: serde_json::Value = serde_json::from_slice(&start_bytes).unwrap();
        let job_id_str = started["job_id"].as_str().unwrap();
        let job_uuid: Uuid = job_id_str.parse().unwrap();

        state
            .job_queue
            .await_completion(JobId(job_uuid))
            .await
            .unwrap();

        let job_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v1/analysis/{job_id_str}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(job_res.status(), StatusCode::OK);

        let list_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/games")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(list_res.status(), StatusCode::OK);

        // 4. Fetch report & single ply (both canonical /plies/ and /moves/ alias) & current model
        let report_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v1/games/{game_id}/analysis"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(report_res.status(), StatusCode::OK);

        let ply_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v1/games/{game_id}/plies/1"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ply_res.status(), StatusCode::OK);

        let move_alias_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v1/games/{game_id}/moves/1"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(move_alias_res.status(), StatusCode::OK);

        let missing_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v1/games/{}", Uuid::new_v4()))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(missing_res.status(), StatusCode::NOT_FOUND);

        let model_res = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/models/current")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(model_res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn fetches_chesscom_games_and_filters_reviewed_only() {
        let app = router(AppState::for_testing());

        let all_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/chesscom/players/hikaru/games")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(all_res.status(), StatusCode::OK);
        let all_bytes = to_bytes(all_res.into_body(), 1024 * 64).await.unwrap();
        let all_json: serde_json::Value = serde_json::from_slice(&all_bytes).unwrap();
        assert_eq!(all_json["games"].as_array().unwrap().len(), 3);

        let rev_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/chesscom/players/hikaru/games?reviewed_only=true&limit=2")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rev_res.status(), StatusCode::OK);
        let rev_bytes = to_bytes(rev_res.into_body(), 1024 * 64).await.unwrap();
        let rev_json: serde_json::Value = serde_json::from_slice(&rev_bytes).unwrap();
        assert_eq!(rev_json["games"].as_array().unwrap().len(), 2);
        assert_eq!(rev_json["games"][0]["has_chesscom_review"], true);
        assert_eq!(rev_json["games"][1]["has_chesscom_review"], true);

        let missing_res = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/chesscom/players/missinguser/games")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(missing_res.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn bot_move_endpoint_returns_legal_move_and_eval() {
        let app = router(AppState::for_testing());
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/bot/move")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","target_elo":1000}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = to_bytes(res.into_body(), 1024 * 64).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["move_uci"], "e2e4");
        assert_eq!(json["move_san"], "e4");
    }

    #[tokio::test]
    async fn admin_benchmark_endpoint_returns_model_info() {
        let app = router(AppState::for_testing());
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/admin/benchmark")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn arena_step_endpoint_plays_for_piran_model_and_stockfish() {
        let app = router(AppState::for_testing());
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/arena/step")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","actor":"piran_model"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = to_bytes(res.into_body(), 1024 * 64).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert!(json["model_score"].as_f64().is_some());
    }

    #[tokio::test]
    async fn eval_position_endpoint_returns_eval_and_best_move() {
        let app = router(AppState::for_testing());
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/engine/eval")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = to_bytes(res.into_body(), 1024 * 64).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["best_move_uci"], "e2e4");
        assert!(json["depth"].as_u64().is_some());
    }

    #[tokio::test]
    async fn bot_move_with_piran_engine_returns_legal_move() {
        let app = router(AppState::for_testing());
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/bot/move")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","target_elo":2323,"use_piran_engine":true}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = to_bytes(res.into_body(), 1024 * 64).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert!(json["move_uci"].as_str().is_some_and(|s| s.len() >= 4));
        assert_eq!(json["is_game_over"], false);
    }
}
