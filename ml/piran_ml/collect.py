from __future__ import annotations

import argparse
import io
import math
import shutil
from pathlib import Path
from typing import Literal

import chess
import chess.engine
import chess.pgn
import httpx

from .dataset import label_distribution, load_jsonl, save_jsonl
from .schema import DatasetSample, FeatureVector, MoveClass, PositionPhase

PIECE_VALUES: dict[chess.PieceType, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}


def find_stockfish_binary(explicit_path: str | None = None) -> str:
    if explicit_path:
        return explicit_path
    for candidate in ("stockfish", "/usr/games/stockfish", "/usr/bin/stockfish"):
        found = shutil.which(candidate) if "/" not in candidate else (candidate if Path(candidate).exists() else None)
        if found:
            return found
    raise FileNotFoundError("Stockfish binary not found. Install stockfish or pass --stockfish.")


def score_to_white_cp(score: chess.engine.PovScore) -> int:
    white_score = score.white()
    if white_score.is_mate():
        mate_moves = white_score.mate()
        if mate_moves is None:
            return 0
        return 10_000 - min(abs(mate_moves), 100) * 10 if mate_moves > 0 else -10_000 + min(abs(mate_moves), 100) * 10
    cp = white_score.score()
    return max(-10_000, min(10_000, cp if cp is not None else 0))


def expected_points_white(white_cp: int) -> float:
    return 1.0 / (1.0 + math.exp(-white_cp * 0.00368208))


def player_perspective_ep(ep_white: float, color: chess.Color) -> float:
    return ep_white if color == chess.WHITE else 1.0 - ep_white


def player_perspective_cp(white_cp: int, color: chess.Color) -> int:
    return white_cp if color == chess.WHITE else -white_cp


def material_stats(board: chess.Board) -> tuple[int, int, int, int]:
    balance_white = 0
    non_pawn_total = 0
    white_count = 0
    black_count = 0
    for sq in chess.SQUARES:
        piece = board.piece_at(sq)
        if piece is None:
            continue
        val = PIECE_VALUES[piece.piece_type]
        if piece.piece_type not in (chess.PAWN, chess.KING):
            non_pawn_total += val
        if piece.color == chess.WHITE:
            white_count += 1
            balance_white += val
        else:
            black_count += 1
            balance_white -= val
    return balance_white, non_pawn_total, white_count, black_count


def detect_phase(non_pawn_total: int, fullmove_number: int) -> PositionPhase:
    if non_pawn_total <= 24:
        return "endgame"
    if fullmove_number <= 10 and non_pawn_total >= 54:
        return "opening"
    return "middlegame"


def is_piece_sacrifice(
    board_after: chess.Board,
    move: chess.Move,
    moved_by: chess.Color,
    after_best_reply_uci: str | None,
) -> bool:
    """Detects whether `move` leaves a piece (>= minor) en prise or sacrificed."""
    piece = board_after.piece_at(move.to_square)
    if piece is None or piece.piece_type in (chess.PAWN, chess.KING):
        return False

    moved_val = PIECE_VALUES[piece.piece_type]
    opponent = not moved_by
    attackers = board_after.attackers(opponent, move.to_square)
    if not attackers:
        return False

    # Opponent's top engine reply captures the piece we just moved
    if after_best_reply_uci and len(after_best_reply_uci) >= 4:
        if after_best_reply_uci[2:4] == chess.square_name(move.to_square):
            return True

    # Undefended piece left on an attacked square, or attacked by a lesser-value piece
    defenders = board_after.attackers(moved_by, move.to_square)
    if not defenders:
        return True

    min_attacker_val = min(
        PIECE_VALUES[board_after.piece_at(sq).piece_type]
        for sq in attackers
        if board_after.piece_at(sq) is not None
    )
    return min_attacker_val < moved_val


def classify_distilled_move(
    is_best: bool,
    ep_loss: float,
    candidate_gap_cp: int | None,
    is_sacrifice: bool,
    eval_after_for_player_cp: int,
) -> MoveClass:
    # Brilliant: sacrifices a piece while remaining best/excellent and non-losing.
    if is_sacrifice and ep_loss <= 0.025 and eval_after_for_player_cp >= -50:
        return "brilliant"

    # Great: only good move (significant gap over 2nd best candidate).
    if is_best and candidate_gap_cp is not None and candidate_gap_cp >= 150:
        return "great"

    # Miss: missed a major tactical opportunity when a strong alternative existed.
    if not is_best and candidate_gap_cp is not None and candidate_gap_cp >= 200 and ep_loss >= 0.12:
        return "miss"

    if is_best or ep_loss <= 0.005:
        return "best"
    if ep_loss <= 0.02:
        return "excellent"
    if ep_loss <= 0.05:
        return "good"
    if ep_loss <= 0.10:
        return "inaccuracy"
    if ep_loss <= 0.20:
        return "mistake"
    return "blunder"


def fetch_chesscom_pgns(
    username: str,
    max_games: int = 20,
    reviewed_only: bool = False,
) -> list[tuple[str, str]]:
    clean = username.strip().lower()
    headers = {"User-Agent": "PiranChessMLCollector/0.1 (contact: piran-app)"}
    results: list[tuple[str, str]] = []

    with httpx.Client(headers=headers, timeout=20.0, trust_env=False) as client:
        arch_res = client.get(f"https://api.chess.com/pub/player/{clean}/games/archives")
        arch_res.raise_for_status()
        archives: list[str] = arch_res.json().get("archives", [])

        for arch_url in reversed(archives[-3:]):
            month_res = client.get(arch_url)
            if month_res.status_code != 200:
                continue
            for game in reversed(month_res.json().get("games", [])):
                if game.get("rules") != "chess":
                    continue
                if reviewed_only and game.get("accuracies") is None:
                    continue
                pgn_text = game.get("pgn")
                url = game.get("url", f"{clean}_{len(results)}")
                if pgn_text and pgn_text.strip():
                    game_id = url.rstrip("/").split("/")[-1]
                    results.append((f"chesscom_{game_id}", pgn_text))
                    if len(results) >= max_games:
                        return results
    return results


def label_pgn_with_stockfish(
    game_id: str,
    pgn_text: str,
    engine: chess.engine.SimpleEngine,
    depth: int = 12,
    multipv: int = 3,
    source: str = "stockfish_distill",
) -> list[DatasetSample]:
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        return []

    board = game.board()
    samples: list[DatasetSample] = []

    def analyze_board(b: chess.Board) -> tuple[int, list[tuple[str, int]], int]:
        if b.is_checkmate():
            cp = -10_000 if b.turn == chess.WHITE else 10_000
            return cp, [], 0
        if b.is_game_over():
            return 0, [], 0
        infos = engine.analyse(b, chess.engine.Limit(depth=depth), multipv=multipv)
        if not isinstance(infos, list):
            infos = [infos]
        lines: list[tuple[str, int]] = []
        used_depth = depth
        for info in infos:
            pv = info.get("pv")
            sc = info.get("score")
            if pv and sc is not None:
                lines.append((pv[0].uci(), score_to_white_cp(sc)))
            if "depth" in info:
                used_depth = int(info["depth"])
        top_cp = lines[0][1] if lines else 0
        return top_cp, lines, used_depth

    prev_cp, prev_lines, prev_depth = analyze_board(board)

    for ply_idx, move in enumerate(game.mainline_moves(), start=1):
        turn = board.turn
        move_number = board.fullmove_number
        fen_before = board.fen()
        mat_before_white, _, _, _ = material_stats(board)

        is_capture = board.is_capture(move)
        is_castle = board.is_castling(move)
        is_promotion = move.promotion is not None

        board.push(move)
        fen_after = board.fen()
        mat_after_white, non_pawn_total, w_cnt, b_cnt = material_stats(board)

        after_cp, after_lines, after_depth = analyze_board(board)

        cpl = max(0, player_perspective_cp(prev_cp, turn) - player_perspective_cp(after_cp, turn))
        ep_before = player_perspective_ep(expected_points_white(prev_cp), turn)
        ep_after = player_perspective_ep(expected_points_white(after_cp), turn)
        ep_loss = max(0.0, ep_before - ep_after)

        move_uci = move.uci()
        best_rank: int | None = None
        for rank_idx, (cand_uci, _) in enumerate(prev_lines, start=1):
            if cand_uci == move_uci:
                best_rank = rank_idx
                break
        is_best = best_rank == 1 or (bool(prev_lines) and prev_lines[0][0] == move_uci)

        gap_cp: int | None = None
        if len(prev_lines) >= 2:
            gap_cp = max(
                0,
                player_perspective_cp(prev_lines[0][1], turn)
                - player_perspective_cp(prev_lines[1][1], turn),
            )

        after_best_reply = after_lines[0][0] if after_lines else None
        sacrifice = is_piece_sacrifice(board, move, turn, after_best_reply)

        label = classify_distilled_move(
            is_best=is_best,
            ep_loss=ep_loss,
            candidate_gap_cp=gap_cp,
            is_sacrifice=sacrifice,
            eval_after_for_player_cp=player_perspective_cp(after_cp, turn),
        )

        player_color: Literal["white", "black"] = "white" if turn == chess.WHITE else "black"
        fv = FeatureVector(
            material_balance_white=mat_after_white,
            white_piece_count=w_cnt,
            black_piece_count=b_cnt,
            is_check=board.is_check(),
            is_checkmate=board.is_checkmate(),
            is_stalemate=board.is_stalemate(),
            position_phase=detect_phase(non_pawn_total, move_number),
            is_capture=is_capture,
            is_promotion=is_promotion,
            is_castle=is_castle,
            is_best_move=is_best,
            best_move_rank=best_rank,
            centipawn_loss=cpl,
            expected_points_loss=ep_loss,
            evaluation_before_white_cp=prev_cp,
            evaluation_after_white_cp=after_cp,
            search_depth=prev_depth,
            candidate_eval_gap_player_cp=gap_cp,
        )

        samples.append(
            DatasetSample(
                game_id=game_id,
                ply_index=ply_idx,
                player_color=player_color,
                fen_before=fen_before,
                move_uci=move_uci,
                fen_after=fen_after,
                features=fv,
                label=label,
                source=source,
            )
        )

        prev_cp = after_cp
        prev_lines = after_lines
        prev_depth = after_depth

    return samples


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Collect Chess.com games and auto-label moves using Stockfish distillation"
    )
    parser.add_argument("--username", required=True, help="Chess.com username to fetch games for")
    parser.add_argument("--max-games", type=int, default=15, help="Max games to fetch and label")
    parser.add_argument("--depth", type=int, default=12, help="Stockfish search depth per position")
    parser.add_argument("--reviewed-only", action="store_true", help="Only fetch Chess.com reviewed games")
    parser.add_argument("--stockfish", default=None, help="Path to Stockfish binary")
    parser.add_argument("--out", default="data/labeled_games.jsonl", help="Output JSONL dataset path")
    args = parser.parse_args()

    sf_path = find_stockfish_binary(args.stockfish)
    games = fetch_chesscom_pgns(
        args.username,
        max_games=args.max_games,
        reviewed_only=args.reviewed_only,
    )
    if not games:
        print(f"No games found for `{args.username}`.")
        return

    out_path = Path(args.out)
    existing = load_jsonl(out_path) if out_path.exists() else []
    collected: list[DatasetSample] = list(existing)

    with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
        for idx, (gid, pgn_text) in enumerate(games, start=1):
            print(f"[{idx}/{len(games)}] Labeling {gid}...")
            collected.extend(
                label_pgn_with_stockfish(gid, pgn_text, engine, depth=args.depth)
            )

    save_jsonl(collected, out_path)
    print(f"Saved {len(collected)} total samples to {out_path}")
    print("Label distribution:", label_distribution(collected))


if __name__ == "__main__":
    main()
