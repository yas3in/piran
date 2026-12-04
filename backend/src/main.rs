use std::process::ExitCode;

use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use piran_backend::{
    api::{self, AppState},
    config::AppConfig,
    database,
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
                tracing::error!("database migration failed: {err}");
                return ExitCode::FAILURE;
            }
            Some(pool)
        }
        Err(err) => {
            tracing::error!("database connection failed: {err}");
            return ExitCode::FAILURE;
        }
    };

    let app = api::router(AppState { db_pool });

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
