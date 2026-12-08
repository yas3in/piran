use serde::{Deserialize, Serialize};
use shakmaty::{Chess, Position as ShakmatyPosition};
use thiserror::Error;
use tokio::sync::watch;

use crate::domain::{AnalysisLevel, ExpectedPoints, PlayerColor, WhiteCentipawns};
use crate::engine::{
    CandidateLine, EngineAnalyzer, EngineError, EngineSearchRequest, WhiteEvaluation,
};
use crate::pgn::ParsedGame;

#[derive(Debug, Error)]
pub enum AnalysisError {
    #[error("engine analysis failed: {0}")]
    Engine(#[from] EngineError),

    #[error("analysis job was cancelled")]
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyzedPly {
    pub ply_index: usize,
    pub move_number: u32,
    pub player_color: PlayerColor,
    pub fen_before: String,
    pub fen_after: String,
    pub actual_move_san: String,
    pub actual_move_uci: String,
    pub best_move_uci: String,
    pub evaluation_before: WhiteEvaluation,
    pub evaluation_after: WhiteEvaluation,
    pub centipawn_loss: u32,
    pub expected_points_loss: f64,
    pub search_depth: u32,
    pub nodes: u64,
    pub principal_variation: Vec<String>,
    pub candidate_lines: Vec<CandidateLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalGraphPoint {
    pub ply_index: usize,
    pub white_cp: WhiteCentipawns,
    pub expected_points_white: ExpectedPoints,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawGameAnalysis {
    pub engine_version: String,
    pub plies: Vec<AnalyzedPly>,
    pub white_accuracy: f64,
    pub black_accuracy: f64,
    pub evaluation_graph: Vec<EvalGraphPoint>,
}

/// Converts a White-perspective `WhiteEvaluation` into `ExpectedPoints` for White in `[0.0, 1.0]`.
pub fn expected_points_from_white_eval(eval: WhiteEvaluation) -> ExpectedPoints {
    let ep = match eval {
        WhiteEvaluation::Mate(n) if n > 0 => 1.0,
        WhiteEvaluation::Mate(n) if n < 0 => 0.0,
        WhiteEvaluation::Mate(_) => 0.5,
        WhiteEvaluation::Centipawns(cp) => {
            let exponent = -(cp.0 as f64) * 0.00368208;
            1.0 / (1.0 + exponent.exp())
        }
    };
    ExpectedPoints::new(ep).unwrap_or(ExpectedPoints::EVEN)
}

fn per_move_accuracy(ep_loss: f64) -> f64 {
    let raw = 103.1668 * (-7.5 * ep_loss.max(0.0)).exp() - 3.1669;
    raw.clamp(0.0, 100.0)
}

/// Computes player Accuracy in `[0.0, 100.0]` from per-ply Expected Points Losses.
pub fn accuracy_from_ep_losses(losses: &[f64]) -> f64 {
    if losses.is_empty() {
        return 100.0;
    }
    let total: f64 = losses.iter().copied().map(per_move_accuracy).sum();
    (total / (losses.len() as f64)).clamp(0.0, 100.0)
}

/// Computes volatility-weighted CAPS2-calibrated Accuracy in `[0.0, 100.0]`
/// from `(ep_before_for_player, ep_loss)` tuples, trimming initial opening book plies.
pub fn accuracy_from_player_plies(entries: &[(f64, f64)]) -> f64 {
    if entries.is_empty() {
        return 100.0;
    }

    let mut trimmed = Vec::with_capacity(entries.len());
    let mut in_book = true;
    for (idx, &(ep_before, ep_loss)) in entries.iter().enumerate() {
        if in_book && idx < 3 && ep_loss < 0.045 {
            continue;
        }
        in_book = false;
        trimmed.push((ep_before, ep_loss));
    }
    let active = if trimmed.is_empty() {
        entries
    } else {
        trimmed.as_slice()
    };

    let mut weighted_sum = 0.0;
    let mut weight_total = 0.0;
    for (i, &(_, ep_loss)) in active.iter().enumerate() {
        let lo = i.saturating_sub(2);
        let hi = (i + 3).min(active.len());
        let win_len = (hi - lo) as f64;
        let weight = if hi - lo > 1 {
            let mean = active[lo..hi].iter().map(|&(ep, _)| ep).sum::<f64>() / win_len;
            let var = active[lo..hi]
                .iter()
                .map(|&(ep, _)| (ep - mean).powi(2))
                .sum::<f64>()
                / win_len;
            var.sqrt().clamp(0.03, 0.25)
        } else {
            0.05
        };
        weighted_sum += per_move_accuracy(ep_loss) * weight;
        weight_total += weight;
    }

    if weight_total <= 0.0 {
        100.0
    } else {
        (weighted_sum / weight_total).clamp(0.0, 100.0)
    }
}

fn terminal_evaluation(fen: &str) -> Option<WhiteEvaluation> {
    let parsed: shakmaty::fen::Fen = fen.parse().ok()?;
    let pos: Chess = parsed
        .into_position(shakmaty::CastlingMode::Standard)
        .ok()?;
    if pos.is_checkmate() {
        // Side to move is checkmated; the opponent delivered mate.
        let winner_mate = match pos.turn() {
            shakmaty::Color::White => -1,
            shakmaty::Color::Black => 1,
        };
        return Some(WhiteEvaluation::Mate(winner_mate));
    }
    if pos.is_game_over() {
        return Some(WhiteEvaluation::Centipawns(WhiteCentipawns(0)));
    }
    None
}

fn top_evaluation(lines: &[CandidateLine]) -> WhiteEvaluation {
    lines
        .first()
        .map(|l| l.white_evaluation)
        .unwrap_or(WhiteEvaluation::Centipawns(WhiteCentipawns(0)))
}

/// Evaluates every position in `game` using `engine` without performing move classification.
pub async fn analyze_game<F>(
    game: &ParsedGame,
    engine: &dyn EngineAnalyzer,
    level: AnalysisLevel,
    cancel_rx: &watch::Receiver<bool>,
    mut on_progress: F,
) -> Result<RawGameAnalysis, AnalysisError>
where
    F: FnMut(u8),
{
    if *cancel_rx.borrow() {
        return Err(AnalysisError::Cancelled);
    }

    let initial_side = game
        .plies
        .first()
        .map(|p| p.player_color)
        .unwrap_or(PlayerColor::White);

    let initial_eval = engine
        .analyze_position(EngineSearchRequest {
            fen: game.initial_fen.clone(),
            side_to_move: initial_side,
            level,
            multi_pv: 3,
        })
        .await?;

    let engine_version = initial_eval.engine_version.clone();
    let mut prev_lines = initial_eval.lines;
    let mut prev_eval = top_evaluation(&prev_lines);

    let total_plies = game.plies.len();
    let mut analyzed_plies = Vec::with_capacity(total_plies);
    let mut white_ply_entries = Vec::new();
    let mut black_ply_entries = Vec::new();
    let mut eval_graph = Vec::with_capacity(total_plies);

    for (idx, ply) in game.plies.iter().enumerate() {
        if *cancel_rx.borrow() {
            return Err(AnalysisError::Cancelled);
        }

        let next_side = match ply.player_color {
            PlayerColor::White => PlayerColor::Black,
            PlayerColor::Black => PlayerColor::White,
        };

        let (after_lines, after_eval) = if let Some(term) = terminal_evaluation(&ply.fen_after) {
            (Vec::new(), term)
        } else {
            let res = engine
                .analyze_position(EngineSearchRequest {
                    fen: ply.fen_after.clone(),
                    side_to_move: next_side,
                    level,
                    multi_pv: 3,
                })
                .await?;
            let eval = top_evaluation(&res.lines);
            (res.lines, eval)
        };

        let best_line = prev_lines.first();
        let best_move_uci = best_line
            .map(|l| l.best_move_uci.clone())
            .unwrap_or_else(|| ply.uci.clone());
        let played_best_move = ply.uci == best_move_uci;

        let cpl = if played_best_move {
            0
        } else {
            WhiteCentipawns::centipawn_loss(
                prev_eval.to_clamped_white_cp(),
                after_eval.to_clamped_white_cp(),
                ply.player_color,
            )
        };

        let ep_before = expected_points_from_white_eval(prev_eval);
        let ep_after = expected_points_from_white_eval(after_eval);
        let ep_loss = if played_best_move {
            0.0
        } else {
            ExpectedPoints::loss(ep_before, ep_after, ply.player_color)
        };

        let ep_before_for_player = match ply.player_color {
            PlayerColor::White => ep_before.value(),
            PlayerColor::Black => 1.0 - ep_before.value(),
        };
        match ply.player_color {
            PlayerColor::White => white_ply_entries.push((ep_before_for_player, ep_loss)),
            PlayerColor::Black => black_ply_entries.push((ep_before_for_player, ep_loss)),
        }
        let search_depth = best_line.map(|l| l.depth).unwrap_or(0);
        let nodes = best_line.map(|l| l.nodes).unwrap_or(0);
        let principal_variation = best_line
            .map(|l| l.principal_variation.clone())
            .unwrap_or_default();

        analyzed_plies.push(AnalyzedPly {
            ply_index: ply.ply_index,
            move_number: ply.move_number,
            player_color: ply.player_color,
            fen_before: ply.fen_before.clone(),
            fen_after: ply.fen_after.clone(),
            actual_move_san: ply.san.clone(),
            actual_move_uci: ply.uci.clone(),
            best_move_uci,
            evaluation_before: prev_eval,
            evaluation_after: after_eval,
            centipawn_loss: cpl,
            expected_points_loss: ep_loss,
            search_depth,
            nodes,
            principal_variation,
            candidate_lines: prev_lines,
        });

        eval_graph.push(EvalGraphPoint {
            ply_index: ply.ply_index,
            white_cp: after_eval.to_clamped_white_cp(),
            expected_points_white: ep_after,
        });

        prev_eval = after_eval;
        prev_lines = after_lines;

        let pct = (((idx + 1) * 100) / total_plies.max(1)) as u8;
        on_progress(pct);
    }

    Ok(RawGameAnalysis {
        engine_version,
        plies: analyzed_plies,
        white_accuracy: accuracy_from_player_plies(&white_ply_entries),
        black_accuracy: accuracy_from_player_plies(&black_ply_entries),
        evaluation_graph: eval_graph,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::FakeEngineAdapter;
    use crate::pgn::{parse_pgn, PgnLimits};

    #[tokio::test]
    async fn computes_cpl_and_ep_loss_from_moving_player_perspective() {
        let pgn = r#"
[White "W"]
[Black "B"]
[Result "*"]

1. d4 e5 *
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).unwrap();
        let fake = FakeEngineAdapter::new(WhiteEvaluation::Centipawns(WhiteCentipawns(20)));

        fake.set_evaluation(
            parsed.plies[0].fen_after.clone(),
            WhiteEvaluation::Centipawns(WhiteCentipawns(10)),
        )
        .await;
        fake.set_evaluation(
            parsed.plies[1].fen_after.clone(),
            WhiteEvaluation::Centipawns(WhiteCentipawns(210)),
        )
        .await;

        let (_tx, rx) = watch::channel(false);
        let mut progress_updates = Vec::new();
        let out = analyze_game(&parsed, &fake, AnalysisLevel::Quick, &rx, |p| {
            progress_updates.push(p)
        })
        .await
        .unwrap();

        assert_eq!(out.plies.len(), 2);
        assert_eq!(out.plies[0].centipawn_loss, 10);
        assert_eq!(out.plies[1].centipawn_loss, 200);
        assert!(out.white_accuracy > out.black_accuracy);
        assert_eq!(progress_updates.last().copied(), Some(100));
    }

    #[tokio::test]
    async fn handles_checkmate_terminal_position_without_engine_error() {
        let pgn = r#"
[White "W"]
[Black "B"]
[Result "1-0"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).unwrap();
        let fake = FakeEngineAdapter::new(WhiteEvaluation::Centipawns(WhiteCentipawns(50)));
        let (_tx, rx) = watch::channel(false);
        let out = analyze_game(&parsed, &fake, AnalysisLevel::Quick, &rx, |_| {})
            .await
            .unwrap();

        let last = out.plies.last().unwrap();
        assert_eq!(last.evaluation_after, WhiteEvaluation::Mate(1));
    }

    #[tokio::test]
    async fn cancels_cleanly_when_signalled() {
        let pgn = r#"
[White "W"]
[Black "B"]
[Result "*"]

1. d4 e5 *
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).unwrap();
        let fake = FakeEngineAdapter::new(WhiteEvaluation::Centipawns(WhiteCentipawns(0)));

        let (_tx, rx) = watch::channel(true);
        let err = analyze_game(&parsed, &fake, AnalysisLevel::Quick, &rx, |_| {})
            .await
            .unwrap_err();

        assert!(matches!(err, AnalysisError::Cancelled));
    }
}
