use std::net::SocketAddr;
use thiserror::Error;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub server_addr: SocketAddr,
    pub database_url: String,
    pub redis_url: String,
    pub max_pgn_bytes: usize,
    pub max_plies: usize,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("invalid environment variable `{name}`: {reason}")]
    Invalid { name: &'static str, reason: String },
}

impl AppConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        let server_addr_raw =
            std::env::var("SERVER_ADDR").unwrap_or_else(|_| "0.0.0.0:8080".to_string());
        let server_addr: SocketAddr =
            server_addr_raw
                .parse()
                .map_err(|err| ConfigError::Invalid {
                    name: "SERVER_ADDR",
                    reason: format!("{err}"),
                })?;

        let database_url = std::env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://piran:piran@localhost:5432/piran".to_string());

        let redis_url =
            std::env::var("REDIS_URL").unwrap_or_else(|_| "redis://localhost:6379".to_string());

        let max_pgn_bytes = parse_usize_env("MAX_PGN_BYTES", 262_144)?;
        let max_plies = parse_usize_env("MAX_PLIES", 500)?;

        Ok(Self {
            server_addr,
            database_url,
            redis_url,
            max_pgn_bytes,
            max_plies,
        })
    }
}

fn parse_usize_env(name: &'static str, default: usize) -> Result<usize, ConfigError> {
    match std::env::var(name) {
        Ok(raw) => raw.parse::<usize>().map_err(|err| ConfigError::Invalid {
            name,
            reason: format!("{err}"),
        }),
        Err(_) => Ok(default),
    }
}
