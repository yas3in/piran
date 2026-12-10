"""Automated UCI Elo benchmark comparing piran_uci against calibrated Stockfish UCI_Elo levels."""

from __future__ import annotations

import argparse
import json
import math
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import chess
import chess.engine

BALANCED_OPENINGS: list[tuple[str, list[str]]] = [
    ("Startpos", []),
    ("Sicilian_Najdorf", ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3"]),
    ("Ruy_Lopez", ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6"]),
    ("Italian_Giuoco", ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "c2c3", "g8f6"]),
    ("French_Classical", ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "g8f6"]),
    ("Caro_Kann", ["e2e4", "c7c6", "d2d4", "d7d5", "b1c3", "d5e4", "c3e4"]),
    ("QGD", ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"]),
    ("Kings_Indian", ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7", "e2e4", "d7d6"]),
]


@dataclass
class LevelResult:
    stockfish_elo: int
    games: int
    wins: int
    draws: int
    losses: int
    score_pct: float
    elo_diff: float
    estimated_elo: float
    avg_plies: float
    avg_move_ms: float


def _elo_diff_from_score(score: float) -> float:
    clamped = max(0.01, min(0.99, score))
    return -400.0 * math.log10(1.0 / clamped - 1.0)


def play_single_game(
    piran: chess.engine.SimpleEngine,
    sf: chess.engine.SimpleEngine,
    opening_moves: list[str],
    piran_is_white: bool,
    movetime_s: float,
    max_plies: int = 180,
) -> tuple[float, int, float]:
    """Returns (piran_score in {0.0, 0.5, 1.0}, plies_played, avg_piran_move_ms)."""
    board = chess.Board()
    for uci in opening_moves:
        board.push_uci(uci)

    piran_times_ms: list[float] = []
    plies = 0
    limit = chess.engine.Limit(time=movetime_s)

    while not board.is_game_over(claim_draw=True) and plies < max_plies:
        piran_turn = (board.turn == chess.WHITE) == piran_is_white
        engine = piran if piran_turn else sf
        t0 = time.perf_counter()
        res = engine.play(board, limit)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        if piran_turn:
            piran_times_ms.append(dt_ms)
        if res.move is None:
            break
        board.push(res.move)
        plies += 1

    outcome = board.outcome(claim_draw=True)
    if outcome is None or outcome.winner is None:
        score = 0.5
    elif (outcome.winner == chess.WHITE) == piran_is_white:
        score = 1.0
    else:
        score = 0.0

    avg_ms = sum(piran_times_ms) / max(1, len(piran_times_ms))
    return score, plies, avg_ms


def benchmark_level(
    piran_bin: Path,
    stockfish_bin: Path,
    sf_elo: int,
    openings: list[tuple[str, list[str]]],
    movetime_s: float,
) -> LevelResult:
    piran = chess.engine.SimpleEngine.popen_uci(str(piran_bin))
    sf = chess.engine.SimpleEngine.popen_uci(str(stockfish_bin))
    sf.configure({"UCI_LimitStrength": True, "UCI_Elo": sf_elo, "Threads": 1, "Hash": 16})

    wins = draws = losses = 0
    total_plies = 0
    move_times: list[float] = []

    try:
        for _, moves in openings:
            for piran_is_white in (True, False):
                score, plies, avg_ms = play_single_game(
                    piran, sf, moves, piran_is_white, movetime_s=movetime_s
                )
                total_plies += plies
                move_times.append(avg_ms)
                if score == 1.0:
                    wins += 1
                elif score == 0.5:
                    draws += 1
                else:
                    losses += 1
    finally:
        piran.quit()
        sf.quit()

    games = wins + draws + losses
    score_pct = (wins + 0.5 * draws) / max(1, games)
    diff = _elo_diff_from_score(score_pct)
    return LevelResult(
        stockfish_elo=sf_elo,
        games=games,
        wins=wins,
        draws=draws,
        losses=losses,
        score_pct=round(score_pct * 100.0, 1),
        elo_diff=round(diff, 1),
        estimated_elo=round(sf_elo + diff, 1),
        avg_plies=round(total_plies / max(1, games), 1),
        avg_move_ms=round(sum(move_times) / max(1, len(move_times)), 1),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Elo benchmark for piran_uci vs Stockfish UCI_Elo")
    parser.add_argument("--piran-bin", default="../backend/target/release/piran_uci")
    parser.add_argument("--stockfish-bin", default="/usr/games/stockfish")
    parser.add_argument("--elos", default="1320,1500,1700,1900")
    parser.add_argument("--openings", type=int, default=4, help="Number of opening pairs (2 games each)")
    parser.add_argument("--movetime-ms", type=int, default=150)
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    piran_bin = Path(args.piran_bin)
    sf_bin = Path(args.stockfish_bin)
    elos = [int(x.strip()) for x in args.elos.split(",") if x.strip()]
    openings = BALANCED_OPENINGS[: max(1, min(len(BALANCED_OPENINGS), args.openings))]
    movetime_s = max(0.05, args.movetime_ms / 1000.0)

    results: list[LevelResult] = []
    for elo in elos:
        res = benchmark_level(piran_bin, sf_bin, elo, openings, movetime_s=movetime_s)
        results.append(res)
        print(
            f"vs SF {res.stockfish_elo}: W={res.wins} D={res.draws} L={res.losses} "
            f"({res.score_pct}%) -> Est Elo: {res.estimated_elo} (avg {res.avg_move_ms}ms)",
            flush=True,
        )

    est_elos = [r.estimated_elo for r in results]
    overall = round(sum(est_elos) / max(1, len(est_elos)), 1)
    summary = {"overall_estimated_elo": overall, "movetime_ms": args.movetime_ms, "levels": [asdict(r) for r in results]}
    print(f"Overall Estimated Elo: {overall}", flush=True)
    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
