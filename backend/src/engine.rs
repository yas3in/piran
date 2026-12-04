use std::collections::BTreeMap;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::domain::{AnalysisLevel, PlayerColor, WhiteCentipawns};

/// Engine evaluation normalized to **White's perspective**.
///
/// - `Centipawns(cp)`: positive favors White, negative favors Black.
/// - `Mate(n)`: positive `n` means White forces mate in `n` moves; negative `-n` means Black forces mate in `n` moves.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "snake_case")]
pub enum WhiteScore {
    Centipawns(WhiteCentipawns),
    Mate(i32),
}

impl WhiteScore {
    /// Converts a raw UCI score (which is always from `side_to_move`'s perspective)
    /// into `WhiteScore`.
    pub fn from_uci_cp(cp: i32, side_to_move: PlayerColor) -> Self {
        Self::Centipawns(WhiteCentipawns::from_side_to_move(cp, side_to_move))
    }

    /// Converts a raw UCI mate score (from `side_to_move`'s perspective) into `WhiteScore`.
    pub fn from_uci_mate(mate: i32, side_to_move: PlayerColor) -> Self {
        let white_mate = match side_to_move {
            PlayerColor::White => mate,
            PlayerColor::Black => -mate,
        };
        Self::Mate(white_mate)
    }

    /// Converts the score to a clamped centipawn value from White's perspective
    /// for numeric CPL / Expected Points calculations.
    pub fn to_clamped_white_cp(self) -> WhiteCentipawns {
        match self {
            Self::Centipawns(cp) => WhiteCentipawns(cp.0.clamp(-10_000, 10_000)),
            Self::Mate(n) if n > 0 => WhiteCentipawns(10_000 - (n.min(100) * 10)),
            Self::Mate(n) if n < 0 => WhiteCentipawns(-10_000 + ((-n).min(100) * 10)),
            Self::Mate(_) => WhiteCentipawns(0),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CandidateLine {
    pub multipv_rank: u8,
    pub best_move_uci: String,
    pub white_score: WhiteScore,
    pub depth: u32,
    pub nodes: u64,
    pub principal_variation: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct EngineSearchRequest {
    pub fen: String,
    pub side_to_move: PlayerColor,
    pub level: AnalysisLevel,
    pub multi_pv: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineSearchResult {
    pub engine_version: String,
    pub lines: Vec<CandidateLine>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("failed to spawn engine binary `{binary}`: {reason}")]
    SpawnFailed { binary: String, reason: String },

    #[error("engine I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("engine timed out after {timeout_ms}ms")]
    Timeout { timeout_ms: u64 },

    #[error("engine protocol error: {0}")]
    Protocol(String),

    #[error("engine returned no bestmove for position")]
    NoBestMove,
}

/// Seam between Piran's analysis pipeline and any UCI/fake chess engine.
/// Implementations must contain zero move-classification logic.
#[async_trait]
pub trait EngineAnalyzer: Send + Sync {
    async fn analyze_position(
        &self,
        request: EngineSearchRequest,
    ) -> Result<EngineSearchResult, EngineError>;
}

#[derive(Debug, Clone)]
pub struct SearchBudget {
    pub depth: u32,
    pub movetime_ms: u64,
    pub timeout_ms: u64,
}

impl SearchBudget {
    pub fn for_level(level: AnalysisLevel) -> Self {
        match level {
            AnalysisLevel::Quick => Self {
                depth: 12,
                movetime_ms: 150,
                timeout_ms: 5_000,
            },
            AnalysisLevel::Normal => Self {
                depth: 18,
                movetime_ms: 500,
                timeout_ms: 10_000,
            },
            AnalysisLevel::Deep => Self {
                depth: 22,
                movetime_ms: 1_500,
                timeout_ms: 20_000,
            },
        }
    }
}

/// Production UCI adapter for Stockfish running as an isolated child process.
pub struct StockfishUciAdapter {
    binary_path: String,
    threads: u8,
    hash_mb: u32,
}

impl StockfishUciAdapter {
    pub fn new(binary_path: impl Into<String>, threads: u8, hash_mb: u32) -> Self {
        Self {
            binary_path: binary_path.into(),
            threads: threads.max(1),
            hash_mb: hash_mb.max(16),
        }
    }

    async fn run_uci_search(
        &self,
        request: EngineSearchRequest,
        budget: SearchBudget,
    ) -> Result<EngineSearchResult, EngineError> {
        let start = Instant::now();
        let mut child: Child = Command::new(&self.binary_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|err| EngineError::SpawnFailed {
                binary: self.binary_path.clone(),
                reason: err.to_string(),
            })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| EngineError::Protocol("missing child stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| EngineError::Protocol("missing child stdout".to_string()))?;

        let mut writer = stdin;
        let mut reader = BufReader::new(stdout).lines();

        let timeout_dur = Duration::from_millis(budget.timeout_ms);
        let search_fut = async {
            writer.write_all(b"uci\n").await?;
            writer.flush().await?;

            let mut engine_version = String::from("stockfish");
            while let Some(line) = reader.next_line().await? {
                if let Some(name) = line.strip_prefix("id name ") {
                    engine_version = name.trim().to_string();
                } else if line.trim() == "uciok" {
                    break;
                }
            }

            let multi_pv = request.multi_pv.max(1);
            let setup_cmds = format!(
                "setoption name Threads value {}\nsetoption name Hash value {}\nsetoption name MultiPV value {}\nisready\n",
                self.threads, self.hash_mb, multi_pv
            );
            writer.write_all(setup_cmds.as_bytes()).await?;
            writer.flush().await?;

            while let Some(line) = reader.next_line().await? {
                if line.trim() == "readyok" {
                    break;
                }
            }

            let go_cmd = format!(
                "position fen {}\ngo depth {} movetime {}\n",
                request.fen, budget.depth, budget.movetime_ms
            );
            writer.write_all(go_cmd.as_bytes()).await?;
            writer.flush().await?;

            let mut pv_map: BTreeMap<u8, CandidateLine> = BTreeMap::new();
            let mut best_move: Option<String> = None;

            while let Some(line) = reader.next_line().await? {
                if let Some(parsed) = parse_uci_info_line(&line, request.side_to_move) {
                    pv_map.insert(parsed.multipv_rank, parsed);
                } else if let Some(bm) = parse_uci_bestmove(&line) {
                    best_move = Some(bm);
                    break;
                }
            }

            let _ = writer.write_all(b"quit\n").await;
            let _ = writer.flush().await;

            let best_move_uci = best_move.ok_or(EngineError::NoBestMove)?;
            let mut lines: Vec<CandidateLine> = pv_map.into_values().collect();
            if lines.is_empty() {
                lines.push(CandidateLine {
                    multipv_rank: 1,
                    best_move_uci,
                    white_score: WhiteScore::Centipawns(WhiteCentipawns(0)),
                    depth: 0,
                    nodes: 0,
                    principal_variation: Vec::new(),
                });
            }

            Ok::<EngineSearchResult, EngineError>(EngineSearchResult {
                engine_version,
                lines,
                elapsed_ms: start.elapsed().as_millis() as u64,
            })
        };

        let result = tokio::time::timeout(timeout_dur, search_fut)
            .await
            .map_err(|_| EngineError::Timeout {
                timeout_ms: budget.timeout_ms,
            })?;

        let _ = child.kill().await;
        let _ = child.wait().await;
        result
    }
}

#[async_trait]
impl EngineAnalyzer for StockfishUciAdapter {
    async fn analyze_position(
        &self,
        request: EngineSearchRequest,
    ) -> Result<EngineSearchResult, EngineError> {
        let budget = SearchBudget::for_level(request.level);
        self.run_uci_search(request, budget).await
    }
}

/// Parses a single UCI `info ...` line containing `score` and `pv`.
/// Returns `None` for non-scoring info lines (e.g. `currmove`).
pub fn parse_uci_info_line(line: &str, side_to_move: PlayerColor) -> Option<CandidateLine> {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    if tokens.first().copied() != Some("info") {
        return None;
    }

    let mut depth: Option<u32> = None;
    let mut multipv: u8 = 1;
    let mut nodes: u64 = 0;
    let mut score: Option<WhiteScore> = None;
    let mut pv: Vec<String> = Vec::new();

    let mut idx = 1;
    while idx < tokens.len() {
        match tokens[idx] {
            "depth" => {
                depth = tokens.get(idx + 1).and_then(|v| v.parse().ok());
                idx += 2;
            }
            "multipv" => {
                multipv = tokens
                    .get(idx + 1)
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(1);
                idx += 2;
            }
            "nodes" => {
                nodes = tokens
                    .get(idx + 1)
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0);
                idx += 2;
            }
            "score" => {
                let kind = tokens.get(idx + 1).copied();
                let val = tokens.get(idx + 2).and_then(|v| v.parse::<i32>().ok());
                match (kind, val) {
                    (Some("cp"), Some(cp)) => {
                        score = Some(WhiteScore::from_uci_cp(cp, side_to_move));
                    }
                    (Some("mate"), Some(m)) => {
                        score = Some(WhiteScore::from_uci_mate(m, side_to_move));
                    }
                    _ => {}
                }
                idx += 3;
            }
            "pv" => {
                pv = tokens[idx + 1..].iter().map(|s| (*s).to_string()).collect();
                break;
            }
            _ => {
                idx += 1;
            }
        }
    }

    let white_score = score?;
    let best_move_uci = pv.first()?.clone();

    Some(CandidateLine {
        multipv_rank: multipv,
        best_move_uci,
        white_score,
        depth: depth.unwrap_or(0),
        nodes,
        principal_variation: pv,
    })
}

pub fn parse_uci_bestmove(line: &str) -> Option<String> {
    let mut parts = line.split_whitespace();
    if parts.next()? != "bestmove" {
        return None;
    }
    let mv = parts.next()?;
    if mv == "(none)" {
        return None;
    }
    Some(mv.to_string())
}

/// Deterministic in-memory engine adapter for unit and integration tests.
#[derive(Clone)]
pub struct FakeEngineAdapter {
    responses: Arc<Mutex<BTreeMap<String, WhiteScore>>>,
    fallback_score: WhiteScore,
    engine_version: String,
}

impl FakeEngineAdapter {
    pub fn new(fallback_score: WhiteScore) -> Self {
        Self {
            responses: Arc::new(Mutex::new(BTreeMap::new())),
            fallback_score,
            engine_version: "fake-stockfish-1.0".to_string(),
        }
    }

    pub async fn set_score(&self, fen: impl Into<String>, score: WhiteScore) {
        self.responses.lock().await.insert(fen.into(), score);
    }
}

#[async_trait]
impl EngineAnalyzer for FakeEngineAdapter {
    async fn analyze_position(
        &self,
        request: EngineSearchRequest,
    ) -> Result<EngineSearchResult, EngineError> {
        let score = self
            .responses
            .lock()
            .await
            .get(&request.fen)
            .copied()
            .unwrap_or(self.fallback_score);

        Ok(EngineSearchResult {
            engine_version: self.engine_version.clone(),
            lines: vec![CandidateLine {
                multipv_rank: 1,
                best_move_uci: "e2e4".to_string(),
                white_score: score,
                depth: SearchBudget::for_level(request.level).depth,
                nodes: 1_000,
                principal_variation: vec!["e2e4".to_string(), "e7e5".to_string()],
            }],
            elapsed_ms: 1,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_uci_cp_and_flips_black_perspective_to_white() {
        let line =
            "info depth 18 seldepth 24 multipv 1 score cp -125 nodes 42000 pv e7e5 g1f3 b8c6";
        let parsed = parse_uci_info_line(line, PlayerColor::Black).expect("should parse info line");
        assert_eq!(parsed.depth, 18);
        assert_eq!(parsed.multipv_rank, 1);
        assert_eq!(parsed.nodes, 42_000);
        assert_eq!(parsed.best_move_uci, "e7e5");
        // Black is -125 cp => White is +125 cp
        assert_eq!(
            parsed.white_score,
            WhiteScore::Centipawns(WhiteCentipawns(125))
        );
        assert_eq!(parsed.principal_variation, vec!["e7e5", "g1f3", "b8c6"]);
    }

    #[test]
    fn parses_uci_mate_and_bestmove() {
        let line = "info depth 20 multipv 2 score mate 3 nodes 10000 pv d8h4 g2g3 h4e4";
        let parsed = parse_uci_info_line(line, PlayerColor::Black).expect("should parse mate");
        assert_eq!(parsed.multipv_rank, 2);
        assert_eq!(parsed.white_score, WhiteScore::Mate(-3));

        assert_eq!(
            parse_uci_bestmove("bestmove e2e4 ponder e7e5"),
            Some("e2e4".to_string())
        );
        assert_eq!(parse_uci_bestmove("bestmove (none)"), None);
    }

    #[tokio::test]
    async fn fake_engine_returns_configured_score() {
        let fake = FakeEngineAdapter::new(WhiteScore::Centipawns(WhiteCentipawns(20)));
        fake.set_score("custom-fen", WhiteScore::Centipawns(WhiteCentipawns(-300)))
            .await;

        let res = fake
            .analyze_position(EngineSearchRequest {
                fen: "custom-fen".to_string(),
                side_to_move: PlayerColor::White,
                level: AnalysisLevel::Quick,
                multi_pv: 1,
            })
            .await
            .unwrap();

        assert_eq!(
            res.lines[0].white_score,
            WhiteScore::Centipawns(WhiteCentipawns(-300))
        );
    }
}
