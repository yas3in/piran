from __future__ import annotations

import json
import random
from pathlib import Path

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
