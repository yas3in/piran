"""Build a compact Opening & Defense Book from master PGNs and high-quality dataset plies."""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import chess

from piran_ml.maizelis_knowledge import MAIZELIS_OPENING_LINES

CURATED_OPENING_LINES: list[tuple[str, int]] = [
    # Sicilian Defense (Najdorf / Classical / Dragon / Sveshnikov / Taimanov)
    ("e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6", 40),
    ("e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5", 30),
    ("e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6", 25),
    ("e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6", 30),
    ("e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 e7e6 b1c3 d8c7", 25),
    # Ruy Lopez / Italian Game / Scotch / Petroff
    ("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7", 40),
    ("e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 f8e7", 30),
    ("e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3", 35),
    ("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8e7", 25),
    ("e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3 f8b4", 30),
    ("e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5", 30),
    # French & Caro-Kann Defenses
    ("e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7", 30),
    ("e2e4 e7e6 d2d4 d7d5 b1c3 f8b4 e4e5 c7c5 a2a3", 30),
    ("e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5", 35),
    ("e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6", 25),
    # Queen's Gambit Declined / Slav / Nimzo-Indian / King's Indian / Grunfeld / London
    ("d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3", 40),
    ("d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4", 30),
    ("d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8", 35),
    ("d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8", 35),
    ("d2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4", 30),
    ("d2d4 d7d5 c1f4 g8f6 e2e3 c7c5 c2c3 b8c6", 25),
    # English Opening & Catalan
    ("c2c4 e7e5 b1c3 g8f6 g2g3 d7d5 c4d5 f6d5", 25),
    ("d2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8", 30),
    *MAIZELIS_OPENING_LINES,
]


def normalize_fen_key(fen: str) -> str:
    """Keep board, turn, castling, and en-passant (4 fields) for transposition matching."""
    parts = fen.strip().split()
    return " ".join(parts[:4]) if len(parts) >= 4 else fen.strip()


def build_book(
    dataset_path: Path | None,
    out_path: Path,
    max_ply: int = 16,
    min_count: int = 3,
    max_positions: int = 12000,
) -> dict[str, int]:
    counts: dict[str, Counter[str]] = defaultdict(Counter)

    # 1. Seed curated classical master openings & defenses
    for line, weight in CURATED_OPENING_LINES:
        board = chess.Board()
        for uci in line.split():
            move = chess.Move.from_uci(uci)
            if move not in board.legal_moves:
                break
            key = normalize_fen_key(board.fen())
            counts[key][uci] += weight
            board.push(move)

    # 2. Extract high-quality opening moves from analyzed games dataset
    good_labels = {"best", "excellent", "great", "brilliant"}
    dataset_moves_added = 0
    if dataset_path is not None and dataset_path.exists():
        with dataset_path.open("r", encoding="utf-8") as f:
            for raw in f:
                s = raw.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    ply = int(obj["ply_index"])
                    if ply > max_ply:
                        continue
                    if obj.get("label") not in good_labels:
                        continue
                    ep_loss = float(obj["features"].get("expected_points_loss", 1.0))
                    if ep_loss > 0.025:
                        continue
                    fen = str(obj["fen_before"])
                    uci = str(obj["move_uci"])
                except Exception:
                    continue

                key = normalize_fen_key(fen)
                bonus = 2 if obj.get("label") == "best" else 1
                counts[key][uci] += bonus
                dataset_moves_added += 1

    # Filter & rank positions by total frequency
    filtered: list[tuple[int, str, list[list[object]]]] = []
    for key, move_counter in counts.items():
        top_moves = [
            [uci, int(w)]
            for uci, w in move_counter.most_common(4)
            if w >= min_count
        ]
        if top_moves:
            total_w = sum(int(item[1]) for item in top_moves)
            filtered.append((total_w, key, top_moves))

    filtered.sort(key=lambda item: item[0], reverse=True)
    selected = filtered[:max_positions]
    book = {key: moves for _, key, moves in selected}

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(book, separators=(",", ":")), encoding="utf-8")

    return {
        "positions": len(book),
        "dataset_moves_scanned": dataset_moves_added,
        "bytes": out_path.stat().st_size,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Piran Opening Book")
    parser.add_argument("--dataset", default="data/labeled_games.jsonl")
    parser.add_argument("--out", default="../backend/assets/opening_book.json")
    parser.add_argument("--max-ply", type=int, default=16)
    parser.add_argument("--min-count", type=int, default=3)
    args = parser.parse_args()

    stats = build_book(
        dataset_path=Path(args.dataset),
        out_path=Path(args.out),
        max_ply=args.max_ply,
        min_count=args.min_count,
    )
    print(f"Opening book built: {json.dumps(stats)}")


if __name__ == "__main__":
    main()
