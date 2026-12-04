use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Unique identifier for a `Game`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct GameId(pub Uuid);

impl GameId {
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for GameId {
    fn default() -> Self {
        Self::new()
    }
}

/// Unique identifier for an `AnalysisJob`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct JobId(pub Uuid);

impl JobId {
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for JobId {
    fn default() -> Self {
        Self::new()
    }
}

/// Engine evaluation in centipawns from **White's perspective**
/// (positive favors White, negative favors Black).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct WhiteCentipawns(pub i32);

impl WhiteCentipawns {
    /// Converts a side-to-move evaluation (positive favors `side_to_move`) into White's perspective.
    pub fn from_side_to_move(cp: i32, side_to_move: PlayerColor) -> Self {
        match side_to_move {
            PlayerColor::White => Self(cp),
            PlayerColor::Black => Self(-cp),
        }
    }

    /// Returns the evaluation from `player`'s perspective (positive favors `player`).
    pub fn for_player(self, player: PlayerColor) -> i32 {
        match player {
            PlayerColor::White => self.0,
            PlayerColor::Black => -self.0,
        }
    }

    /// Computes non-negative Centipawn Loss (CPL) from the moving player's perspective.
    pub fn centipawn_loss(before: Self, after: Self, moving_player: PlayerColor) -> u32 {
        let before_player = before.for_player(moving_player);
        let after_player = after.for_player(moving_player);
        before_player.saturating_sub(after_player).max(0) as u32
    }
}

/// Estimated game score in `[0.0, 1.0]` from **White's perspective**,
/// defined as `P(Win) + 0.5 * P(Draw)`.
#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Serialize, Deserialize)]
pub struct ExpectedPoints(f64);

impl ExpectedPoints {
    pub const EVEN: Self = Self(0.5);

    pub fn new(value: f64) -> Option<Self> {
        if (0.0..=1.0).contains(&value) && !value.is_nan() {
            Some(Self(value))
        } else {
            None
        }
    }

    pub fn value(self) -> f64 {
        self.0
    }

    /// Returns Expected Points from `player`'s perspective (`1.0 - value` for Black).
    pub fn for_player(self, player: PlayerColor) -> f64 {
        match player {
            PlayerColor::White => self.0,
            PlayerColor::Black => 1.0 - self.0,
        }
    }

    /// Non-negative Expected Points Loss from `moving_player`'s perspective.
    pub fn loss(before: Self, after: Self, moving_player: PlayerColor) -> f64 {
        (before.for_player(moving_player) - after.for_player(moving_player)).max(0.0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayerColor {
    White,
    Black,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MoveClassification {
    Best,
    Excellent,
    Good,
    Inaccuracy,
    Mistake,
    Blunder,
    Great,
    Brilliant,
    Miss,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnalysisLevel {
    Quick,
    Normal,
    Deep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Pending,
    Queued,
    Running,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum GameResult {
    WhiteWin,
    BlackWin,
    Draw,
    Ongoing,
}

impl GameResult {
    pub fn from_pgn_str(raw: &str) -> Option<Self> {
        match raw.trim() {
            "1-0" => Some(Self::WhiteWin),
            "0-1" => Some(Self::BlackWin),
            "1/2-1/2" => Some(Self::Draw),
            "*" => Some(Self::Ongoing),
            _ => None,
        }
    }

    pub fn as_pgn_str(&self) -> &'static str {
        match self {
            Self::WhiteWin => "1-0",
            Self::BlackWin => "0-1",
            Self::Draw => "1/2-1/2",
            Self::Ongoing => "*",
        }
    }
}
