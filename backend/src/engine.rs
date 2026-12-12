use std::collections::BTreeMap;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use shakmaty::{fen::Fen, uci::UciMove, CastlingMode, Chess, Position};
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
pub enum WhiteEvaluation {
    Centipawns(WhiteCentipawns),
    Mate(i32),
}

impl WhiteEvaluation {
    /// Converts a raw UCI centipawn evaluation (always from `side_to_move`'s perspective)
    /// into `WhiteEvaluation`.
    pub fn from_uci_cp(cp: i32, side_to_move: PlayerColor) -> Self {
        Self::Centipawns(WhiteCentipawns::from_side_to_move(cp, side_to_move))
    }

    /// Converts a raw UCI mate evaluation (from `side_to_move`'s perspective) into `WhiteEvaluation`.
    pub fn from_uci_mate(mate: i32, side_to_move: PlayerColor) -> Self {
        let white_mate = match side_to_move {
            PlayerColor::White => mate,
            PlayerColor::Black => -mate,
        };
        Self::Mate(white_mate)
    }

    /// Converts the evaluation to a clamped centipawn value from White's perspective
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
    pub white_evaluation: WhiteEvaluation,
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

#[derive(Debug, Clone)]
pub struct BotMoveRequest {
    pub fen: String,
    pub side_to_move: PlayerColor,
    pub target_elo: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BotMoveResult {
    pub move_uci: String,
    pub white_evaluation: WhiteEvaluation,
    pub depth: u32,
}

/// Seam between Piran's analysis pipeline and any UCI/fake chess engine.
/// Implementations must contain zero move-classification logic.
#[async_trait]
pub trait EngineAnalyzer: Send + Sync {
    async fn analyze_position(
        &self,
        request: EngineSearchRequest,
    ) -> Result<EngineSearchResult, EngineError>;

    async fn play_bot_move(&self, request: BotMoveRequest) -> Result<BotMoveResult, EngineError>;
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
                movetime_ms: 400,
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
            let mut got_uciok = false;
            while let Some(line) = reader.next_line().await? {
                if let Some(name) = line.strip_prefix("id name ") {
                    engine_version = name.trim().to_string();
                } else if line.trim() == "uciok" {
                    got_uciok = true;
                    break;
                }
            }
            if !got_uciok {
                return Err(EngineError::Protocol("EOF before uciok".to_string()));
            }

            let multi_pv = request.multi_pv.max(1);
            let setup_cmds = format!(
                "setoption name Threads value {}\nsetoption name Hash value {}\nsetoption name MultiPV value {}\nisready\n",
                self.threads, self.hash_mb, multi_pv
            );
            writer.write_all(setup_cmds.as_bytes()).await?;
            writer.flush().await?;

            let mut got_readyok = false;
            while let Some(line) = reader.next_line().await? {
                if line.trim() == "readyok" {
                    got_readyok = true;
                    break;
                }
            }
            if !got_readyok {
                return Err(EngineError::Protocol("EOF before readyok".to_string()));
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
                    white_evaluation: WhiteEvaluation::Centipawns(WhiteCentipawns(0)),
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

        let timed = tokio::time::timeout(timeout_dur, search_fut).await;
        let _ = child.kill().await;
        let _ = child.wait().await;

        match timed {
            Ok(res) => res,
            Err(_) => Err(EngineError::Timeout {
                timeout_ms: budget.timeout_ms,
            }),
        }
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

    async fn play_bot_move(&self, request: BotMoveRequest) -> Result<BotMoveResult, EngineError> {
        self.run_bot_search(request).await
    }
}

impl StockfishUciAdapter {
    async fn run_bot_search(&self, request: BotMoveRequest) -> Result<BotMoveResult, EngineError> {
        let elo = request.target_elo.clamp(100, 3200);
        let rng_seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| u64::from(d.subsec_nanos()) ^ d.as_secs())
            .unwrap_or(42);

        // True beginner Elo (100-400): Stockfish Skill Level 0 is still ~1100+ Elo,
        // so blend random legal moves with depth-1 Stockfish proportional to rating
        // without spawning Stockfish when a random move is chosen.
        if elo < 500 {
            let random_pct = u64::from(((550 - elo) * 100 / 500).clamp(20, 92));
            if (rng_seed % 100) < random_pct {
                if let Ok(parsed) = request.fen.parse::<Fen>() {
                    if let Ok(pos) = parsed.into_position::<Chess>(CastlingMode::Standard) {
                        let legal = pos.legal_moves();
                        if !legal.is_empty() {
                            let pick_idx = ((rng_seed >> 7) as usize) % legal.len();
                            let mv_uci = UciMove::from_standard(&legal[pick_idx]).to_string();
                            return Ok(BotMoveResult {
                                move_uci: mv_uci,
                                white_evaluation: WhiteEvaluation::Centipawns(WhiteCentipawns(0)),
                                depth: 1,
                            });
                        }
                    }
                }
            }
        }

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

        let mut writer = child
            .stdin
            .take()
            .ok_or_else(|| EngineError::Protocol("missing child stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| EngineError::Protocol("missing child stdout".to_string()))?;
        let mut reader = BufReader::new(stdout).lines();

        let use_multipv_weak = (500..1320).contains(&elo);
        let setup_options = if elo >= 3000 {
            "setoption name Threads value 2\nsetoption name UCI_LimitStrength value false\nisready\n"
                .to_string()
        } else if elo < 500 {
            "setoption name Threads value 1\nsetoption name Skill Level value 0\nisready\n"
                .to_string()
        } else if use_multipv_weak {
            let skill = ((elo - 500) / 100).min(8);
            format!(
                "setoption name Threads value 1\nsetoption name Skill Level value {skill}\nsetoption name MultiPV value 5\nisready\n"
            )
        } else {
            format!(
                "setoption name Threads value 1\nsetoption name UCI_LimitStrength value true\nsetoption name UCI_Elo value {elo}\nisready\n"
            )
        };
        let go_cmd = if elo < 500 {
            format!("position fen {}\ngo depth 1\n", request.fen)
        } else if use_multipv_weak {
            let depth = 2 + (elo - 500) / 250;
            format!("position fen {}\ngo depth {depth}\n", request.fen)
        } else if elo >= 3000 {
            format!("position fen {}\ngo movetime 350\n", request.fen)
        } else {
            format!("position fen {}\ngo movetime 220\n", request.fen)
        };

        let search_fut = async {
            writer.write_all(b"uci\n").await?;
            writer.flush().await?;
            while let Some(line) = reader.next_line().await? {
                if line.trim() == "uciok" {
                    break;
                }
            }

            writer.write_all(setup_options.as_bytes()).await?;
            writer.flush().await?;
            while let Some(line) = reader.next_line().await? {
                if line.trim() == "readyok" {
                    break;
                }
            }

            writer.write_all(go_cmd.as_bytes()).await?;
            writer.flush().await?;

            let mut latest_line: Option<CandidateLine> = None;
            let mut by_rank: BTreeMap<u8, CandidateLine> = BTreeMap::new();
            let mut best_move: Option<String> = None;
            while let Some(line) = reader.next_line().await? {
                if let Some(parsed) = parse_uci_info_line(&line, request.side_to_move) {
                    if use_multipv_weak {
                        by_rank.insert(parsed.multipv_rank, parsed.clone());
                    }
                    latest_line = Some(parsed);
                } else if let Some(bm) = parse_uci_bestmove(&line) {
                    best_move = Some(bm);
                    break;
                }
            }

            let _ = writer.write_all(b"quit\n").await;
            let _ = writer.flush().await;

            let mut move_uci = best_move.ok_or(EngineError::NoBestMove)?;
            if use_multipv_weak && !by_rank.is_empty() {
                latest_line = by_rank.get(&1).cloned().or(latest_line);
                if by_rank.len() > 1 {
                    let top1_pct = u64::from(28 + ((elo - 500) * 52 / 820));
                    if (rng_seed % 100) >= top1_pct {
                        let alts: Vec<&CandidateLine> =
                            by_rank.values().filter(|c| c.multipv_rank > 1).collect();
                        if !alts.is_empty() {
                            let pick = ((rng_seed >> 7) as usize) % alts.len();
                            move_uci = alts[pick].best_move_uci.clone();
                            latest_line = Some(alts[pick].clone());
                        }
                    }
                }
            }
            Ok::<BotMoveResult, EngineError>(BotMoveResult {
                move_uci,
                white_evaluation: latest_line
                    .as_ref()
                    .map(|l| l.white_evaluation)
                    .unwrap_or(WhiteEvaluation::Centipawns(WhiteCentipawns(0))),
                depth: latest_line.map(|l| l.depth).unwrap_or(1),
            })
        };

        let timed = tokio::time::timeout(Duration::from_millis(5_000), search_fut).await;
        let _ = child.kill().await;
        let _ = child.wait().await;

        match timed {
            Ok(res) => res,
            Err(_) => Err(EngineError::Timeout { timeout_ms: 5_000 }),
        }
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
    let mut evaluation: Option<WhiteEvaluation> = None;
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
                        evaluation = Some(WhiteEvaluation::from_uci_cp(cp, side_to_move));
                    }
                    (Some("mate"), Some(m)) => {
                        evaluation = Some(WhiteEvaluation::from_uci_mate(m, side_to_move));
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

    let white_evaluation = evaluation?;
    let best_move_uci = pv.first()?.clone();

    Some(CandidateLine {
        multipv_rank: multipv,
        best_move_uci,
        white_evaluation,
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
    responses: Arc<Mutex<BTreeMap<String, WhiteEvaluation>>>,
    fallback_evaluation: WhiteEvaluation,
    engine_version: String,
}

impl FakeEngineAdapter {
    pub fn new(fallback_evaluation: WhiteEvaluation) -> Self {
        Self {
            responses: Arc::new(Mutex::new(BTreeMap::new())),
            fallback_evaluation,
            engine_version: "fake-stockfish-1.0".to_string(),
        }
    }

    pub async fn set_evaluation(&self, fen: impl Into<String>, evaluation: WhiteEvaluation) {
        self.responses.lock().await.insert(fen.into(), evaluation);
    }
}

#[async_trait]
impl EngineAnalyzer for FakeEngineAdapter {
    async fn analyze_position(
        &self,
        request: EngineSearchRequest,
    ) -> Result<EngineSearchResult, EngineError> {
        let eval = self
            .responses
            .lock()
            .await
            .get(&request.fen)
            .copied()
            .unwrap_or(self.fallback_evaluation);

        let lines = (1..=request.multi_pv.max(1))
            .map(|rank| CandidateLine {
                multipv_rank: rank,
                best_move_uci: "e2e4".to_string(),
                white_evaluation: eval,
                depth: SearchBudget::for_level(request.level).depth,
                nodes: 1_000,
                principal_variation: vec!["e2e4".to_string(), "e7e5".to_string()],
            })
            .collect();

        Ok(EngineSearchResult {
            engine_version: self.engine_version.clone(),
            lines,
            elapsed_ms: 1,
        })
    }

    async fn play_bot_move(&self, request: BotMoveRequest) -> Result<BotMoveResult, EngineError> {
        let default_move = match request.side_to_move {
            PlayerColor::White => "e2e4",
            PlayerColor::Black => "e7e5",
        };
        Ok(BotMoveResult {
            move_uci: default_move.to_string(),
            white_evaluation: self.fallback_evaluation,
            depth: 6,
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
        assert_eq!(
            parsed.white_evaluation,
            WhiteEvaluation::Centipawns(WhiteCentipawns(125))
        );
        assert_eq!(parsed.principal_variation, vec!["e7e5", "g1f3", "b8c6"]);
    }

    #[test]
    fn parses_uci_mate_and_bestmove() {
        let line = "info depth 20 multipv 2 score mate 3 nodes 10000 pv d8h4 g2g3 h4e4";
        let parsed = parse_uci_info_line(line, PlayerColor::Black).expect("should parse mate");
        assert_eq!(parsed.multipv_rank, 2);
        assert_eq!(parsed.white_evaluation, WhiteEvaluation::Mate(-3));

        assert_eq!(
            parse_uci_bestmove("bestmove e2e4 ponder e7e5"),
            Some("e2e4".to_string())
        );
        assert_eq!(parse_uci_bestmove("bestmove (none)"), None);
    }

    #[tokio::test]
    async fn fake_engine_returns_configured_evaluation_and_multipv() {
        let fake = FakeEngineAdapter::new(WhiteEvaluation::Centipawns(WhiteCentipawns(20)));
        fake.set_evaluation(
            "custom-fen",
            WhiteEvaluation::Centipawns(WhiteCentipawns(-300)),
        )
        .await;

        let res = fake
            .analyze_position(EngineSearchRequest {
                fen: "custom-fen".to_string(),
                side_to_move: PlayerColor::White,
                level: AnalysisLevel::Quick,
                multi_pv: 3,
            })
            .await
            .unwrap();

        assert_eq!(res.lines.len(), 3);
        assert_eq!(
            res.lines[0].white_evaluation,
            WhiteEvaluation::Centipawns(WhiteCentipawns(-300))
        );
    }
}
