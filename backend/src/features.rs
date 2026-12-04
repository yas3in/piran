use serde::{Deserialize, Serialize};
use shakmaty::{
    fen::Fen, uci::UciMove, CastlingMode, Chess, Color, Position as ShakmatyPosition, Role,
};

use crate::analysis::AnalyzedPly;
use crate::domain::WhiteCentipawns;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PositionPhase {
    Opening,
    Middlegame,
    Endgame,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureVector {
    pub material_balance_white: i32,
    pub white_piece_count: u8,
    pub black_piece_count: u8,
    pub is_check: bool,
    pub is_checkmate: bool,
    pub is_stalemate: bool,
    pub position_phase: PositionPhase,
    pub is_capture: bool,
    pub is_promotion: bool,
    pub is_castle: bool,
    pub is_best_move: bool,
    pub best_move_rank: Option<u8>,
    pub centipawn_loss: u32,
    pub expected_points_loss: f64,
    /// Evaluation before the ply from **White's perspective**.
    pub evaluation_before_white_cp: WhiteCentipawns,
    /// Evaluation after the ply from **White's perspective**.
    pub evaluation_after_white_cp: WhiteCentipawns,
    pub search_depth: u32,
    /// Gap between rank-1 and rank-2 candidate lines from the **moving player's perspective**.
    pub candidate_eval_gap_player_cp: Option<i32>,
}

fn piece_value(role: Role) -> i32 {
    match role {
        Role::Pawn => 1,
        Role::Knight | Role::Bishop => 3,
        Role::Rook => 5,
        Role::Queen => 9,
        Role::King => 0,
    }
}

fn detect_phase(non_pawn_material_total: i32, fullmove_number: u32) -> PositionPhase {
    if non_pawn_material_total <= 24 {
        PositionPhase::Endgame
    } else if fullmove_number <= 10 && non_pawn_material_total >= 54 {
        PositionPhase::Opening
    } else {
        PositionPhase::Middlegame
    }
}

/// Extracts a structured `FeatureVector` for a single `AnalyzedPly`.
pub fn extract_features(ply: &AnalyzedPly) -> FeatureVector {
    let before_pos: Option<Chess> = ply
        .fen_before
        .parse::<Fen>()
        .ok()
        .and_then(|f| f.into_position(CastlingMode::Standard).ok());

    let after_pos: Option<Chess> = ply
        .fen_after
        .parse::<Fen>()
        .ok()
        .and_then(|f| f.into_position(CastlingMode::Standard).ok());

    let mut material_balance_white = 0i32;
    let mut non_pawn_total = 0i32;
    let mut white_piece_count = 0u8;
    let mut black_piece_count = 0u8;
    let mut is_check = false;
    let mut is_checkmate = false;
    let mut is_stalemate = false;

    if let Some(ref pos) = after_pos {
        let board = pos.board();
        for sq in shakmaty::Square::ALL {
            if let Some(piece) = board.piece_at(sq) {
                let val = piece_value(piece.role);
                if piece.role != Role::Pawn && piece.role != Role::King {
                    non_pawn_total += val;
                }
                match piece.color {
                    Color::White => {
                        white_piece_count += 1;
                        material_balance_white += val;
                    }
                    Color::Black => {
                        black_piece_count += 1;
                        material_balance_white -= val;
                    }
                }
            }
        }
        is_check = pos.is_check();
        is_checkmate = pos.is_checkmate();
        is_stalemate = pos.is_stalemate();
    }

    let (is_capture, is_promotion, is_castle) =
        match (&before_pos, ply.actual_move_uci.parse::<UciMove>()) {
            (Some(pos), Ok(uci)) => match uci.to_move(pos) {
                Ok(mv) => (mv.is_capture(), mv.is_promotion(), mv.is_castle()),
                Err(_) => (false, false, false),
            },
            _ => (false, false, false),
        };

    let best_move_rank = ply
        .candidate_lines
        .iter()
        .find(|line| line.best_move_uci == ply.actual_move_uci)
        .map(|line| line.multipv_rank);

    let is_best_move = ply.actual_move_uci == ply.best_move_uci || best_move_rank == Some(1);

    let rank1 = ply.candidate_lines.iter().find(|l| l.multipv_rank == 1);
    let rank2 = ply.candidate_lines.iter().find(|l| l.multipv_rank == 2);
    let candidate_eval_gap_player_cp = match (rank1, rank2) {
        (Some(first), Some(second)) => {
            let f = first
                .white_evaluation
                .to_clamped_white_cp()
                .for_player(ply.player_color);
            let s = second
                .white_evaluation
                .to_clamped_white_cp()
                .for_player(ply.player_color);
            Some((f - s).max(0))
        }
        _ => None,
    };

    let evaluation_before_white_cp = ply.evaluation_before.to_clamped_white_cp();
    let evaluation_after_white_cp = ply.evaluation_after.to_clamped_white_cp();

    FeatureVector {
        material_balance_white,
        white_piece_count,
        black_piece_count,
        is_check,
        is_checkmate,
        is_stalemate,
        position_phase: detect_phase(non_pawn_total, ply.move_number),
        is_capture,
        is_promotion,
        is_castle,
        is_best_move,
        best_move_rank,
        centipawn_loss: ply.centipawn_loss,
        expected_points_loss: ply.expected_points_loss,
        evaluation_before_white_cp,
        evaluation_after_white_cp,
        search_depth: ply.search_depth,
        candidate_eval_gap_player_cp,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{PlayerColor, WhiteCentipawns};
    use crate::engine::{CandidateLine, WhiteEvaluation};

    #[test]
    fn extracts_opening_capture_and_best_move_features() {
        let ply = AnalyzedPly {
            ply_index: 1,
            move_number: 1,
            player_color: PlayerColor::White,
            fen_before: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1".to_string(),
            fen_after: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1".to_string(),
            actual_move_san: "e4".to_string(),
            actual_move_uci: "e2e4".to_string(),
            best_move_uci: "e2e4".to_string(),
            evaluation_before: WhiteEvaluation::Centipawns(WhiteCentipawns(15)),
            evaluation_after: WhiteEvaluation::Centipawns(WhiteCentipawns(15)),
            centipawn_loss: 0,
            expected_points_loss: 0.0,
            search_depth: 18,
            nodes: 50_000,
            principal_variation: vec!["e2e4".to_string()],
            candidate_lines: vec![
                CandidateLine {
                    multipv_rank: 1,
                    best_move_uci: "e2e4".to_string(),
                    white_evaluation: WhiteEvaluation::Centipawns(WhiteCentipawns(25)),
                    depth: 18,
                    nodes: 50_000,
                    principal_variation: vec!["e2e4".to_string()],
                },
                CandidateLine {
                    multipv_rank: 2,
                    best_move_uci: "d2d4".to_string(),
                    white_evaluation: WhiteEvaluation::Centipawns(WhiteCentipawns(15)),
                    depth: 18,
                    nodes: 45_000,
                    principal_variation: vec!["d2d4".to_string()],
                },
            ],
        };

        let fv = extract_features(&ply);
        assert_eq!(fv.position_phase, PositionPhase::Opening);
        assert!(fv.is_best_move);
        assert_eq!(fv.best_move_rank, Some(1));
        assert_eq!(fv.candidate_eval_gap_player_cp, Some(10));
        assert_eq!(fv.material_balance_white, 0);
        assert!(!fv.is_capture);
    }
}
