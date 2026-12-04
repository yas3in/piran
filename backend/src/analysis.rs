use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::watch;

use crate::domain::{AnalysisLevel, ExpectedPoints, PlayerColor, WhiteCentipawns};
use crate::engine::{CandidateLine, EngineAnalyzer, EngineError, EngineSearchRequest, WhiteScore};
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
    pub evaluation_before: WhiteScore,
    pub evaluation_after: WhiteScore,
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
    pub white_cp: i32,
    pub expected_points_white: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameAnalysisOutput {
    pub engine_version: String,
    pub plies: Vec<AnalyzedPly>,
    pub white_accuracy: f64,
    pub black_accuracy: f64,
    pub evaluation_graph: Vec<EvalGraphPoint>,
}

/// Converts a White-perspective `WhiteScore` into `ExpectedPoints` for White in `[0.0, 1.0]`.
pub fn expected_points_from_white_score(score: WhiteScore) -> ExpectedPoints {
    let ep = match score {
        WhiteScore::Mate(n) if n > 0 => 1.0,
        WhiteScore::Mate(n) if n < 0 => 0.0,
        WhiteScore::Mate(_) => 0.5,
        WhiteScore::Centipawns(cp) => {
            // Standard logistic win-expectancy curve calibrated around ~400cp = ~90% expected score.
            let exponent = -(cp.0 as f64) * 0.00368208;
            1.0 / (1.0 + exponent.exp())
        }
    };
    ExpectedPoints::new(ep).unwrap_or_else(|| ExpectedPoints::new(0.5).expect("0.5 is in [0,1]"))
}

/// Computes player Accuracy in `[0.0, 100.0]` from per-ply Expected Points Losses.
pub fn accuracy_from_ep_losses(losses: &[f64]) -> f64 {
    if losses.is_empty() {
        return 100.0;
    }
    let avg_loss = losses.iter().copied().sum::<f64>() / (losses.len() as f64);
    let raw = 103.1668 * (-4.354 * avg_loss).exp() - 3.1669;
    raw.clamp(0.0, 100.0)
}

/// Evaluates every position in `game` using `engine` without performing move classification.
pub async fn analyze_game<F>(
    game: &ParsedGame,
    engine: &dyn EngineAnalyzer,
    level: AnalysisLevel,
    cancel_rx: &watch::Receiver<bool>,
    mut on_progress: F,
) -> Result<GameAnalysisOutput, AnalysisError>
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
    let mut prev_top = initial_eval.lines.first().cloned();
    let mut prev_score = prev_top
        .as_ref()
        .map(|l| l.white_score)
        .unwrap_or(WhiteScore::Centipawns(WhiteCentipawns(0)));

    let total_plies = game.plies.len();
    let mut analyzed_plies = Vec::with_capacity(total_plies);
    let mut white_ep_losses = Vec::new();
    let mut black_ep_losses = Vec::new();
    let mut eval_graph = Vec::with_capacity(total_plies);

    for (idx, ply) in game.plies.iter().enumerate() {
        if *cancel_rx.borrow() {
            return Err(AnalysisError::Cancelled);
        }

        let next_side = match ply.player_color {
            PlayerColor::White => PlayerColor::Black,
            PlayerColor::Black => PlayerColor::White,
        };

        let after_eval = engine
            .analyze_position(EngineSearchRequest {
                fen: ply.fen_after.clone(),
                side_to_move: next_side,
                level,
                multi_pv: 3,
            })
            .await?;

        let after_top = after_eval.lines.first().cloned();
        let after_score = after_top
            .as_ref()
            .map(|l| l.white_score)
            .unwrap_or(WhiteScore::Centipawns(WhiteCentipawns(0)));

        let cpl = WhiteCentipawns::centipawn_loss(
            prev_score.to_clamped_white_cp(),
            after_score.to_clamped_white_cp(),
            ply.player_color,
        );

        let ep_before = expected_points_from_white_score(prev_score);
        let ep_after = expected_points_from_white_score(after_score);
        let ep_loss = ExpectedPoints::loss(ep_before, ep_after, ply.player_color);

        match ply.player_color {
            PlayerColor::White => white_ep_losses.push(ep_loss),
            PlayerColor::Black => black_ep_losses.push(ep_loss),
        }

        let best_line = prev_top.as_ref();
        let best_move_uci = best_line
            .map(|l| l.best_move_uci.clone())
            .unwrap_or_else(|| ply.uci.clone());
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
            evaluation_before: prev_score,
            evaluation_after: after_score,
            centipawn_loss: cpl,
            expected_points_loss: ep_loss,
            search_depth,
            nodes,
            principal_variation,
            candidate_lines: initial_eval_or_prev(&after_eval.lines),
        });

        eval_graph.push(EvalGraphPoint {
            ply_index: ply.ply_index,
            white_cp: after_score.to_clamped_white_cp().0,
            expected_points_white: ep_after.value(),
        });

        prev_score = after_score;
        prev_top = after_top;

        let pct = (((idx + 1) * 100) / total_plies.max(1)) as u8;
        on_progress(pct);
    }

    Ok(GameAnalysisOutput {
        engine_version,
        plies: analyzed_plies,
        white_accuracy: accuracy_from_ep_losses(&white_ep_losses),
        black_accuracy: accuracy_from_ep_losses(&black_ep_losses),
        evaluation_graph: eval_graph,
    })
}

fn initial_eval_or_prev(lines: &[CandidateLine]) -> Vec<CandidateLine> {
    lines.to_vec()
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

1. e4 e5 *
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).unwrap();
        let fake = FakeEngineAdapter::new(WhiteScore::Centipawns(WhiteCentipawns(20)));

        // Before 1. e4: +20cp for White.
        // After 1. e4: +10cp for White => White lost 10cp.
        // After 1... e5: +210cp for White => Black lost 200cp!
        fake.set_score(
            parsed.plies[0].fen_after.clone(),
            WhiteScore::Centipawns(WhiteCentipawns(10)),
        )
        .await;
        fake.set_score(
            parsed.plies[1].fen_after.clone(),
            WhiteScore::Centipawns(WhiteCentipawns(210)),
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
    async fn cancels_cleanly_when_signalled() {
        let pgn = r#"
[White "W"]
[Black "B"]
[Result "*"]

1. e4 e5 *
"#;
        let parsed = parse_pgn(pgn, PgnLimits::default()).unwrap();
        let fake = FakeEngineAdapter::new(WhiteScore::Centipawns(WhiteCentipawns(0)));

        let (tx, rx) = watch::channel(true);
        let _ = tx;
        let err = analyze_game(&parsed, &fake, AnalysisLevel::Quick, &rx, |_| {})
            .await
            .unwrap_err();

        assert!(matches!(err, AnalysisError::Cancelled));
    }
}
