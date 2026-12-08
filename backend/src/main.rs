use std::process::ExitCode;
use std::sync::Arc;

use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use piran_backend::{
    api::{self, AppState},
    chesscom::LiveChessComClient,
    config::AppConfig,
    database,
    engine::StockfishUciAdapter,
    ml_client::{HttpMlClientAdapter, MoveClassifierModel, RuleFallbackModel},
    pgn::PgnLimits,
};

#[tokio::main]
async fn main() -> ExitCode {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "piran_backend=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = match AppConfig::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            tracing::error!("configuration error: {err}");
            return ExitCode::FAILURE;
        }
    };

    let db_pool = match database::create_pool(&config.database_url).await {
        Ok(pool) => {
            if let Err(err) = database::run_migrations(&pool).await {
                tracing::warn!("database migration failed ({err}); continuing without DB pool");
                None
            } else {
                Some(pool)
            }
        }
        Err(err) => {
            tracing::warn!("PostgreSQL unavailable ({err}); starting in in-memory mode");
            None
        }
    };

    let stockfish_bin = std::env::var("STOCKFISH_PATH").unwrap_or_else(|_| {
        if std::path::Path::new("/usr/games/stockfish").exists() {
            "/usr/games/stockfish".to_string()
        } else {
            "stockfish".to_string()
        }
    });
    tracing::info!("using Stockfish binary path: {stockfish_bin}");
    let engine = Arc::new(StockfishUciAdapter::new(stockfish_bin, 2, 128));
    let model: Arc<dyn MoveClassifierModel> = match std::env::var("ML_SERVICE_URL") {
        Ok(url) if !url.trim().is_empty() => {
            tracing::info!("using HTTP ML inference service at {url}");
            match HttpMlClientAdapter::new(url, "2.0.0") {
                Ok(adapter) => Arc::new(adapter),
                Err(err) => {
                    tracing::warn!("ML client init failed ({err}); falling back to baseline");
                    Arc::new(RuleFallbackModel::new())
                }
            }
        }
        _ => Arc::new(RuleFallbackModel::new()),
    };
    let chesscom = match LiveChessComClient::new() {
        Ok(c) => Arc::new(c),
        Err(err) => {
            tracing::error!("failed to initialize Chess.com HTTP client: {err}");
            return ExitCode::FAILURE;
        }
    };
    let limits = PgnLimits {
        max_bytes: config.max_pgn_bytes,
        max_plies: config.max_plies,
    };

    let app = api::router(AppState::new(db_pool, engine, model, chesscom, limits));

    let listener = match tokio::net::TcpListener::bind(config.server_addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!("failed to bind {}: {err}", config.server_addr);
            return ExitCode::FAILURE;
        }
    };

    tracing::info!("piran-backend listening on {}", config.server_addr);

    if let Err(err) = axum::serve(listener, app).await {
        tracing::error!("server error: {err}");
        return ExitCode::FAILURE;
    }

    ExitCode::SUCCESS
}
