use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ChessComError {
    #[error("invalid Chess.com username `{0}`")]
    InvalidUsername(String),

    #[error("Chess.com player `{0}` not found")]
    PlayerNotFound(String),

    #[error("Chess.com API request failed: {0}")]
    Upstream(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChessComPlayerProfile {
    pub username: String,
    pub avatar: Option<String>,
    pub title: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChessComAccuracies {
    pub white: f64,
    pub black: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChessComPlayerSide {
    pub username: String,
    pub rating: i32,
    pub result: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChessComGameItem {
    pub url: String,
    pub time_class: String,
    pub time_control: String,
    pub end_time: u64,
    pub white: ChessComPlayerSide,
    pub black: ChessComPlayerSide,
    pub accuracies: Option<ChessComAccuracies>,
    pub has_chesscom_review: bool,
    pub pgn: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChessComPlayerGames {
    pub profile: ChessComPlayerProfile,
    pub games: Vec<ChessComGameItem>,
}

#[async_trait]
pub trait ChessComClient: Send + Sync {
    async fn fetch_player_games(
        &self,
        username: &str,
        max_games: usize,
        reviewed_only: bool,
    ) -> Result<ChessComPlayerGames, ChessComError>;
}

pub struct LiveChessComClient {
    http: reqwest::Client,
}

impl LiveChessComClient {
    pub fn new() -> Result<Self, ChessComError> {
        let http = reqwest::Client::builder()
            .user_agent("PiranChessAnalysis/0.1 (contact: piran-app)")
            .build()
            .map_err(|e| ChessComError::Upstream(e.to_string()))?;
        Ok(Self { http })
    }
}

#[derive(Deserialize)]
struct RawProfile {
    username: Option<String>,
    avatar: Option<String>,
    title: Option<String>,
    url: String,
}

#[derive(Deserialize)]
struct RawArchives {
    archives: Vec<String>,
}

#[derive(Deserialize)]
struct RawGamesResponse {
    games: Vec<RawGame>,
}

#[derive(Deserialize)]
struct RawGame {
    url: String,
    pgn: Option<String>,
    rules: Option<String>,
    time_class: Option<String>,
    time_control: Option<String>,
    end_time: Option<u64>,
    white: RawSide,
    black: RawSide,
    accuracies: Option<ChessComAccuracies>,
}

#[derive(Deserialize)]
struct RawSide {
    username: String,
    rating: i32,
    result: String,
}

fn validate_username(raw: &str) -> Result<String, ChessComError> {
    let trimmed = raw.trim().to_lowercase();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(ChessComError::InvalidUsername(raw.to_string()));
    }
    Ok(trimmed)
}

#[async_trait]
impl ChessComClient for LiveChessComClient {
    async fn fetch_player_games(
        &self,
        username: &str,
        max_games: usize,
        reviewed_only: bool,
    ) -> Result<ChessComPlayerGames, ChessComError> {
        let clean_user = validate_username(username)?;
        let profile_url = format!("https://api.chess.com/pub/player/{clean_user}");
        let profile_res = self
            .http
            .get(&profile_url)
            .send()
            .await
            .map_err(|e| ChessComError::Upstream(e.to_string()))?;

        if profile_res.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(ChessComError::PlayerNotFound(clean_user));
        }
        if !profile_res.status().is_success() {
            return Err(ChessComError::Upstream(format!(
                "profile HTTP {}",
                profile_res.status()
            )));
        }

        let raw_profile: RawProfile = profile_res
            .json()
            .await
            .map_err(|e| ChessComError::Upstream(e.to_string()))?;

        let archives_url = format!("https://api.chess.com/pub/player/{clean_user}/games/archives");
        let archives_res = self
            .http
            .get(&archives_url)
            .send()
            .await
            .map_err(|e| ChessComError::Upstream(e.to_string()))?;

        if !archives_res.status().is_success() {
            return Err(ChessComError::Upstream(format!(
                "archives HTTP {}",
                archives_res.status()
            )));
        }

        let raw_archives: RawArchives = archives_res
            .json()
            .await
            .map_err(|e| ChessComError::Upstream(e.to_string()))?;

        let max_archives = if reviewed_only { 12 } else { 3 };
        let mut collected = Vec::new();
        for archive_url in raw_archives.archives.iter().rev().take(max_archives) {
            let month_res = self
                .http
                .get(archive_url)
                .send()
                .await
                .map_err(|e| ChessComError::Upstream(e.to_string()))?;
            if !month_res.status().is_success() {
                continue;
            }
            let raw_games: RawGamesResponse = month_res
                .json()
                .await
                .map_err(|e| ChessComError::Upstream(e.to_string()))?;

            for g in raw_games.games.into_iter().rev() {
                if g.rules.as_deref() != Some("chess") {
                    continue;
                }
                let has_review = g.accuracies.is_some();
                if reviewed_only && !has_review {
                    continue;
                }
                let Some(pgn) = g.pgn.filter(|p| !p.trim().is_empty()) else {
                    continue;
                };
                collected.push(ChessComGameItem {
                    url: g.url,
                    time_class: g.time_class.unwrap_or_else(|| "rapid".to_string()),
                    time_control: g.time_control.unwrap_or_else(|| "600".to_string()),
                    end_time: g.end_time.unwrap_or(0),
                    white: ChessComPlayerSide {
                        username: g.white.username,
                        rating: g.white.rating,
                        result: g.white.result,
                    },
                    black: ChessComPlayerSide {
                        username: g.black.username,
                        rating: g.black.rating,
                        result: g.black.result,
                    },
                    accuracies: g.accuracies,
                    has_chesscom_review: has_review,
                    pgn,
                });
                if collected.len() >= max_games {
                    break;
                }
            }
            if collected.len() >= max_games {
                break;
            }
        }

        Ok(ChessComPlayerGames {
            profile: ChessComPlayerProfile {
                username: raw_profile.username.unwrap_or(clean_user),
                avatar: raw_profile.avatar,
                title: raw_profile.title,
                url: raw_profile.url,
            },
            games: collected,
        })
    }
}

/// Deterministic Chess.com client for unit and API tests.
pub struct FakeChessComClient;

#[async_trait]
impl ChessComClient for FakeChessComClient {
    async fn fetch_player_games(
        &self,
        username: &str,
        max_games: usize,
        reviewed_only: bool,
    ) -> Result<ChessComPlayerGames, ChessComError> {
        let clean = validate_username(username)?;
        if clean == "missinguser" {
            return Err(ChessComError::PlayerNotFound(clean));
        }
        let mut games = vec![
            ChessComGameItem {
                url: "https://www.chess.com/game/live/1".to_string(),
                time_class: "rapid".to_string(),
                time_control: "600".to_string(),
                end_time: 1_700_000_000,
                white: ChessComPlayerSide {
                    username: clean.clone(),
                    rating: 2100,
                    result: "win".to_string(),
                },
                black: ChessComPlayerSide {
                    username: "opponent1".to_string(),
                    rating: 2050,
                    result: "resigned".to_string(),
                },
                accuracies: Some(ChessComAccuracies {
                    white: 91.2,
                    black: 78.4,
                }),
                has_chesscom_review: true,
                pgn: "[White \"test\"]\n[Black \"opponent1\"]\n[Result \"1-0\"]\n\n1. e4 e5 2. Nf3 Nc6 1-0".to_string(),
            },
            ChessComGameItem {
                url: "https://www.chess.com/game/live/2".to_string(),
                time_class: "blitz".to_string(),
                time_control: "180".to_string(),
                end_time: 1_699_999_000,
                white: ChessComPlayerSide {
                    username: "opponent2".to_string(),
                    rating: 2010,
                    result: "win".to_string(),
                },
                black: ChessComPlayerSide {
                    username: clean.clone(),
                    rating: 2100,
                    result: "checkmated".to_string(),
                },
                accuracies: None,
                has_chesscom_review: false,
                pgn: "[White \"opponent2\"]\n[Black \"test\"]\n[Result \"1-0\"]\n\n1. d4 d5 1-0".to_string(),
            },
            ChessComGameItem {
                url: "https://www.chess.com/game/live/3".to_string(),
                time_class: "rapid".to_string(),
                time_control: "600".to_string(),
                end_time: 1_699_998_000,
                white: ChessComPlayerSide {
                    username: clean.clone(),
                    rating: 2105,
                    result: "win".to_string(),
                },
                black: ChessComPlayerSide {
                    username: "opponent3".to_string(),
                    rating: 2070,
                    result: "resigned".to_string(),
                },
                accuracies: Some(ChessComAccuracies {
                    white: 94.0,
                    black: 82.1,
                }),
                has_chesscom_review: true,
                pgn: "[White \"test\"]\n[Black \"opponent3\"]\n[Result \"1-0\"]\n\n1. c4 e5 2. Nc3 Nf6 1-0".to_string(),
            },
        ];
        if reviewed_only {
            games.retain(|g| g.has_chesscom_review);
        }
        games.truncate(max_games);
        Ok(ChessComPlayerGames {
            profile: ChessComPlayerProfile {
                username: clean.clone(),
                avatar: None,
                title: Some("GM".to_string()),
                url: format!("https://www.chess.com/member/{clean}"),
            },
            games,
        })
    }
}
