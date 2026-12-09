use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use shakmaty::{
    fen::Fen, uci::UciMove, Bitboard, CastlingMode, Chess, Color, File, Move, Position, Rank, Role,
    Square, zobrist::{Zobrist64, ZobristHash},
};

use crate::domain::WhiteCentipawns;
use crate::engine::WhiteEvaluation;

const NNUE_H1: usize = 512;
const NNUE_H2: usize = 32;

struct NnueNetwork {
    qa: i32,
    qb: i32,
    w1_flat: Vec<i32>, // 768 * 512 contiguous for SIMD auto-vectorization
    b1: [i32; NNUE_H1],
    w2_flat: Vec<i32>, // 32 * 512 contiguous
    b2: [i32; NNUE_H2],
    w3: [i32; NNUE_H2],
    b3: i64,
}

fn read_i16_le(bytes: &[u8], offset: &mut usize) -> i32 {
    let val = i16::from_le_bytes([bytes[*offset], bytes[*offset + 1]]);
    *offset += 2;
    i32::from(val)
}

fn read_i32_le(bytes: &[u8], offset: &mut usize) -> i32 {
    let val = i32::from_le_bytes([
        bytes[*offset],
        bytes[*offset + 1],
        bytes[*offset + 2],
        bytes[*offset + 3],
    ]);
    *offset += 4;
    val
}

static NNUE_NET: LazyLock<NnueNetwork> = LazyLock::new(|| {
    let bytes = include_bytes!("../assets/piran_nnue.bin");
    assert!(bytes.len() >= 28 && &bytes[0..4] == b"PNN2", "invalid PNN2 NNUE binary");
    let mut off = 4usize;
    let h1_dim = read_i32_le(bytes, &mut off) as usize;
    let h2_dim = read_i32_le(bytes, &mut off) as usize;
    assert_eq!(h1_dim, NNUE_H1);
    assert_eq!(h2_dim, NNUE_H2);
    let qa = read_i32_le(bytes, &mut off);
    let qb = read_i32_le(bytes, &mut off);
    let b3 = i64::from_le_bytes([
        bytes[off],
        bytes[off + 1],
        bytes[off + 2],
        bytes[off + 3],
        bytes[off + 4],
        bytes[off + 5],
        bytes[off + 6],
        bytes[off + 7],
    ]);
    off += 8;

    let mut w1_flat = vec![0i32; 768 * NNUE_H1];
    for v in &mut w1_flat {
        *v = read_i16_le(bytes, &mut off);
    }
    let mut b1 = [0i32; NNUE_H1];
    for v in &mut b1 {
        *v = read_i16_le(bytes, &mut off);
    }
    let mut w2_flat = vec![0i32; NNUE_H2 * NNUE_H1];
    for v in &mut w2_flat {
        *v = read_i16_le(bytes, &mut off);
    }
    let mut b2 = [0i32; NNUE_H2];
    for v in &mut b2 {
        *v = read_i32_le(bytes, &mut off);
    }
    let mut w3 = [0i32; NNUE_H2];
    for v in &mut w3 {
        *v = read_i32_le(bytes, &mut off);
    }

    NnueNetwork {
        qa,
        qb,
        w1_flat,
        b1,
        w2_flat,
        b2,
        w3,
        b3,
    }
});

#[derive(Clone, Copy)]
pub struct NnueAccumulator {
    pub white: [i32; NNUE_H1],
    pub black: [i32; NNUE_H1],
}

#[inline]
fn nnue_feature_indices(sq: Square, role: Role, color: Color) -> (usize, usize) {
    let raw_type = role_index(role) + usize::from(color == Color::Black) * 6;
    let rank = sq.rank() as usize;
    let file = sq.file() as usize;
    let w_idx = raw_type * 64 + rank * 8 + file;
    let b_idx = ((raw_type + 6) % 12) * 64 + (7 - rank) * 8 + file;
    (w_idx, b_idx)
}

impl NnueAccumulator {
    pub fn from_pos(pos: &Chess) -> Self {
        let net = &*NNUE_NET;
        let mut white = net.b1;
        let mut black = net.b1;
        for (sq, piece) in pos.board().iter() {
            let (w_idx, b_idx) = nnue_feature_indices(sq, piece.role, piece.color);
            let w_row = &net.w1_flat[w_idx * NNUE_H1..(w_idx + 1) * NNUE_H1];
            let b_row = &net.w1_flat[b_idx * NNUE_H1..(b_idx + 1) * NNUE_H1];
            for j in 0..NNUE_H1 {
                white[j] += w_row[j];
                black[j] += b_row[j];
            }
        }
        Self { white, black }
    }

    #[inline]
    fn sub_piece(&mut self, sq: Square, role: Role, color: Color) {
        let net = &*NNUE_NET;
        let (w_idx, b_idx) = nnue_feature_indices(sq, role, color);
        let w_row = &net.w1_flat[w_idx * NNUE_H1..(w_idx + 1) * NNUE_H1];
        let b_row = &net.w1_flat[b_idx * NNUE_H1..(b_idx + 1) * NNUE_H1];
        for j in 0..NNUE_H1 {
            self.white[j] -= w_row[j];
            self.black[j] -= b_row[j];
        }
    }

    #[inline]
    fn add_piece(&mut self, sq: Square, role: Role, color: Color) {
        let net = &*NNUE_NET;
        let (w_idx, b_idx) = nnue_feature_indices(sq, role, color);
        let w_row = &net.w1_flat[w_idx * NNUE_H1..(w_idx + 1) * NNUE_H1];
        let b_row = &net.w1_flat[b_idx * NNUE_H1..(b_idx + 1) * NNUE_H1];
        for j in 0..NNUE_H1 {
            self.white[j] += w_row[j];
            self.black[j] += b_row[j];
        }
    }

    pub fn after_move(&self, pos_before: &Chess, mv: &Move, pos_after: &Chess) -> Self {
        match mv {
            Move::Normal {
                role,
                from,
                capture,
                to,
                promotion,
            } => {
                let mut next = *self;
                let us = pos_before.turn();
                next.sub_piece(*from, *role, us);
                next.add_piece(*to, promotion.unwrap_or(*role), us);
                if let Some(cap_role) = capture {
                    next.sub_piece(*to, *cap_role, !us);
                }
                next
            }
            Move::EnPassant { from, to } => {
                let mut next = *self;
                let us = pos_before.turn();
                let cap_sq = Square::from_coords(to.file(), from.rank());
                next.sub_piece(*from, Role::Pawn, us);
                next.add_piece(*to, Role::Pawn, us);
                next.sub_piece(cap_sq, Role::Pawn, !us);
                next
            }
            Move::Castle { .. } | Move::Put { .. } => Self::from_pos(pos_after),
        }
    }
}

static OPENING_BOOK: LazyLock<HashMap<String, Vec<(String, u32)>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../assets/opening_book.json"))
        .expect("embedded opening_book.json must be valid")
});

fn epd_key(pos: &Chess) -> String {
    let full = Fen::from_position(pos.clone(), shakmaty::EnPassantMode::Legal).to_string();
    let mut parts = full.split_whitespace();
    let b = parts.next().unwrap_or("");
    let t = parts.next().unwrap_or("w");
    let c = parts.next().unwrap_or("-");
    let ep = parts.next().unwrap_or("-");
    format!("{b} {t} {c} {ep}")
}

fn lookup_opening_book(pos: &Chess) -> Option<Move> {
    let key = epd_key(pos);
    let entries = OPENING_BOOK.get(&key)?;
    let legal = pos.legal_moves();

    let mut valid: Vec<(Move, u32)> = Vec::new();
    for (uci_str, weight) in entries {
        if let Ok(uci) = uci_str.parse::<UciMove>() {
            if let Ok(mv) = uci.to_move(pos) {
                if legal.contains(&mv) {
                    valid.push((mv, *weight));
                }
            }
        }
    }
    if valid.is_empty() {
        return None;
    }

    let total_weight: u64 = valid.iter().map(|(_, w)| u64::from(*w)).sum();
    if total_weight == 0 {
        return Some(valid[0].0.clone());
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64)
        .unwrap_or(0);
    let mut pick = nanos % total_weight;
    for (mv, w) in &valid {
        let w64 = u64::from(*w);
        if pick < w64 {
            return Some(mv.clone());
        }
        pick -= w64;
    }
    Some(valid[0].0.clone())
}

const INF: i32 = 30_000;
const MATE_SCORE: i32 = 28_000;
const MAX_PLY: usize = 64;
const TT_SIZE: usize = 1 << 16; // 65,536 entries (~1.5 MB)
const TT_MASK: usize = TT_SIZE - 1;

#[derive(Debug, Clone, Copy)]
pub struct SearchLimits {
    pub max_depth: u8,
    pub time_limit_ms: Option<u64>,
}

impl Default for SearchLimits {
    fn default() -> Self {
        Self {
            max_depth: 6,
            time_limit_ms: Some(400),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SearchOutcome {
    pub best_move: Move,
    pub best_move_uci: String,
    pub score_cp: i32,
    pub white_eval: WhiteEvaluation,
    pub depth: u8,
    pub nodes: u64,
    pub pv: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Bound {
    Exact,
    Lower,
    Upper,
}

#[derive(Debug, Clone)]
struct TtEntry {
    key: u64,
    depth: i8,
    score: i32,
    bound: Bound,
    best_move: Option<Move>,
}

#[inline]
fn role_index(role: Role) -> usize {
    match role {
        Role::Pawn => 0,
        Role::Knight => 1,
        Role::Bishop => 2,
        Role::Rook => 3,
        Role::Queen => 4,
        Role::King => 5,
    }
}

const MG_VAL: [i32; 6] = [100, 320, 330, 500, 900, 0];
const EG_VAL: [i32; 6] = [110, 300, 325, 520, 950, 0];
const PHASE_WEIGHT: [i32; 6] = [0, 1, 1, 2, 4, 0];

#[rustfmt::skip]
const PAWN_MG_PST: [i32; 64] = [
     0,   0,   0,   0,   0,   0,   0,   0,
     5,  10,  10, -20, -20,  10,  10,   5,
     5,  -5, -10,   0,   0, -10,  -5,   5,
     0,   0,   0,  22,  22,   0,   0,   0,
     5,   5,  10,  27,  27,  10,   5,   5,
    10,  10,  20,  32,  32,  20,  10,  10,
    50,  50,  50,  50,  50,  50,  50,  50,
     0,   0,   0,   0,   0,   0,   0,   0,
];

#[rustfmt::skip]
const PAWN_EG_PST: [i32; 64] = [
     0,   0,   0,   0,   0,   0,   0,   0,
   -10,  -5,   0,   0,   0,   0,  -5, -10,
     0,   0,   5,   5,   5,   5,   0,   0,
    10,  10,  12,  15,  15,  12,  10,  10,
    25,  25,  25,  30,  30,  25,  25,  25,
    45,  45,  45,  50,  50,  45,  45,  45,
    75,  75,  75,  80,  80,  75,  75,  75,
     0,   0,   0,   0,   0,   0,   0,   0,
];

#[rustfmt::skip]
const KNIGHT_PST: [i32; 64] = [
   -50, -40, -30, -30, -30, -30, -40, -50,
   -40, -20,   0,   5,   5,   0, -20, -40,
   -30,   5,  15,  20,  20,  15,   5, -30,
   -30,   0,  20,  25,  25,  20,   0, -30,
   -30,   5,  20,  25,  25,  20,   5, -30,
   -30,   0,  15,  20,  20,  15,   0, -30,
   -40, -20,   0,   0,   0,   0, -20, -40,
   -50, -40, -30, -30, -30, -30, -40, -50,
];

#[rustfmt::skip]
const BISHOP_PST: [i32; 64] = [
   -20, -10, -10, -10, -10, -10, -10, -20,
   -10,   5,   0,   0,   0,   0,   5, -10,
   -10,  10,  10,  12,  12,  10,  10, -10,
   -10,   0,  12,  15,  15,  12,   0, -10,
   -10,   5,  10,  15,  15,  10,   5, -10,
   -10,   0,  10,  10,  10,  10,   0, -10,
   -10,   0,   0,   0,   0,   0,   0, -10,
   -20, -10, -10, -10, -10, -10, -10, -20,
];

#[rustfmt::skip]
const ROOK_PST: [i32; 64] = [
     0,   0,   5,  10,  10,   5,   0,   0,
    -5,   0,   0,   0,   0,   0,   0,  -5,
    -5,   0,   0,   0,   0,   0,   0,  -5,
    -5,   0,   0,   0,   0,   0,   0,  -5,
    -5,   0,   0,   0,   0,   0,   0,  -5,
    -5,   0,   0,   0,   0,   0,   0,  -5,
     5,  12,  12,  12,  12,  12,  12,   5,
     0,   0,   0,   5,   5,   0,   0,   0,
];

#[rustfmt::skip]
const QUEEN_PST: [i32; 64] = [
   -20, -10, -10,  -5,  -5, -10, -10, -20,
   -10,   0,   5,   0,   0,   0,   0, -10,
   -10,   5,   5,   5,   5,   5,   0, -10,
     0,   0,   5,   5,   5,   5,   0,  -5,
    -5,   0,   5,   5,   5,   5,   0,  -5,
   -10,   0,   5,   5,   5,   5,   0, -10,
   -10,   0,   0,   0,   0,   0,   0, -10,
   -20, -10, -10,  -5,  -5, -10, -10, -20,
];

#[rustfmt::skip]
const KING_MG_PST: [i32; 64] = [
    20,  30,  10,   0,   0,  10,  30,  20,
    20,  20,   0,   0,   0,   0,  20,  20,
   -10, -20, -20, -20, -20, -20, -20, -10,
   -20, -30, -30, -40, -40, -30, -30, -20,
   -30, -40, -40, -50, -50, -40, -40, -30,
   -30, -40, -40, -50, -50, -40, -40, -30,
   -30, -40, -40, -50, -50, -40, -40, -30,
   -30, -40, -40, -50, -50, -40, -40, -30,
];

#[rustfmt::skip]
const KING_EG_PST: [i32; 64] = [
   -50, -30, -30, -30, -30, -30, -30, -50,
   -30, -10,   0,   0,   0,   0, -10, -30,
   -30,   0,  15,  20,  20,  15,   0, -30,
   -30,   0,  20,  30,  30,  20,   0, -30,
   -30,   0,  20,  30,  30,  20,   0, -30,
   -30,   0,  15,  20,  20,  15,   0, -30,
   -30, -15,   0,   0,   0,   0, -15, -30,
   -50, -30, -20, -20, -20, -20, -30, -50,
];

/// Quantized PiranNNUE (768 -> 512 -> 32 -> 1) evaluation from pre-computed accumulator.
#[inline]
pub fn evaluate_nnue_acc(acc: &NnueAccumulator, turn: Color) -> i32 {
    let net = &*NNUE_NET;
    let raw_h1 = match turn {
        Color::White => &acc.white,
        Color::Black => &acc.black,
    };
    let mut h1 = [0i32; NNUE_H1];
    for j in 0..NNUE_H1 {
        h1[j] = raw_h1[j].clamp(0, net.qa);
    }

    let mut h2 = [0i32; NNUE_H2];
    for (k, out_h2) in h2.iter_mut().enumerate() {
        let mut acc_k = net.b2[k];
        let row = &net.w2_flat[k * NNUE_H1..(k + 1) * NNUE_H1];
        for j in 0..NNUE_H1 {
            acc_k += h1[j] * row[j];
        }
        *out_h2 = (acc_k / net.qb).clamp(0, net.qa);
    }

    let mut out = net.b3;
    for k in 0..NNUE_H2 {
        out += i64::from(h2[k]) * i64::from(net.w3[k]);
    }
    (out / i64::from(net.qa * net.qb)).clamp(-10_000, 10_000) as i32
}

/// Quantized PiranNNUE (768 -> 128 -> 32 -> 1) side-to-move evaluation in centipawns.
pub fn evaluate_nnue(pos: &Chess) -> i32 {
    let acc = NnueAccumulator::from_pos(pos);
    evaluate_nnue_acc(&acc, pos.turn())
}

/// Tapered hand-crafted evaluation from `pos.turn()`'s perspective in centipawns.
pub fn evaluate_hce(pos: &Chess) -> i32 {
    let board = pos.board();
    let mut mg = [0i32; 2];
    let mut eg = [0i32; 2];
    let mut phase = 0i32;
    let mut bishops = [0u8; 2];

    for (sq, piece) in board.iter() {
        let side = match piece.color {
            Color::White => 0usize,
            Color::Black => 1usize,
        };
        let r_idx = role_index(piece.role);
        phase += PHASE_WEIGHT[r_idx];
        if piece.role == Role::Bishop {
            bishops[side] += 1;
        }

        let pst_idx = match piece.color {
            Color::White => (sq.rank() as usize) * 8 + (sq.file() as usize),
            Color::Black => (7 - sq.rank() as usize) * 8 + (sq.file() as usize),
        };

        let (pst_mg, pst_eg) = match piece.role {
            Role::Pawn => (PAWN_MG_PST[pst_idx], PAWN_EG_PST[pst_idx]),
            Role::Knight => (KNIGHT_PST[pst_idx], KNIGHT_PST[pst_idx]),
            Role::Bishop => (BISHOP_PST[pst_idx], BISHOP_PST[pst_idx]),
            Role::Rook => (ROOK_PST[pst_idx], ROOK_PST[pst_idx]),
            Role::Queen => (QUEEN_PST[pst_idx], QUEEN_PST[pst_idx]),
            Role::King => (KING_MG_PST[pst_idx], KING_EG_PST[pst_idx]),
        };

        mg[side] += MG_VAL[r_idx] + pst_mg;
        eg[side] += EG_VAL[r_idx] + pst_eg;
    }

    // Bishop pair bonus
    for side in 0..2 {
        if bishops[side] >= 2 {
            mg[side] += 30;
            eg[side] += 45;
        }
    }

    // Doubled pawns & open/semi-open rook files
    let white_pawns = board.by_color(Color::White) & board.pawns();
    let black_pawns = board.by_color(Color::Black) & board.pawns();
    let white_rooks = board.by_color(Color::White) & board.rooks();
    let black_rooks = board.by_color(Color::Black) & board.rooks();

    for file_idx in 0..8 {
        let f_bb = Bitboard::from_file(File::new(file_idx));
        let wp_cnt = (white_pawns & f_bb).count() as i32;
        let bp_cnt = (black_pawns & f_bb).count() as i32;

        if wp_cnt > 1 {
            mg[0] -= 12 * (wp_cnt - 1);
            eg[0] -= 16 * (wp_cnt - 1);
        }
        if bp_cnt > 1 {
            mg[1] -= 12 * (bp_cnt - 1);
            eg[1] -= 16 * (bp_cnt - 1);
        }

        if (white_rooks & f_bb).any() {
            if wp_cnt == 0 && bp_cnt == 0 {
                mg[0] += 22;
                eg[0] += 18;
            } else if wp_cnt == 0 {
                mg[0] += 11;
                eg[0] += 9;
            }
        }
        if (black_rooks & f_bb).any() {
            if wp_cnt == 0 && bp_cnt == 0 {
                mg[1] += 22;
                eg[1] += 18;
            } else if bp_cnt == 0 {
                mg[1] += 11;
                eg[1] += 9;
            }
        }
    }

    // Passed pawns bonus
    for sq in white_pawns {
        let mut ahead = Bitboard(0);
        let f = sq.file() as u32;
        let r = sq.rank() as u32;
        for df in [-1i32, 0, 1] {
            let nf = f as i32 + df;
            if (0..8).contains(&nf) {
                for nr in (r + 1)..8 {
                    ahead.add(Square::from_coords(File::new(nf as u32), Rank::new(nr)));
                }
            }
        }
        if (ahead & black_pawns).is_empty() {
            let bonus = [0, 8, 12, 20, 35, 60, 95, 0][r as usize];
            mg[0] += bonus / 2;
            eg[0] += bonus;
        }
    }
    for sq in black_pawns {
        let mut ahead = Bitboard(0);
        let f = sq.file() as u32;
        let r = sq.rank() as u32;
        for df in [-1i32, 0, 1] {
            let nf = f as i32 + df;
            if (0..8).contains(&nf) {
                for nr in 0..r {
                    ahead.add(Square::from_coords(File::new(nf as u32), Rank::new(nr)));
                }
            }
        }
        if (ahead & white_pawns).is_empty() {
            let adv = (7 - r) as usize;
            let bonus = [0, 8, 12, 20, 35, 60, 95, 0][adv];
            mg[1] += bonus / 2;
            eg[1] += bonus;
        }
    }

    let mg_diff = mg[0] - mg[1];
    let eg_diff = eg[0] - eg[1];
    let clamped_phase = phase.clamp(0, 24);
    let white_score = (mg_diff * clamped_phase + eg_diff * (24 - clamped_phase)) / 24;

    match pos.turn() {
        Color::White => white_score + 10, // small tempo bonus
        Color::Black => -white_score + 10,
    }
}

/// Combined NNUE (75%) + Tapered HCE (25%) evaluation from `pos.turn()`'s perspective.
#[inline]
pub fn evaluate_with_acc(pos: &Chess, acc: &NnueAccumulator) -> i32 {
    let nnue = evaluate_nnue_acc(acc, pos.turn());
    let hce = evaluate_hce(pos);
    (nnue * 3 + hce) / 4
}

#[inline]
pub fn evaluate(pos: &Chess) -> i32 {
    let acc = NnueAccumulator::from_pos(pos);
    evaluate_with_acc(pos, &acc)
}

const SEE_VAL: [i32; 6] = [100, 320, 330, 500, 900, 20_000];

/// Static Exchange Evaluation: returns true if capture sequence on `mv.to()` >= `threshold` cp.
pub fn see_ge(pos: &Chess, mv: &Move, threshold: i32) -> bool {
    let to = mv.to();
    let Some(from) = mv.from() else {
        return true;
    };

    let mut value = mv.capture().map(|r| SEE_VAL[role_index(r)]).unwrap_or(0) - threshold;
    if let Some(promo) = mv.promotion() {
        value += SEE_VAL[role_index(promo)] - SEE_VAL[0];
    }
    if value < 0 {
        return false;
    }

    let mut next_victim = mv.promotion().unwrap_or_else(|| mv.role());
    value -= SEE_VAL[role_index(next_victim)];
    if value >= 0 {
        return true;
    }

    let board = pos.board();
    let mut occupied = board.occupied() ^ Bitboard::from_square(from);
    if mv.is_en_passant() {
        let ep_sq = Square::from_coords(to.file(), from.rank());
        occupied ^= Bitboard::from_square(ep_sq);
    }

    let mut stm = !pos.turn();
    loop {
        let attackers = board.attacks_to(to, stm, occupied) & occupied;
        if attackers.is_empty() {
            break;
        }

        // Pick least-valuable attacker for `stm`
        let mut found: Option<(Square, Role)> = None;
        for role in [
            Role::Pawn,
            Role::Knight,
            Role::Bishop,
            Role::Rook,
            Role::Queen,
            Role::King,
        ] {
            let candidates = attackers & board.by_role(role);
            if let Some(sq) = candidates.first() {
                found = Some((sq, role));
                break;
            }
        }
        let Some((att_sq, att_role)) = found else {
            break;
        };

        occupied ^= Bitboard::from_square(att_sq);
        if att_role == Role::King && (board.attacks_to(to, !stm, occupied) & occupied).any() {
            // King cannot capture into a defended square
            break;
        }

        stm = !stm;
        value = -value - 1 - SEE_VAL[role_index(att_role)];
        next_victim = att_role;
        let _ = next_victim;

        if value >= 0 {
            if att_role == Role::King && (board.attacks_to(to, stm, occupied) & occupied).any() {
                stm = !stm;
            }
            break;
        }
    }

    stm != pos.turn()
}

fn has_non_pawn_material(pos: &Chess) -> bool {
    let board = pos.board();
    let ours = board.by_color(pos.turn());
    let non_pawns = ours & !(board.pawns() | board.kings());
    non_pawns.any()
}

#[inline]
fn to_tt_score(score: i32, ply: usize) -> i32 {
    if score > MATE_SCORE - 500 {
        score + ply as i32
    } else if score < -MATE_SCORE + 500 {
        score - ply as i32
    } else {
        score
    }
}

#[inline]
fn from_tt_score(score: i32, ply: usize) -> i32 {
    if score > MATE_SCORE - 500 {
        score - ply as i32
    } else if score < -MATE_SCORE + 500 {
        score + ply as i32
    } else {
        score
    }
}

pub struct SearchEngine {
    tt: Vec<Option<TtEntry>>,
    killers: Vec<[Option<Move>; 2]>,
    history: [[[i32; 64]; 64]; 2],
    nodes: u64,
    start_time: Instant,
    time_limit_ms: Option<u64>,
    aborted: bool,
}

impl SearchEngine {
    pub fn new() -> Self {
        Self {
            tt: vec![None; TT_SIZE],
            killers: vec![[None, None]; MAX_PLY],
            history: [[[0; 64]; 64]; 2],
            nodes: 0,
            start_time: Instant::now(),
            time_limit_ms: None,
            aborted: false,
        }
    }

    pub fn clear(&mut self) {
        self.tt.fill(None);
        self.killers.fill([None, None]);
        self.history = [[[0; 64]; 64]; 2];
    }

    #[inline]
    fn check_timeout(&mut self) {
        if self.nodes & 1023 == 0 {
            if let Some(limit) = self.time_limit_ms {
                if self.start_time.elapsed().as_millis() as u64 >= limit {
                    self.aborted = true;
                }
            }
        }
    }

    fn move_score(&self, pos: &Chess, mv: &Move, tt_move: Option<&Move>, ply: usize) -> i32 {
        if tt_move == Some(mv) {
            return 1_000_000;
        }
        if let Some(promo) = mv.promotion() {
            return 850_000 + MG_VAL[role_index(promo)];
        }
        if mv.is_capture() {
            let victim = mv.capture().map(|r| MG_VAL[role_index(r)]).unwrap_or(100);
            let attacker = MG_VAL[role_index(mv.role())];
            let mvv_lva = victim * 16 - attacker;
            if see_ge(pos, mv, 0) {
                return 500_000 + mvv_lva;
            }
            return -50_000 + mvv_lva;
        }
        if ply < MAX_PLY {
            if self.killers[ply][0].as_ref() == Some(mv) {
                return 400_000;
            }
            if self.killers[ply][1].as_ref() == Some(mv) {
                return 350_000;
            }
        }
        let side = usize::from(pos.turn() == Color::Black);
        let from = mv.from().map(|s| s as usize).unwrap_or(0);
        let to = mv.to() as usize;
        self.history[side][from][to]
    }

    fn pick_best(scored: &mut [(Move, i32)], start: usize) -> Move {
        let mut best_i = start;
        let mut best_s = scored[start].1;
        for (i, &(_, s)) in scored.iter().enumerate().skip(start + 1) {
            if s > best_s {
                best_s = s;
                best_i = i;
            }
        }
        scored.swap(start, best_i);
        scored[start].0.clone()
    }

    fn quiescence(
        &mut self,
        pos: &Chess,
        acc: &NnueAccumulator,
        mut alpha: i32,
        beta: i32,
        ply: usize,
    ) -> i32 {
        self.nodes += 1;
        self.check_timeout();
        if self.aborted {
            return 0;
        }

        if pos.is_checkmate() {
            return -MATE_SCORE + ply as i32;
        }
        if pos.is_stalemate() || pos.is_insufficient_material() {
            return 0;
        }

        let stand_pat = evaluate_with_acc(pos, acc);
        if stand_pat >= beta {
            return beta;
        }
        if stand_pat > alpha {
            alpha = stand_pat;
        }
        if ply >= MAX_PLY - 1 {
            return alpha;
        }

        let mut scored: Vec<(Move, i32)> = pos
            .legal_moves()
            .into_iter()
            .filter(|m| m.is_capture() || m.promotion().is_some())
            .filter(|m| m.promotion().is_some() || see_ge(pos, m, 0))
            .map(|m| {
                let s = self.move_score(pos, &m, None, ply);
                (m, s)
            })
            .collect();

        for idx in 0..scored.len() {
            let mv = Self::pick_best(&mut scored, idx);
            if mv.promotion().is_none() {
                let gain = mv.capture().map(|r| MG_VAL[role_index(r)]).unwrap_or(100) + 180;
                if stand_pat + gain < alpha {
                    continue;
                }
            }
            let mut next = pos.clone();
            next.play_unchecked(&mv);
            let next_acc = acc.after_move(pos, &mv, &next);
            let score = -self.quiescence(&next, &next_acc, -beta, -alpha, ply + 1);
            if self.aborted {
                return 0;
            }
            if score >= beta {
                return beta;
            }
            if score > alpha {
                alpha = score;
            }
        }
        alpha
    }

    #[allow(clippy::too_many_arguments)]
    fn alphabeta(
        &mut self,
        pos: &Chess,
        acc: &NnueAccumulator,
        mut depth: i8,
        mut alpha: i32,
        beta: i32,
        ply: usize,
        allow_null: bool,
    ) -> i32 {
        self.check_timeout();
        if self.aborted {
            return 0;
        }

        if pos.is_checkmate() {
            return -MATE_SCORE + ply as i32;
        }
        if pos.is_stalemate() || pos.is_insufficient_material() || pos.halfmoves() >= 100 {
            return 0;
        }
        if ply >= MAX_PLY - 1 {
            return evaluate_with_acc(pos, acc);
        }

        let in_check = pos.is_check();
        if in_check && depth < 12 {
            depth += 1;
        }
        if depth <= 0 {
            return self.quiescence(pos, acc, alpha, beta, ply);
        }

        self.nodes += 1;
        let is_pv = beta - alpha > 1;
        let key = pos.zobrist_hash::<Zobrist64>(shakmaty::EnPassantMode::Legal).0;
        let tt_idx = (key as usize) & TT_MASK;

        let mut tt_move = None;
        if let Some(ref entry) = self.tt[tt_idx] {
            if entry.key == key {
                tt_move = entry.best_move.clone();
                if !is_pv && entry.depth >= depth {
                    let tt_score = from_tt_score(entry.score, ply);
                    match entry.bound {
                        Bound::Exact => return tt_score,
                        Bound::Lower if tt_score >= beta => return tt_score,
                        Bound::Upper if tt_score <= alpha => return tt_score,
                        _ => {}
                    }
                }
            }
        }

        let static_eval = if !in_check {
            evaluate_with_acc(pos, acc)
        } else {
            -INF
        };

        // Reverse Futility Pruning (Static Null Move Pruning)
        if !is_pv && !in_check && depth <= 5 && has_non_pawn_material(pos) {
            let margin = (depth as i32) * 85;
            if static_eval - margin >= beta {
                return beta;
            }
        }

        // Null Move Pruning
        if allow_null && !is_pv && !in_check && depth >= 3 && has_non_pawn_material(pos) {
            if let Ok(null_pos) = pos.clone().swap_turn() {
                let reduction = if depth >= 6 { 3 } else { 2 };
                let score = -self.alphabeta(
                    &null_pos,
                    acc,
                    depth - 1 - reduction,
                    -beta,
                    -beta + 1,
                    ply + 1,
                    false,
                );
                if self.aborted {
                    return 0;
                }
                if score >= beta {
                    return beta;
                }
            }
        }

        let legal = pos.legal_moves();
        if legal.is_empty() {
            return 0;
        }
        let mut scored: Vec<(Move, i32)> = legal
            .into_iter()
            .map(|m| {
                let s = self.move_score(pos, &m, tt_move.as_ref(), ply);
                (m, s)
            })
            .collect();

        let orig_alpha = alpha;
        let mut best_score = -INF;
        let mut best_move: Option<Move> = None;

        for idx in 0..scored.len() {
            let mv = Self::pick_best(&mut scored, idx);
            let is_tactical = mv.is_capture() || mv.promotion().is_some();
            let mut next = pos.clone();
            next.play_unchecked(&mv);
            let gives_check = next.is_check();

            // Futility Pruning for quiet moves near horizon
            if !is_pv
                && !in_check
                && !is_tactical
                && !gives_check
                && depth <= 3
                && best_score > -MATE_SCORE + 500
                && static_eval + (depth as i32) * 110 + 70 <= alpha
            {
                continue;
            }

            let next_acc = acc.after_move(pos, &mv, &next);

            let mut score;
            if idx == 0 {
                score = -self.alphabeta(&next, &next_acc, depth - 1, -beta, -alpha, ply + 1, true);
            } else {
                // Late Move Reductions (LMR) for quiet late moves
                let mut reduction = 0;
                if depth >= 3 && idx >= 3 && !in_check && !is_tactical && !gives_check {
                    reduction = if idx >= 8 && depth >= 5 { 2 } else { 1 };
                }
                score = -self.alphabeta(
                    &next,
                    &next_acc,
                    depth - 1 - reduction,
                    -alpha - 1,
                    -alpha,
                    ply + 1,
                    true,
                );
                if !self.aborted && reduction > 0 && score > alpha {
                    score = -self.alphabeta(
                        &next,
                        &next_acc,
                        depth - 1,
                        -alpha - 1,
                        -alpha,
                        ply + 1,
                        true,
                    );
                }
                if !self.aborted && score > alpha && score < beta {
                    score = -self.alphabeta(
                        &next,
                        &next_acc,
                        depth - 1,
                        -beta,
                        -alpha,
                        ply + 1,
                        true,
                    );
                }
            }

            if self.aborted {
                return 0;
            }

            if score > best_score {
                best_score = score;
                best_move = Some(mv.clone());
            }
            if score > alpha {
                alpha = score;
            }
            if alpha >= beta {
                if !is_tactical && ply < MAX_PLY {
                    if self.killers[ply][0].as_ref() != Some(&mv) {
                        self.killers[ply][1] = self.killers[ply][0].take();
                        self.killers[ply][0] = Some(mv.clone());
                    }
                    let side = usize::from(pos.turn() == Color::Black);
                    let from = mv.from().map(|s| s as usize).unwrap_or(0);
                    let to = mv.to() as usize;
                    let bonus = (depth as i32) * (depth as i32);
                    self.history[side][from][to] =
                        (self.history[side][from][to] + bonus).min(100_000);
                }
                break;
            }
        }

        let bound = if best_score <= orig_alpha {
            Bound::Upper
        } else if alpha >= beta {
            Bound::Lower
        } else {
            Bound::Exact
        };

        self.tt[tt_idx] = Some(TtEntry {
            key,
            depth,
            score: to_tt_score(best_score, ply),
            bound,
            best_move,
        });

        best_score
    }

    fn extract_pv(&self, pos: &Chess, max_len: usize) -> Vec<String> {
        let mut pv = Vec::new();
        let mut cur = pos.clone();
        let mut seen = Vec::new();

        for _ in 0..max_len {
            let key = cur.zobrist_hash::<Zobrist64>(shakmaty::EnPassantMode::Legal).0;
            if seen.contains(&key) {
                break;
            }
            seen.push(key);
            let idx = (key as usize) & TT_MASK;
            let Some(ref entry) = self.tt[idx] else {
                break;
            };
            if entry.key != key {
                break;
            }
            let Some(ref mv) = entry.best_move else {
                break;
            };
            let mv = mv.clone();
            if !cur.legal_moves().contains(&mv) {
                break;
            }
            pv.push(UciMove::from_standard(&mv).to_string());
            cur.play_unchecked(&mv);
        }
        pv
    }

    pub fn search(&mut self, pos: &Chess, limits: SearchLimits) -> Option<SearchOutcome> {
        let legal = pos.legal_moves();
        if legal.is_empty() {
            return None;
        }

        if let Some(book_mv) = lookup_opening_book(pos) {
            let book_uci = UciMove::from_standard(&book_mv).to_string();
            let stm_cp = evaluate(pos);
            let white_cp = match pos.turn() {
                Color::White => stm_cp,
                Color::Black => -stm_cp,
            };
            return Some(SearchOutcome {
                best_move: book_mv,
                best_move_uci: book_uci.clone(),
                score_cp: stm_cp,
                white_eval: WhiteEvaluation::Centipawns(WhiteCentipawns(white_cp)),
                depth: 0,
                nodes: 1,
                pv: vec![book_uci],
            });
        }

        self.nodes = 0;
        self.start_time = Instant::now();
        self.time_limit_ms = limits.time_limit_ms;
        self.aborted = false;

        let root_acc = NnueAccumulator::from_pos(pos);
        let mut best_move = legal[0].clone();
        let mut best_score = 0i32;
        let mut completed_depth = 1u8;

        for depth in 1..=limits.max_depth.max(1) {
            let (mut alpha, mut beta) = if depth >= 4 {
                (best_score - 50, best_score + 50)
            } else {
                (-INF, INF)
            };

            let mut score = self.alphabeta(pos, &root_acc, depth as i8, alpha, beta, 0, true);
            if self.aborted {
                break;
            }
            if score <= alpha || score >= beta {
                alpha = -INF;
                beta = INF;
                score = self.alphabeta(pos, &root_acc, depth as i8, alpha, beta, 0, true);
                if self.aborted {
                    break;
                }
            }

            let key = pos.zobrist_hash::<Zobrist64>(shakmaty::EnPassantMode::Legal).0;
            if let Some(ref entry) = self.tt[(key as usize) & TT_MASK] {
                if entry.key == key {
                    if let Some(ref mv) = entry.best_move {
                        best_move = mv.clone();
                        best_score = score;
                        completed_depth = depth;
                    }
                }
            }

            if score.abs() > MATE_SCORE - 100 {
                break;
            }
        }

        let pv = self.extract_pv(pos, completed_depth as usize);
        let best_uci = UciMove::from_standard(&best_move).to_string();

        let white_cp = match pos.turn() {
            Color::White => best_score,
            Color::Black => -best_score,
        };
        let white_eval = if white_cp.abs() >= MATE_SCORE - 500 {
            let plies_to_mate = (MATE_SCORE - white_cp.abs()).max(1);
            let moves_to_mate = (plies_to_mate + 1) / 2;
            WhiteEvaluation::Mate(if white_cp > 0 { moves_to_mate } else { -moves_to_mate })
        } else {
            WhiteEvaluation::Centipawns(WhiteCentipawns(white_cp))
        };

        Some(SearchOutcome {
            best_move,
            best_move_uci: best_uci,
            score_cp: best_score,
            white_eval,
            depth: completed_depth,
            nodes: self.nodes,
            pv,
        })
    }
}

impl Default for SearchEngine {
    fn default() -> Self {
        Self::new()
    }
}

pub fn search_position_fen_with(
    engine: &mut SearchEngine,
    fen_str: &str,
    limits: SearchLimits,
) -> Result<SearchOutcome, String> {
    let parsed: Fen = fen_str
        .parse()
        .map_err(|e| format!("invalid FEN `{fen_str}`: {e}"))?;
    let pos: Chess = parsed
        .into_position(CastlingMode::Standard)
        .map_err(|e| format!("illegal position `{fen_str}`: {e}"))?;
    engine
        .search(&pos, limits)
        .ok_or_else(|| "no legal moves available".to_string())
}

pub fn search_position_fen(fen_str: &str, limits: SearchLimits) -> Result<SearchOutcome, String> {
    let mut engine = SearchEngine::new();
    search_position_fen_with(&mut engine, fen_str, limits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_forced_mate_in_one_and_tactical_capture() {
        // White plays Qh5xf7# (Scholar's mate)
        let fen = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4";
        let res = search_position_fen(
            fen,
            SearchLimits {
                max_depth: 4,
                time_limit_ms: Some(1000),
            },
        )
        .unwrap();
        assert_eq!(res.best_move_uci, "h5f7");
        assert!(matches!(res.white_eval, WhiteEvaluation::Mate(1)));
    }

    #[test]
    fn avoids_hanging_queen_in_quiescence() {
        // Black queen on d5 is attacked by knight on c3; black to move should save or trade cleanly
        let fen = "rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPPPPPP/R1BQKBNR b KQkq - 1 3";
        let res = search_position_fen(
            fen,
            SearchLimits {
                max_depth: 4,
                time_limit_ms: Some(1000),
            },
        )
        .unwrap();
        assert_ne!(res.best_move_uci, "d5a2");
        assert!(res.nodes > 50);
    }

    #[test]
    fn opening_book_and_nnue_evaluate_startpos() {
        let pos = Chess::default();
        let book_mv = lookup_opening_book(&pos);
        assert!(book_mv.is_some());
        let nnue_score = evaluate_nnue(&pos);
        assert!(nnue_score.abs() < 150);
    }

    #[test]
    fn incremental_nnue_accumulator_matches_full_recompute() {
        let fen = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 5";
        let pos: Chess = fen
            .parse::<Fen>()
            .unwrap()
            .into_position(CastlingMode::Standard)
            .unwrap();
        let acc = NnueAccumulator::from_pos(&pos);
        for mv in pos.legal_moves() {
            let mut next = pos.clone();
            next.play_unchecked(&mv);
            let inc = acc.after_move(&pos, &mv, &next);
            let full = NnueAccumulator::from_pos(&next);
            assert_eq!(inc.white, full.white);
            assert_eq!(inc.black, full.black);
        }
    }
}
