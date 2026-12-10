from __future__ import annotations

import json
import random
from collections import Counter
from pathlib import Path
from typing import Any

from .schema import DatasetSample


def load_jsonl(path: str | Path) -> list[DatasetSample]:
    samples: list[DatasetSample] = []
    with Path(path).open("r", encoding="utf-8") as f:
        for line_no, raw in enumerate(f, start=1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                samples.append(DatasetSample.model_validate_json(stripped))
            except Exception as exc:
                raise ValueError(f"Invalid dataset sample at line {line_no}: {exc}") from exc
    return deduplicate_samples(samples)


def save_jsonl(samples: list[DatasetSample], path: str | Path) -> None:
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        for sample in samples:
            f.write(sample.model_dump_json() + "\n")


def append_jsonl(samples: list[DatasetSample], path: str | Path) -> None:
    if not samples:
        return
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("a", encoding="utf-8") as f:
        for sample in samples:
            f.write(sample.model_dump_json() + "\n")


def deduplicate_samples(samples: list[DatasetSample]) -> list[DatasetSample]:
    seen: set[tuple[str, int]] = set()
    unique: list[DatasetSample] = []
    for sample in samples:
        key = (sample.game_id, sample.ply_index)
        if key not in seen:
            seen.add(key)
            unique.append(sample)
    return unique


def _relabel_non_pv1_best(ep_loss: float) -> str:
    if ep_loss <= 0.02:
        return "excellent"
    if ep_loss <= 0.05:
        return "good"
    if ep_loss <= 0.095:
        return "inaccuracy"
    if ep_loss <= 0.20:
        return "mistake"
    return "blunder"


def audit_and_clean_jsonl(
    src_path: str | Path,
    dst_path: str | Path | None = None,
    deduplicate_positions: bool = False,
) -> dict[str, Any]:
    """Audits a labeled JSONL dataset and optionally writes a cleaned copy.

    Fixes legacy `best` labels where `is_best_move` is False, drops malformed rows,
    deduplicates `(game_id, ply_index)` pairs, and optionally deduplicates
    repeated `(fen_before, move_uci)` pairs.
    """
    src = Path(src_path)
    seen_keys: set[tuple[str, int]] = set()
    seen_positions: set[tuple[str | None, str | None]] = set()
    games: set[str] = set()
    labels: Counter[str] = Counter()

    total_lines = 0
    invalid_rows = 0
    duplicate_keys = 0
    duplicate_positions = 0
    relabelled_non_pv1_best = 0
    kept_rows = 0

    tmp_out = Path(dst_path) if dst_path is not None else None
    out_fh = None
    if tmp_out is not None:
        tmp_out.parent.mkdir(parents=True, exist_ok=True)
        out_fh = tmp_out.open("w", encoding="utf-8")

    try:
        with src.open("r", encoding="utf-8") as f:
            for raw in f:
                stripped = raw.strip()
                if not stripped:
                    continue
                total_lines += 1
                try:
                    obj = json.loads(stripped)
                    game_id = str(obj["game_id"])
                    ply_index = int(obj["ply_index"])
                    features = obj["features"]
                    label = str(obj["label"])
                except Exception:
                    invalid_rows += 1
                    continue

                key = (game_id, ply_index)
                if key in seen_keys:
                    duplicate_keys += 1
                    continue
                seen_keys.add(key)

                pos_key = (obj.get("fen_before"), obj.get("move_uci"))
                if pos_key in seen_positions:
                    duplicate_positions += 1
                    if deduplicate_positions:
                        continue
                else:
                    seen_positions.add(pos_key)

                if label == "best" and not bool(features.get("is_best_move", False)):
                    ep_loss = float(features.get("expected_points_loss", 0.0))
                    label = _relabel_non_pv1_best(ep_loss)
                    obj["label"] = label
                    relabelled_non_pv1_best += 1

                games.add(game_id)
                labels[label] += 1
                kept_rows += 1
                if out_fh is not None:
                    out_fh.write(json.dumps(obj, ensure_ascii=False) + "\n")
    finally:
        if out_fh is not None:
            out_fh.close()

    return {
        "total_lines": total_lines,
        "kept_rows": kept_rows,
        "unique_games": len(games),
        "unique_fen_moves": len(seen_positions),
        "invalid_rows": invalid_rows,
        "duplicate_keys": duplicate_keys,
        "duplicate_positions": duplicate_positions,
        "relabelled_non_pv1_best": relabelled_non_pv1_best,
        "label_distribution": dict(sorted(labels.items())),
    }


def split_game_id_sets(
    game_ids_iterable: list[str] | set[str],
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[set[str], set[str], set[str]]:
    if not (0.0 < train_ratio < 1.0) or not (0.0 <= val_ratio < 1.0):
        raise ValueError("Invalid split ratios")
    if train_ratio + val_ratio >= 1.0:
        raise ValueError("train_ratio + val_ratio must be < 1.0")

    game_ids = sorted(set(game_ids_iterable))
    rng = random.Random(seed)
    rng.shuffle(game_ids)

    n_games = len(game_ids)
    n_train = max(1, int(n_games * train_ratio)) if n_games >= 3 else max(1, n_games - 2)
    n_val = max(1, int(n_games * val_ratio)) if n_games >= 3 else (1 if n_games >= 2 else 0)

    train_ids = set(game_ids[:n_train])
    val_ids = set(game_ids[n_train : n_train + n_val])
    test_ids = set(game_ids[n_train + n_val :])
    return train_ids, val_ids, test_ids


def split_by_game(
    samples: list[DatasetSample],
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[list[DatasetSample], list[DatasetSample], list[DatasetSample]]:
    """Splits samples strictly by `game_id` to prevent data leakage across plies."""
    train_ids, val_ids, test_ids = split_game_id_sets(
        [s.game_id for s in samples], train_ratio=train_ratio, val_ratio=val_ratio, seed=seed
    )
    train = [s for s in samples if s.game_id in train_ids]
    val = [s for s in samples if s.game_id in val_ids]
    test = [s for s in samples if s.game_id in test_ids]
    return train, val, test


def label_distribution(samples: list[DatasetSample]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for sample in samples:
        counts[sample.label] = counts.get(sample.label, 0) + 1
    return dict(sorted(counts.items()))
