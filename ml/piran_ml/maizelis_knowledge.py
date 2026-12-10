"""Curated Ilya Maizelis chess knowledge: endgame theory, tactical motifs, and classical openings.

Generates Stockfish-verified NNUE evaluation positions and tactical move-review samples
covering Pawn Endgames (Opposition, Triangulation, Rule of the Square, Pawn Breakthrough),
Rook Endgames (Lucena, Philidor, Cut-off), Minor Piece & Queen Endgames, and Classic Sacrifices.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import chess
import chess.engine


@dataclass(frozen=True)
class MaizelisPosition:
    name: str
    category: str
    fen: str
    key_move_uci: str | None = None


MAIZELIS_POSITIONS: list[MaizelisPosition] = [
    # --- Pawn Endgames (Opposition, Key Squares, Square Rule, Breakthrough, Triangulation) ---
    MaizelisPosition("maizelis_direct_opposition_win", "pawn_endgame", "8/8/8/8/4k3/8/4P3/4K3 w - - 0 1", "e1d2"),
    MaizelisPosition("maizelis_direct_opposition_draw", "pawn_endgame", "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", "e6d6"),
    MaizelisPosition("maizelis_distant_opposition", "pawn_endgame", "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e1e2"),
    MaizelisPosition("maizelis_rule_of_square_catch", "pawn_endgame", "k7/8/8/p7/8/8/3K4/8 w - - 0 1", "d2c3"),
    MaizelisPosition("maizelis_rule_of_square_win", "pawn_endgame", "k7/8/8/8/p7/8/5K2/8 b - - 0 1", "a4a3"),
    MaizelisPosition("maizelis_triangulation", "pawn_endgame", "8/8/1p6/p1k5/P7/1K6/8/8 w - - 0 1", "b3c3"),
    MaizelisPosition("maizelis_outside_passed_pawn", "pawn_endgame", "8/5pp1/4k2p/8/P4P2/4K1P1/7P/8 w - - 0 1", "a4a5"),
    MaizelisPosition("maizelis_three_vs_three_breakthrough", "pawn_endgame", "8/ppp5/8/PPP5/8/8/6k1/6K1 w - - 0 1", "b5b6"),
    MaizelisPosition("maizelis_knight_pawn_stalemate_trap", "pawn_endgame", "7k/8/6KP/8/8/8/8/8 w - - 0 1", "h6h7"),
    MaizelisPosition("maizelis_reti_endgame_study", "pawn_endgame", "7K/8/k1P5/7p/8/8/8/8 w - - 0 1", "h8g7"),

    # --- Rook Endgames (Lucena, Philidor, King Cut-off, Rook Behind Pawn) ---
    MaizelisPosition("maizelis_lucena_bridge", "rook_endgame", "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", "c1c4"),
    MaizelisPosition("maizelis_philidor_defense", "rook_endgame", "4k3/8/4KP2/8/8/8/5r2/4R3 b - - 0 1", "f2f6"),
    MaizelisPosition("maizelis_philidor_3rd_rank", "rook_endgame", "8/8/3k4/8/4P3/3K4/r7/4R3 b - - 0 1", "a2a6"),
    MaizelisPosition("maizelis_rook_behind_pawn", "rook_endgame", "8/8/1k6/1P6/8/8/6K1/1R4r1 w - - 0 1", "g2f2"),
    MaizelisPosition("maizelis_rook_cutoff_file", "rook_endgame", "8/8/2k5/8/3P4/3K4/8/2R3r1 w - - 0 1", "c1c5"),

    # --- Minor Piece & Queen Endgames ---
    MaizelisPosition("maizelis_wrong_bishop_draw", "minor_endgame", "7k/8/6K1/7P/8/5B2/8/8 w - - 0 1", "f3d5"),
    MaizelisPosition("maizelis_opposite_bishops_fortress", "minor_endgame", "8/5k2/8/4P3/3B4/8/4K3/2b5 w - - 0 1", "d4c5"),
    MaizelisPosition("maizelis_queen_vs_bpawn_7th", "queen_endgame", "8/8/8/8/8/2K5/1p6/1k1Q4 w - - 0 1", "d1b3"),
    MaizelisPosition("maizelis_queen_vs_apawn_7th_draw", "queen_endgame", "8/8/8/8/8/2K5/p7/k2Q4 b - - 0 1", "a1b1"),

    # --- Classical Tactical & Sacrifice Motifs (Maizelis Primer) ---
    MaizelisPosition("maizelis_greek_gift_bxh7", "tactic_sacrifice", "r1bq1rk1/ppp2ppp/2n1pn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 7", "d3h7"),
    MaizelisPosition("maizelis_smothered_mate_motif", "tactic_sacrifice", "r4r1k/ppp2Npp/8/8/8/8/PPP2PPP/5RK1 w - - 0 1", "f7h6"),
    MaizelisPosition("maizelis_anastasia_mate", "tactic_sacrifice", "5rk1/4Nppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "e1e8"),
    MaizelisPosition("maizelis_back_rank_deflection", "tactic_sacrifice", "3r2k1/5ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 1", "d2d8"),
    MaizelisPosition("maizelis_boden_mate_motif", "tactic_sacrifice", "2kr4/ppp5/2n5/8/8/2B5/PPP5/2KR1B2 w - - 0 1", "f1a6"),
    MaizelisPosition("maizelis_queen_sac_deflection", "tactic_sacrifice", "r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1PN2/PPQ1BPPP/R1B2RK1 w - - 0 10", None),
]

MAIZELIS_OPENING_LINES: list[tuple[str, int]] = [
    # Classical Center & Development Principles taught in Maizelis
    ("e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4 c3d4 c5b4", 35),
    ("e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3 f8b4", 30),
    ("e2e4 e7e5 f1c4 g8f6 d2d3 c7c6 g1f3 d7d5", 25),
    ("d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8", 35),
    ("d2d4 d7d5 c2c4 d5c4 e2e3 e7e5 f1c4 e5d4 e3d4", 30),
    ("e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5", 30),
    ("e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 f1e2 e7e5", 35),
    ("e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 g1f3 g8f6", 30),
]


def generate_maizelis_training_data(
    stockfish_bin: Path,
    nnue_out_path: Path,
    depth: int = 14,
    rollout_plies: int = 6,
) -> dict[str, int]:
    """Evaluates Maizelis positions and their immediate tactical/endgame variations via Stockfish."""
    engine = chess.engine.SimpleEngine.popen_uci(str(stockfish_bin))
    seen_fens: set[str] = set()
    records: list[dict] = []

    try:
        for item in MAIZELIS_POSITIONS:
            base_board = chess.Board(item.fen)
            if not base_board.is_valid():
                continue
            queue: list[tuple[chess.Board, int]] = [(base_board, 0)]
            while queue:
                board, step = queue.pop(0)
                fen = board.fen()
                if fen in seen_fens or board.is_game_over():
                    continue
                seen_fens.add(fen)

                info = engine.analyse(board, chess.engine.Limit(depth=depth), multipv=3)
                if not info:
                    continue
                score_obj = info[0]["score"].white()
                if score_obj.is_mate():
                    mate_n = score_obj.mate() or 1
                    white_cp = 10000 if mate_n > 0 else -10000
                else:
                    white_cp = max(-10000, min(10000, int(score_obj.score(mate_score=10000))))

                records.append(
                    {
                        "fen": fen,
                        "white_cp": white_cp,
                        "source": "maizelis",
                        "category": item.category,
                        "name": item.name,
                        "depth": depth,
                    }
                )

                if step < rollout_plies:
                    # Expand top 2 engine lines + key move if legal
                    next_moves: list[chess.Move] = []
                    for pv_entry in info[:2]:
                        pv = pv_entry.get("pv") or []
                        if pv:
                            next_moves.append(pv[0])
                    if step == 0 and item.key_move_uci:
                        km = chess.Move.from_uci(item.key_move_uci)
                        if km in board.legal_moves and km not in next_moves:
                            next_moves.append(km)
                    for mv in next_moves:
                        nxt = board.copy()
                        nxt.push(mv)
                        queue.append((nxt, step + 1))
    finally:
        try:
            engine.quit()
        except Exception:
            pass

    nnue_out_path.parent.mkdir(parents=True, exist_ok=True)
    with nnue_out_path.open("w", encoding="utf-8") as f:
        for rec in records:
            f.write(json.dumps(rec) + "\n")

    return {"positions": len(records), "base_motifs": len(MAIZELIS_POSITIONS)}


if __name__ == "__main__":
    stats = generate_maizelis_training_data(
        Path("/usr/games/stockfish"),
        Path("data/maizelis_nnue_evals.jsonl"),
        depth=14,
        rollout_plies=5,
    )
    print(json.dumps(stats), flush=True)
