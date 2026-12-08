from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import math
import random
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import chess
import chess.engine
import chess.pgn
import httpx

from .dataset import append_jsonl, deduplicate_samples, label_distribution, load_jsonl
from .schema import DatasetSample, FeatureVector, MoveClass, PositionPhase

CHESSCOM_HEADERS = {"User-Agent": "PiranChessMLCollector/0.1 (contact: piran-app)"}
DEFAULT_LEADERBOARD_CATEGORIES: tuple[str, ...] = ("live_rapid",)
RATING_STATS_KEYS: tuple[str, ...] = (
    "chess_rapid",
    "chess_blitz",
    "chess_bullet",
    "chess_daily",
)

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
    board_before: chess.Board | None = None,
    eval_before_for_player_cp: int = 0,
    eval_after_for_player_cp: int = 0,
) -> bool:
    """Detects whether `move` is a genuine sound piece sacrifice (Chess.com V2 criteria)."""
    if eval_before_for_player_cp > 350 or eval_after_for_player_cp < -50:
        return False

    piece = board_after.piece_at(move.to_square)
    if piece is None or piece.piece_type in (chess.PAWN, chess.KING):
        return False

    moved_val = PIECE_VALUES[piece.piece_type]
    cap_piece = board_before.piece_at(move.to_square) if board_before is not None else None
    captured_val = PIECE_VALUES[cap_piece.piece_type] if cap_piece is not None else 0

    opponent = not moved_by
    attackers = board_after.attackers(opponent, move.to_square)
    if not attackers:
        return False

    min_attacker_val = min(
        PIECE_VALUES[board_after.piece_at(sq).piece_type]
        for sq in attackers
        if board_after.piece_at(sq) is not None
    )

    # Capturing material and only challenged by equal/higher piece (e.g. pawn-grab fork) is tactical Great, not sacrifice.
    if captured_val > 0 and min_attacker_val >= moved_val:
        return False

    net_risk = moved_val - captured_val
    if after_best_reply_uci and len(after_best_reply_uci) >= 4:
        if after_best_reply_uci[2:4] == chess.square_name(move.to_square):
            return net_risk >= 2

    defenders = board_after.attackers(moved_by, move.to_square)
    if not defenders:
        return net_risk >= 2

    return min_attacker_val < moved_val and net_risk >= 2


def classify_distilled_move(
    is_best: bool,
    ep_loss: float,
    candidate_gap_cp: int | None,
    is_sacrifice: bool,
    eval_after_for_player_cp: int,
    eval_before_for_player_cp: int = 0,
    ep_before: float | None = None,
    ep_line2: float | None = None,
) -> MoveClass:
    # Brilliant: sound genuine piece sacrifice when not already overwhelmingly winning.
    if (
        is_sacrifice
        and ep_loss <= 0.025
        and eval_before_for_player_cp <= 350
        and eval_after_for_player_cp >= -50
    ):
        return "brilliant"

    ep_gap = max(0.0, ep_before - ep_line2) if (ep_before is not None and ep_line2 is not None) else None

    # Great: only good move / critical turning point based on expected points gap.
    if is_best:
        if ep_gap is not None and ep_line2 is not None:
            if ep_gap >= 0.095 and ep_line2 < 0.88:
                return "great"
        elif candidate_gap_cp is not None and candidate_gap_cp >= 120:
            return "great"

    # Miss: failed to find a clear winning tactical opportunity.
    if not is_best:
        if ep_gap is not None and ep_before is not None:
            if ep_gap >= 0.14 and ep_loss >= 0.10 and ep_before >= 0.65:
                return "miss"
        elif candidate_gap_cp is not None and candidate_gap_cp >= 180 and ep_loss >= 0.10:
            return "miss"

    if is_best or ep_loss <= 0.005:
        return "best"
    if ep_loss <= 0.02:
        return "excellent"
    if ep_loss <= 0.05:
        return "good"
    if ep_loss <= 0.095:
        return "inaccuracy"
    if ep_loss <= 0.20:
        return "mistake"
    return "blunder"


def _get_json_with_retry(
    client: httpx.Client,
    url: str,
    max_retries: int = 3,
) -> dict[str, Any] | None:
    for attempt in range(max_retries):
        resp = client.get(url)
        if resp.status_code == 200:
            return resp.json()
        if resp.status_code == 404:
            return None
        if resp.status_code in (429, 500, 502, 503, 504) and attempt + 1 < max_retries:
            time.sleep(1.5 * (2**attempt))
            continue
        resp.raise_for_status()
    return None


def fetch_player_max_rating(
    client: httpx.Client,
    username: str,
) -> int | None:
    """Returns the player's highest current rating across standard Chess.com modes."""
    clean = username.strip().lower()
    stats = _get_json_with_retry(client, f"https://api.chess.com/pub/player/{clean}/stats")
    if not stats:
        return None
    best_rating: int | None = None
    for key in RATING_STATS_KEYS:
        entry = stats.get(key)
        if not isinstance(entry, dict):
            continue
        last = entry.get("last")
        if isinstance(last, dict) and isinstance(last.get("rating"), (int, float)):
            rating = int(last["rating"])
            if best_rating is None or rating > best_rating:
                best_rating = rating
    return best_rating


def _collect_filtered_usernames(
    raw_usernames: list[str],
    exclude: set[str],
    sample_limit: int | None = None,
    seed: int | None = None,
) -> list[str]:
    candidates = [
        u.strip()
        for u in raw_usernames
        if u and u.strip() and u.strip().lower() not in exclude
    ]
    if seed is not None:
        rng = random.Random(seed)
        rng.shuffle(candidates)
    if sample_limit is not None and sample_limit > 0:
        candidates = candidates[:sample_limit]
    return candidates


def fetch_chesscom_titled_usernames(
    titles: list[str] | tuple[str, ...] = ("FM", "IM", "CM", "NM"),
    sample_per_title: int = 80,
    exclude_usernames: set[str] | None = None,
    seed: int = 42,
) -> list[str]:
    excluded = {u.strip().lower() for u in (exclude_usernames or set()) if u.strip()}
    seen: set[str] = set()
    ordered: list[str] = []

    with httpx.Client(headers=CHESSCOM_HEADERS, timeout=20.0, trust_env=False) as client:
        for idx, title in enumerate(titles):
            data = _get_json_with_retry(
                client, f"https://api.chess.com/pub/titled/{title.strip().upper()}"
            )
            if not data or not isinstance(data.get("players"), list):
                continue
            picked = _collect_filtered_usernames(
                data["players"],
                excluded | seen,
                sample_limit=sample_per_title,
                seed=seed + idx,
            )
            for u in picked:
                seen.add(u.lower())
                ordered.append(u)
    return ordered


def fetch_chesscom_country_usernames(
    countries: list[str] | tuple[str, ...] = ("IR", "US", "DE", "IN", "GB"),
    sample_per_country: int = 120,
    exclude_usernames: set[str] | None = None,
    seed: int = 42,
) -> list[str]:
    excluded = {u.strip().lower() for u in (exclude_usernames or set()) if u.strip()}
    seen: set[str] = set()
    ordered: list[str] = []

    with httpx.Client(headers=CHESSCOM_HEADERS, timeout=20.0, trust_env=False) as client:
        for idx, iso in enumerate(countries):
            data = _get_json_with_retry(
                client, f"https://api.chess.com/pub/country/{iso.strip().upper()}/players"
            )
            if not data or not isinstance(data.get("players"), list):
                continue
            picked = _collect_filtered_usernames(
                data["players"],
                excluded | seen,
                sample_limit=sample_per_country,
                seed=seed + idx,
            )
            for u in picked:
                seen.add(u.lower())
                ordered.append(u)
    return ordered


def _interleave_sources(
    pools: list[tuple[str, list[str]]],
) -> list[tuple[str, str]]:
    """Round-robin interleaves candidate lists across distinct sources without duplicates."""
    seen: set[str] = set()
    merged: list[tuple[str, str]] = []
    iterators = [(tag, iter(users)) for tag, users in pools if users]
    while iterators:
        next_round: list[tuple[str, Any]] = []
        for tag, it in iterators:
            try:
                user = next(it)
            except StopIteration:
                continue
            norm = user.strip().lower()
            if norm and norm not in seen:
                seen.add(norm)
                merged.append((tag, user))
            next_round.append((tag, it))
        iterators = next_round
    return merged


def fetch_chesscom_leaderboard_usernames(
    categories: list[str] | tuple[str, ...] = DEFAULT_LEADERBOARD_CATEGORIES,
    limit: int | None = None,
    exclude_usernames: set[str] | None = None,
) -> list[str]:
    """Fetches unique Chess.com usernames ordered by leaderboard rank."""
    excluded = {u.strip().lower() for u in (exclude_usernames or set()) if u.strip()}
    seen: set[str] = set()
    ordered: list[str] = []

    with httpx.Client(headers=CHESSCOM_HEADERS, timeout=20.0, trust_env=False) as client:
        data = _get_json_with_retry(client, "https://api.chess.com/pub/leaderboards")
        if not data:
            return []

        for category in categories:
            entries = data.get(category, [])
            if not isinstance(entries, list):
                continue
            for entry in entries:
                username = str(entry.get("username", "")).strip()
                norm = username.lower()
                if not norm or norm in excluded or norm in seen:
                    continue
                seen.add(norm)
                ordered.append(username)
                if limit is not None and len(ordered) >= limit:
                    return ordered
    return ordered


def load_trained_players(manifest_path: str | Path) -> dict[str, dict[str, Any]]:
    path = Path(manifest_path)
    if not path.exists():
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        return {str(u).strip().lower(): {"username": str(u)} for u in raw if str(u).strip()}
    if isinstance(raw, dict):
        return {
            str(k).strip().lower(): (v if isinstance(v, dict) else {"username": str(k)})
            for k, v in raw.items()
            if str(k).strip()
        }
    return {}


def save_trained_players(manifest_path: str | Path, players: dict[str, dict[str, Any]]) -> None:
    path = Path(manifest_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    ordered = dict(sorted(players.items()))
    path.write_text(json.dumps(ordered, indent=2, ensure_ascii=False), encoding="utf-8")


def fetch_chesscom_pgns(
    username: str,
    max_games: int = 20,
    reviewed_only: bool = False,
    existing_game_ids: set[str] | None = None,
    max_archives: int | None = 12,
) -> list[tuple[str, str]]:
    clean = username.strip().lower()
    known_ids = existing_game_ids or set()
    results: list[tuple[str, str]] = []
    batch_ids: set[str] = set()

    with httpx.Client(headers=CHESSCOM_HEADERS, timeout=20.0, trust_env=False) as client:
        arch_data = _get_json_with_retry(
            client, f"https://api.chess.com/pub/player/{clean}/games/archives"
        )
        if not arch_data:
            return results
        archives: list[str] = arch_data.get("archives", [])
        target_archives = list(reversed(archives))
        if max_archives is not None and max_archives > 0:
            target_archives = target_archives[:max_archives]

        for arch_url in target_archives:
            month_data = _get_json_with_retry(client, arch_url)
            if not month_data:
                continue
            for game in reversed(month_data.get("games", [])):
                if game.get("rules") != "chess":
                    continue
                if reviewed_only and game.get("accuracies") is None:
                    continue
                pgn_text = game.get("pgn")
                url = game.get("url", f"{clean}_{len(results)}")
                if pgn_text and pgn_text.strip():
                    raw_id = url.rstrip("/").split("/")[-1]
                    gid = f"chesscom_{raw_id}"
                    if gid in known_ids or gid in batch_ids:
                        continue
                    batch_ids.add(gid)
                    results.append((gid, pgn_text))
                    if len(results) >= max_games:
                        return results
            time.sleep(0.05)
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

        board_before = board.copy(stack=False)
        board.push(move)
        fen_after = board.fen()
        mat_after_white, non_pawn_total, w_cnt, b_cnt = material_stats(board)

        after_cp, after_lines, after_depth = analyze_board(board)

        eval_before_player = player_perspective_cp(prev_cp, turn)
        eval_after_player = player_perspective_cp(after_cp, turn)
        cpl = max(0, eval_before_player - eval_after_player)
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
        ep_line2: float | None = None
        if len(prev_lines) >= 2:
            gap_cp = max(
                0,
                player_perspective_cp(prev_lines[0][1], turn)
                - player_perspective_cp(prev_lines[1][1], turn),
            )
            ep_line2 = player_perspective_ep(expected_points_white(prev_lines[1][1]), turn)

        after_best_reply = after_lines[0][0] if after_lines else None
        sacrifice = is_piece_sacrifice(
            board,
            move,
            turn,
            after_best_reply,
            board_before=board_before,
            eval_before_for_player_cp=eval_before_player,
            eval_after_for_player_cp=eval_after_player,
        )

        label = classify_distilled_move(
            is_best=is_best,
            ep_loss=ep_loss,
            candidate_gap_cp=gap_cp,
            is_sacrifice=sacrifice,
            eval_after_for_player_cp=eval_after_player,
            eval_before_for_player_cp=eval_before_player,
            ep_before=ep_before,
            ep_line2=ep_line2,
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


def relabel_dataset_jsonl(jsonl_path: str | Path) -> dict[str, int]:
    """Re-applies calibrated Chess.com V2 distillation rules across an existing JSONL file."""
    src = Path(jsonl_path)
    tmp = src.with_suffix(".jsonl.relabel.tmp")
    dist: dict[str, int] = {}

    with src.open("r", encoding="utf-8") as fin, tmp.open("w", encoding="utf-8") as fout:
        for raw in fin:
            stripped = raw.strip()
            if not stripped:
                continue
            sample = DatasetSample.model_validate_json(stripped)
            fv = sample.features
            color = chess.WHITE if sample.player_color == "white" else chess.BLACK

            eval_before_player = player_perspective_cp(fv.evaluation_before_white_cp, color)
            eval_after_player = player_perspective_cp(fv.evaluation_after_white_cp, color)
            ep_before = player_perspective_ep(
                expected_points_white(fv.evaluation_before_white_cp), color
            )

            ep_line2: float | None = None
            if fv.candidate_eval_gap_player_cp is not None:
                best_player_cp = eval_before_player
                line2_player_cp = max(-10_000, min(10_000, best_player_cp - fv.candidate_eval_gap_player_cp))
                line2_white_cp = line2_player_cp if color == chess.WHITE else -line2_player_cp
                ep_line2 = player_perspective_ep(expected_points_white(line2_white_cp), color)

            is_sacrifice = False
            if eval_before_player <= 350 and eval_after_player >= -50:
                try:
                    board_before = chess.Board(sample.fen_before)
                    mv = chess.Move.from_uci(sample.move_uci)
                    if mv in board_before.legal_moves:
                        board_after = chess.Board(sample.fen_after)
                        is_sacrifice = is_piece_sacrifice(
                            board_after,
                            mv,
                            color,
                            after_best_reply_uci=None,
                            board_before=board_before,
                            eval_before_for_player_cp=eval_before_player,
                            eval_after_for_player_cp=eval_after_player,
                        )
                except Exception:
                    is_sacrifice = False

            new_label = classify_distilled_move(
                is_best=fv.is_best_move,
                ep_loss=fv.expected_points_loss,
                candidate_gap_cp=fv.candidate_eval_gap_player_cp,
                is_sacrifice=is_sacrifice,
                eval_after_for_player_cp=eval_after_player,
                eval_before_for_player_cp=eval_before_player,
                ep_before=ep_before,
                ep_line2=ep_line2,
            )
            sample.label = new_label
            fout.write(sample.model_dump_json() + "\n")
            dist[new_label] = dist.get(new_label, 0) + 1

    tmp.replace(src)
    return dict(sorted(dist.items()))


def _label_game_batch(
    args: tuple[str, int, list[tuple[str, str]]],
) -> list[DatasetSample]:
    sf_path, depth, batch = args
    batch_samples: list[DatasetSample] = []
    with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
        for gid, pgn_text in batch:
            batch_samples.extend(label_pgn_with_stockfish(gid, pgn_text, engine, depth=depth))
    return batch_samples


def label_games_parallel(
    games: list[tuple[str, str]],
    sf_path: str,
    depth: int,
    workers: int = 1,
) -> list[DatasetSample]:
    if not games:
        return []
    effective_workers = max(1, min(workers, len(games)))
    if effective_workers == 1:
        samples: list[DatasetSample] = []
        with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
            for idx, (gid, pgn_text) in enumerate(games, start=1):
                print(f"[{idx}/{len(games)}] Labeling {gid}...")
                samples.extend(label_pgn_with_stockfish(gid, pgn_text, engine, depth=depth))
        return samples

    chunks: list[list[tuple[str, str]]] = [[] for _ in range(effective_workers)]
    for i, item in enumerate(games):
        chunks[i % effective_workers].append(item)

    samples = []
    with concurrent.futures.ProcessPoolExecutor(max_workers=effective_workers) as pool:
        for batch_samples in pool.map(
            _label_game_batch, [(sf_path, depth, chunk) for chunk in chunks if chunk]
        ):
            samples.extend(batch_samples)
    return samples


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Collect Chess.com games and auto-label moves using Stockfish distillation"
    )
    parser.add_argument(
        "--username",
        nargs="*",
        default=[],
        help="Chess.com username(s) to fetch games for",
    )
    parser.add_argument(
        "--leaderboard",
        nargs="*",
        default=None,
        help="Chess.com leaderboard categories (e.g. live_rapid live_blitz)",
    )
    parser.add_argument(
        "--titled",
        nargs="*",
        default=None,
        help="Chess.com titled player pools (e.g. FM IM CM NM GM)",
    )
    parser.add_argument(
        "--countries",
        nargs="*",
        default=None,
        help="Chess.com country ISO codes to sample players from (e.g. IR US DE IN GB)",
    )
    parser.add_argument(
        "--min-elo",
        type=int,
        default=0,
        help="Minimum Chess.com rating required for sampled country players (0 for all)",
    )
    parser.add_argument(
        "--max-elo",
        type=int,
        default=0,
        help="Maximum Chess.com rating allowed for sampled country players (0 for unlimited)",
    )
    parser.add_argument(
        "--relabel-existing",
        action="store_true",
        help="Re-apply current calibrated labeling rules to existing --out JSONL before exiting/collecting",
    )
    parser.add_argument(
        "--sample-pool-size",
        type=int,
        default=80,
        help="Candidates sampled per titled/country category before filtering",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for sampling titled/country candidate pools",
    )
    parser.add_argument(
        "--max-players",
        type=int,
        default=30,
        help="Max new discovery players with games to process",
    )
    parser.add_argument("--max-games", type=int, default=15, help="Max new games per player")
    parser.add_argument(
        "--max-archives",
        type=int,
        default=12,
        help="Max recent monthly archives to scan per player (0 for all archives)",
    )
    parser.add_argument("--depth", type=int, default=12, help="Stockfish search depth per position")
    parser.add_argument("--workers", type=int, default=1, help="Parallel Stockfish worker count")
    parser.add_argument("--reviewed-only", action="store_true", help="Only fetch Chess.com reviewed games")
    parser.add_argument(
        "--skip-trained-players",
        action="store_true",
        default=True,
        help="Skip players already recorded in the trained-players manifest",
    )
    parser.add_argument(
        "--retrain-players",
        action="store_true",
        help="Allow re-processing players already recorded in the manifest (still skips duplicate game_ids)",
    )
    parser.add_argument(
        "--players-manifest",
        default=None,
        help="Path to trained players manifest JSON (defaults to trained_players.json beside --out)",
    )
    parser.add_argument("--stockfish", default=None, help="Path to Stockfish binary")
    parser.add_argument("--out", default="data/labeled_games.jsonl", help="Output JSONL dataset path")
    args = parser.parse_args()

    sf_path = find_stockfish_binary(args.stockfish)
    out_path = Path(args.out)
    manifest_path = (
        Path(args.players_manifest)
        if args.players_manifest
        else out_path.parent / "trained_players.json"
    )
    trained_players = load_trained_players(manifest_path)

    if args.relabel_existing and out_path.exists():
        print(f"Relabeling existing dataset {out_path} with Chess.com V2 rules...")
        relabel_dist = relabel_dataset_jsonl(out_path)
        print("Relabeled distribution:", relabel_dist)

    existing_game_ids: set[str] = set()
    dist_counts: dict[str, int] = {}
    total_samples_count = 0
    if out_path.exists():
        with out_path.open("r", encoding="utf-8") as fin:
            for raw in fin:
                stripped = raw.strip()
                if not stripped:
                    continue
                row = json.loads(stripped)
                existing_game_ids.add(str(row["game_id"]))
                lbl = str(row["label"])
                dist_counts[lbl] = dist_counts.get(lbl, 0) + 1
                total_samples_count += 1

    skip_players = args.skip_trained_players and not args.retrain_players
    max_archives = None if args.max_archives == 0 else args.max_archives

    def _is_already_trained_entry(entry: dict[str, Any]) -> bool:
        status = str(entry.get("status", ""))
        if entry.get("new_games_added", 0) > 0 or entry.get("seeded_from_history"):
            return True
        if status.startswith("below_min_elo_") or status.startswith("out_of_elo_range_"):
            # Re-evaluate previously out-of-range players if they fit the current [min_elo, max_elo] window.
            cached_rating = entry.get("max_rating")
            if cached_rating is None:
                return True
            if cached_rating >= args.min_elo and (args.max_elo == 0 or cached_rating <= args.max_elo):
                return False
            return True
        return status == "" and entry.get("checked_at") is not None

    excluded = (
        {k for k, v in trained_players.items() if _is_already_trained_entry(v)}
        if skip_players
        else set()
    )

    discovery_pools: list[tuple[str, list[str]]] = []
    if args.username:
        discovery_pools.append(("explicit", list(args.username)))
    if args.leaderboard is not None:
        categories = args.leaderboard if args.leaderboard else list(DEFAULT_LEADERBOARD_CATEGORIES)
        lb_users = fetch_chesscom_leaderboard_usernames(
            categories=categories,
            limit=None,
            exclude_usernames=excluded,
        )
        print(
            f"Fetched {len(lb_users)} candidate player(s) from leaderboard {categories}."
        )
        discovery_pools.append(("leaderboard", lb_users))
    if args.titled is not None:
        titles = args.titled if args.titled else ["FM", "CM", "NM", "IM"]
        titled_users = fetch_chesscom_titled_usernames(
            titles=titles,
            sample_per_title=args.sample_pool_size,
            exclude_usernames=excluded,
            seed=args.seed,
        )
        print(f"Sampled {len(titled_users)} titled candidate(s) from {titles}.")
        discovery_pools.append(("titled", titled_users))
    if args.countries is not None:
        reusable_low_elo = [
            str(v.get("username", k))
            for k, v in trained_players.items()
            if k not in excluded
            and (
                str(v.get("status", "")).startswith("below_min_elo_")
                or str(v.get("status", "")).startswith("out_of_elo_range_")
            )
        ]
        countries = args.countries if args.countries else ["IR", "US", "DE", "IN", "GB"]
        country_users = reusable_low_elo + fetch_chesscom_country_usernames(
            countries=countries,
            sample_per_country=args.sample_pool_size,
            exclude_usernames=excluded | {u.lower() for u in reusable_low_elo},
            seed=args.seed,
        )
        print(
            f"Sampled {len(country_users)} country candidate(s) from {countries} "
            f"(including {len(reusable_low_elo)} cached low-Elo candidates)."
        )
        discovery_pools.append(("country", country_users))

    targets = _interleave_sources(discovery_pools)
    if not targets:
        print("No target usernames provided or remaining after filtering already-trained players.")
        return

    is_discovery_mode = (
        args.leaderboard is not None
        or args.titled is not None
        or args.countries is not None
    )
    processed_with_games = 0

    with httpx.Client(headers=CHESSCOM_HEADERS, timeout=20.0, trust_env=False) as stats_client:
        for source_tag, raw_user in targets:
            norm_user = raw_user.strip().lower()
            if not norm_user:
                continue
            if skip_players and norm_user in excluded:
                continue
            if is_discovery_mode and processed_with_games >= args.max_players:
                break

            max_rating: int | None = None
            if (args.min_elo > 0 or args.max_elo > 0) and source_tag == "country":
                max_rating = fetch_player_max_rating(stats_client, raw_user)
                too_low = max_rating is None or (args.min_elo > 0 and max_rating < args.min_elo)
                too_high = max_rating is not None and args.max_elo > 0 and max_rating > args.max_elo
                if too_low or too_high:
                    trained_players[norm_user] = {
                        "username": raw_user,
                        "source": source_tag,
                        "status": f"out_of_elo_range_{args.min_elo}_{args.max_elo}",
                        "max_rating": max_rating,
                        "new_games_added": 0,
                        "checked_at": datetime.now(timezone.utc).isoformat(),
                    }
                    save_trained_players(manifest_path, trained_players)
                    continue

            games = fetch_chesscom_pgns(
                raw_user,
                max_games=args.max_games,
                reviewed_only=args.reviewed_only,
                existing_game_ids=existing_game_ids,
                max_archives=max_archives,
            )
            if not games:
                trained_players[norm_user] = {
                    "username": raw_user,
                    "source": source_tag,
                    "max_rating": max_rating,
                    "new_games_added": 0,
                    "checked_at": datetime.now(timezone.utc).isoformat(),
                }
                save_trained_players(manifest_path, trained_players)
                continue

            processed_with_games += 1
            elo_note = f", rating={max_rating}" if max_rating is not None else ""
            print(
                f"[{processed_with_games}/{args.max_players if is_discovery_mode else len(targets)}] "
                f"Labeling {len(games)} new games for '{raw_user}' ({source_tag}{elo_note}, "
                f"depth={args.depth}, workers={args.workers})..."
            )
            new_samples = label_games_parallel(
                games, sf_path=sf_path, depth=args.depth, workers=args.workers
            )
            new_samples = [
                s
                for s in deduplicate_samples(new_samples)
                if s.game_id not in existing_game_ids
            ]
            for gid, _ in games:
                existing_game_ids.add(gid)

            append_jsonl(new_samples, out_path)
            total_samples_count += len(new_samples)
            for s in new_samples:
                dist_counts[s.label] = dist_counts.get(s.label, 0) + 1

            trained_players[norm_user] = {
                "username": raw_user,
                "source": source_tag,
                "max_rating": max_rating,
                "new_games_added": len(games),
                "samples_added": len(new_samples),
                "checked_at": datetime.now(timezone.utc).isoformat(),
            }
            save_trained_players(manifest_path, trained_players)

    print(f"Saved {total_samples_count} total samples to {out_path}")
    print("Label distribution:", dict(sorted(dist_counts.items())))


if __name__ == "__main__":
    main()
