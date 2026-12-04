use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Serialize;
use sqlx::PgPool;
use thiserror::Error;
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use crate::database;

#[derive(Clone)]
pub struct AppState {
    pub db_pool: Option<PgPool>,
}

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("service dependency unavailable: {0}")]
    ServiceUnavailable(String),
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, msg) = match &self {
            Self::ServiceUnavailable(detail) => (StatusCode::SERVICE_UNAVAILABLE, detail.clone()),
        };
        (status, Json(ErrorBody { error: msg })).into_response()
    }
}

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub version: &'static str,
    pub database: &'static str,
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(health_handler))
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

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::util::ServiceExt;

    #[tokio::test]
    async fn health_endpoint_returns_ok_without_db_pool() {
        let app = router(AppState { db_pool: None });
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
}
