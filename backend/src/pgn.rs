use std::collections::BTreeMap;

use pgn_reader::{BufferedReader, Outcome, RawHeader, SanPlus, Skip, Visitor};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::chess::{ChessError, Position};
use crate::domain::{GameResult, PlayerColor};

#[derive(Debug, Clone, Copy)]
pub struct PgnLimits {
    pub max_bytes: usize,
    pub max_plies: usize,
}

impl Default for PgnLimits {
    fn default() -> Self {
        Self {
            max_bytes: 262_144,
            max_plies: 500,
        }
    }
}

#[derive(Debug, Error)]
pub enum PgnError {
    #[error("PGN input is empty")]
    EmptyInput,

    #[error("PGN input exceeds maximum size of {max_bytes} bytes (got {actual_bytes} bytes)")]
    PayloadTooLarge {
        max_bytes: usize,
        actual_bytes: usize,
    },

    #[error("PGN contains {actual_plies} plies, exceeding limit of {max_plies}")]
    TooManyPlies {
        max_plies: usize,
        actual_plies: usize,
    },

    #[error("PGN contains no legal plies")]
    NoMoves,

    #[error("invalid PGN syntax: {0}")]
    Malformed(String),

    #[error("invalid starting position: {0}")]
    InvalidStartPosition(#[source] ChessError),

    #[error("illegal move at ply {ply_index}: {source}")]
    IllegalMove {
        ply_index: usize,
        #[source]
        source: ChessError,
    },

    #[error("invalid game result `{0}`")]
    InvalidResult(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameHeaders {
    pub white: String,
    pub black: String,
    pub event: Option<String>,
    pub site: Option<String>,
    pub date: Option<String>,
    pub round: Option<String>,
    pub extra: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedPly {
    pub ply_index: usize,
    pub move_number: u32,
    pub player_color: PlayerColor,
    pub san: String,
    pub uci: String,
    pub fen_before: String,
    pub fen_after: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedGame {
    pub headers: GameHeaders,
    pub initial_fen: String,
    pub plies: Vec<ParsedPly>,
    pub result: GameResult,
}

/// Parses and validates the first game in a PGN payload against size, ply-count,
/// starting position, and move-legality constraints.
pub fn parse_pgn(input: &str, limits: PgnLimits) -> Result<ParsedGame, PgnError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(PgnError::EmptyInput);
    }

    if input.len() > limits.max_bytes {
        return Err(PgnError::PayloadTooLarge {
            max_bytes: limits.max_bytes,
            actual_bytes: input.len(),
        });
    }

    let mut reader = BufferedReader::new_cursor(trimmed.as_bytes());
    let mut visitor = GameVisitor::new(limits.max_plies);

    let result = reader
        .read_game(&mut visitor)
        .map_err(|err| PgnError::Malformed(err.to_string()))?;

    match result {
        Some(Ok(game)) => {
            if game.plies.is_empty() {
                return Err(PgnError::NoMoves);
            }
            Ok(game)
        }
        Some(Err(err)) => Err(err),
        None => Err(PgnError::EmptyInput),
    }
}

struct GameVisitor {
    max_plies: usize,
    headers: BTreeMap<String, String>,
    position: Option<Position>,
    initial_fen: Option<String>,
    plies: Vec<ParsedPly>,
    outcome: Option<GameResult>,
    error: Option<PgnError>,
}

impl GameVisitor {
    fn new(max_plies: usize) -> Self {
        Self {
            max_plies,
            headers: BTreeMap::new(),
            position: None,
            initial_fen: None,
            plies: Vec::new(),
            outcome: None,
            error: None,
        }
    }

    fn ensure_position(&mut self) -> Result<&mut Position, PgnError> {
        if let Some(ref mut pos) = self.position {
            return Ok(pos);
        }
        let pos = match self.headers.get("FEN") {
            Some(fen) => Position::from_fen(fen).map_err(PgnError::InvalidStartPosition)?,
            None => Position::starting(),
        };
        self.initial_fen = Some(pos.to_fen());
        Ok(self.position.insert(pos))
    }
}

impl Visitor for GameVisitor {
    type Result = Result<ParsedGame, PgnError>;

    fn begin_game(&mut self) {
        self.headers.clear();
        self.position = None;
        self.initial_fen = None;
        self.plies.clear();
        self.outcome = None;
        self.error = None;
    }

    fn header(&mut self, key: &[u8], value: RawHeader<'_>) {
        let key_str = String::from_utf8_lossy(key).into_owned();
        let val_str = String::from_utf8_lossy(value.as_bytes()).into_owned();
        self.headers.insert(key_str, val_str);
    }

    fn end_headers(&mut self) -> Skip {
        if let Err(err) = self.ensure_position() {
            self.error = Some(err);
            return Skip(true);
        }
        Skip(false)
    }

    fn begin_variation(&mut self) -> Skip {
        // Only mainline plies are extracted; sideline variations are skipped cleanly.
        Skip(true)
    }

    fn san(&mut self, san_plus: SanPlus) {
        if self.error.is_some() {
            return;
        }

        let next_ply = self.plies.len() + 1;
        if next_ply > self.max_plies {
            self.error = Some(PgnError::TooManyPlies {
                max_plies: self.max_plies,
                actual_plies: next_ply,
            });
            return;
        }

        let pos = match self.ensure_position() {
            Ok(pos) => pos,
            Err(err) => {
                self.error = Some(err);
                return;
            }
        };

        let san_text = san_plus.to_string();
        match pos.play_san(&san_text) {
            Ok(applied) => {
                self.plies.push(ParsedPly {
                    ply_index: next_ply,
                    move_number: applied.fullmove_number,
                    player_color: applied.player_color,
                    san: applied.san,
                    uci: applied.uci,
                    fen_before: applied.fen_before,
                    fen_after: applied.fen_after,
                });
            }
            Err(source) => {
                self.error = Some(PgnError::IllegalMove {
                    ply_index: next_ply,
                    source,
                });
            }
        }
    }

    fn outcome(&mut self, outcome: Option<Outcome>) {
        self.outcome = outcome.map(|o| match o {
            Outcome::Decisive {
                winner: pgn_reader::Color::White,
            } => GameResult::WhiteWin,
            Outcome::Decisive {
                winner: pgn_reader::Color::Black,
            } => GameResult::BlackWin,
            Outcome::Draw => GameResult::Draw,
        });
    }

    fn end_game(&mut self) -> Self::Result {
        if let Some(err) = self.error.take() {
            return Err(err);
        }

        let header_result = match self.headers.get("Result") {
            Some(raw) => Some(
                GameResult::from_pgn_str(raw)
                    .ok_or_else(|| PgnError::InvalidResult(raw.clone()))?,
            ),
            None => None,
        };

        let result = match (self.outcome.take(), header_result) {
            (Some(movetext_res), Some(hdr_res)) if movetext_res != hdr_res => {
                return Err(PgnError::InvalidResult(format!(
                    "header `{}` disagrees with movetext `{}`",
                    hdr_res.as_pgn_str(),
                    movetext_res.as_pgn_str()
                )));
            }
            (Some(movetext_res), _) => movetext_res,
            (None, Some(hdr_res)) => hdr_res,
            (None, None) => GameResult::Ongoing,
        };

        let mut extra = self.headers.clone();
        let white = extra
            .remove("White")
            .unwrap_or_else(|| "Unknown".to_string());
        let black = extra
            .remove("Black")
            .unwrap_or_else(|| "Unknown".to_string());
        let event = extra.remove("Event");
        let site = extra.remove("Site");
        let date = extra.remove("Date");
        let round = extra.remove("Round");

        let initial_fen = self
            .initial_fen
            .take()
            .unwrap_or_else(|| Position::starting().to_fen());

        Ok(ParsedGame {
            headers: GameHeaders {
                white,
                black,
                event,
                site,
                date,
                round,
                extra,
            },
            initial_fen,
            plies: std::mem::take(&mut self.plies),
            result,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_PGN: &str = r#"
[Event "Casual Game"]
[Site "Tehran"]
[Date "2026.12.04"]
[Round "1"]
[White "PiranWhite"]
[Black "PiranBlack"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 {Morphy Defense} (3... Nf6 4. O-O) 4. Ba4 Nf6 1-0
"#;

    #[test]
    fn parses_valid_pgn_and_skips_variations() {
        let parsed = parse_pgn(SAMPLE_PGN, PgnLimits::default()).expect("valid PGN should parse");
        assert_eq!(parsed.headers.white, "PiranWhite");
        assert_eq!(parsed.headers.black, "PiranBlack");
        assert_eq!(parsed.result, GameResult::WhiteWin);
        assert_eq!(parsed.plies.len(), 8);
        assert_eq!(parsed.plies[0].san, "e4");
        assert_eq!(parsed.plies[0].uci, "e2e4");
        assert_eq!(parsed.plies[0].player_color, PlayerColor::White);
        assert_eq!(parsed.plies[6].san, "Ba4");
        assert_eq!(parsed.plies[7].san, "Nf6");
    }

    #[test]
    fn supports_custom_fen_starting_position() {
        let pgn = r#"
[SetUp "1"]
[FEN "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"]
[White "A"]
[Black "B"]
[Result "*"]

3. Bb5 a6 *
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).expect("custom FEN PGN should parse");
        assert!(parsed.initial_fen.starts_with("r1bqkbnr/pppp1ppp/2n5"));
        assert_eq!(parsed.plies.len(), 2);
        assert_eq!(parsed.plies[0].move_number, 3);
        assert_eq!(parsed.plies[0].san, "Bb5");
        assert_eq!(parsed.result, GameResult::Ongoing);
    }

    #[test]
    fn rejects_illegal_moves() {
        let pgn = r#"
[White "A"]
[Black "B"]
[Result "*"]

1. e4 e5 2. Qh5 Nc6 3. Qxf7#
"#;
        // 3. Qxf7# is actually legal (Scholar's Mate) — let's test a genuinely illegal move: 2. Ke2 on move 1 or 2. Nxe5 when knight isn't on f3
        let illegal_pgn = r#"
[White "A"]
[Black "B"]
[Result "*"]

1. e4 e5 2. Nxe5 *
"#;
        assert!(parse_pgn(pgn, PgnLimits::default()).is_ok());
        let err = parse_pgn(illegal_pgn, PgnLimits::default()).unwrap_err();
        assert!(matches!(err, PgnError::IllegalMove { ply_index: 3, .. }));
    }

    #[test]
    fn rejects_oversized_payload_and_too_many_plies() {
        let oversized = PgnLimits {
            max_bytes: 32,
            max_plies: 500,
        };
        let err = parse_pgn(SAMPLE_PGN, oversized).unwrap_err();
        assert!(matches!(err, PgnError::PayloadTooLarge { .. }));

        let tight_plies = PgnLimits {
            max_bytes: 262_144,
            max_plies: 4,
        };
        let err = parse_pgn(SAMPLE_PGN, tight_plies).unwrap_err();
        assert!(matches!(err, PgnError::TooManyPlies { max_plies: 4, .. }));
    }

    #[test]
    fn rejects_empty_and_invalid_fen() {
        assert!(matches!(
            parse_pgn("   ", PgnLimits::default()),
            Err(PgnError::EmptyInput)
        ));

        let bad_fen = r#"
[SetUp "1"]
[FEN "not-a-valid-fen"]
[Result "*"]

1. e4 *
"#;
        assert!(matches!(
            parse_pgn(bad_fen, PgnLimits::default()),
            Err(PgnError::InvalidStartPosition(_))
        ));
    }

    #[test]
    fn rejects_no_moves_and_invalid_or_mismatched_result() {
        let no_moves = r#"
[White "A"]
[Black "B"]
[Result "*"]

*
"#;
        assert!(matches!(
            parse_pgn(no_moves, PgnLimits::default()),
            Err(PgnError::NoMoves)
        ));

        let bad_result = r#"
[White "A"]
[Black "B"]
[Result "2-0"]

1. e4 e5 1-0
"#;
        assert!(matches!(
            parse_pgn(bad_result, PgnLimits::default()),
            Err(PgnError::InvalidResult(_))
        ));

        let mismatched = r#"
[White "A"]
[Black "B"]
[Result "0-1"]

1. e4 e5 1-0
"#;
        assert!(matches!(
            parse_pgn(mismatched, PgnLimits::default()),
            Err(PgnError::InvalidResult(_))
        ));
    }
}
