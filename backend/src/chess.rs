use shakmaty::{
    fen::Fen,
    san::{San, SanPlus},
    CastlingMode, Chess, Color, Position as ShakmatyPosition,
};
use thiserror::Error;

use crate::domain::PlayerColor;

#[derive(Debug, Error)]
pub enum ChessError {
    #[error("invalid FEN `{fen}`: {reason}")]
    InvalidFen { fen: String, reason: String },

    #[error("illegal or malformed SAN move `{san}`: {reason}")]
    IllegalMove { san: String, reason: String },
}

/// Wrapper around a legal chess `Position` hiding the underlying board library.
#[derive(Debug, Clone)]
pub struct Position {
    inner: Chess,
}

#[derive(Debug, Clone)]
pub struct AppliedMove {
    pub san: String,
    pub uci: String,
    pub fen_before: String,
    pub fen_after: String,
    pub player_color: PlayerColor,
    pub fullmove_number: u32,
}

impl Position {
    pub fn starting() -> Self {
        Self {
            inner: Chess::default(),
        }
    }

    pub fn from_fen(fen_str: &str) -> Result<Self, ChessError> {
        let parsed: Fen = fen_str.parse().map_err(|err| ChessError::InvalidFen {
            fen: fen_str.to_string(),
            reason: format!("{err}"),
        })?;

        let inner: Chess = parsed
            .into_position(CastlingMode::Standard)
            .map_err(|err| ChessError::InvalidFen {
                fen: fen_str.to_string(),
                reason: format!("{err}"),
            })?;

        Ok(Self { inner })
    }

    pub fn to_fen(&self) -> String {
        Fen::from_position(self.inner.clone(), shakmaty::EnPassantMode::Legal).to_string()
    }

    pub fn side_to_move(&self) -> PlayerColor {
        match self.inner.turn() {
            Color::White => PlayerColor::White,
            Color::Black => PlayerColor::Black,
        }
    }

    pub fn fullmove_number(&self) -> u32 {
        self.inner.fullmoves().get()
    }

    /// Validates and applies a UCI move, returning the resulting `AppliedMove` details.
    pub fn play_uci(&mut self, uci_str: &str) -> Result<AppliedMove, ChessError> {
        let uci_move: shakmaty::uci::UciMove =
            uci_str.parse().map_err(|err| ChessError::IllegalMove {
                san: uci_str.to_string(),
                reason: format!("{err}"),
            })?;

        let mv = uci_move
            .to_move(&self.inner)
            .map_err(|err| ChessError::IllegalMove {
                san: uci_str.to_string(),
                reason: format!("{err}"),
            })?;

        let fen_before = self.to_fen();
        let player_color = self.side_to_move();
        let fullmove_number = self.fullmove_number();
        let canonical_san = San::from_move(&self.inner, &mv).to_string();
        let uci = mv.to_uci(CastlingMode::Standard).to_string();

        self.inner.play_unchecked(&mv);
        let fen_after = self.to_fen();

        Ok(AppliedMove {
            san: canonical_san,
            uci,
            fen_before,
            fen_after,
            player_color,
            fullmove_number,
        })
    }

    pub fn is_check(&self) -> bool {
        self.inner.is_check()
    }

    pub fn is_checkmate(&self) -> bool {
        self.inner.is_checkmate()
    }

    pub fn is_game_over(&self) -> bool {
        self.inner.is_game_over()
    }

    pub fn legal_uci_moves(&self) -> Vec<String> {
        self.inner
            .legal_moves()
            .into_iter()
            .map(|mv| mv.to_uci(CastlingMode::Standard).to_string())
            .collect()
    }

    /// Validates and applies a SAN move, returning the resulting `AppliedMove` details.
    pub fn play_san(&mut self, san_str: &str) -> Result<AppliedMove, ChessError> {
        let san_plus: SanPlus = san_str.parse().map_err(|err| ChessError::IllegalMove {
            san: san_str.to_string(),
            reason: format!("{err}"),
        })?;

        let mv = san_plus
            .san
            .to_move(&self.inner)
            .map_err(|err| ChessError::IllegalMove {
                san: san_str.to_string(),
                reason: format!("{err}"),
            })?;

        let fen_before = self.to_fen();
        let player_color = self.side_to_move();
        let fullmove_number = self.fullmove_number();
        let canonical_san = San::from_move(&self.inner, &mv).to_string();
        let uci = mv.to_uci(CastlingMode::Standard).to_string();

        self.inner.play_unchecked(&mv);
        let fen_after = self.to_fen();

        Ok(AppliedMove {
            san: canonical_san,
            uci,
            fen_before,
            fen_after,
            player_color,
            fullmove_number,
        })
    }
}
