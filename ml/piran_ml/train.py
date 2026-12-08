from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import classification_report, confusion_matrix, f1_score

from .dataset import label_distribution, load_jsonl, split_by_game
from .schema import DatasetSample, FEATURE_SCHEMA_VERSION, MOVE_CLASSES


def train_and_evaluate(
    samples: list[DatasetSample],
    artifact_dir: str | Path,
    version: str = "1.0.0",
    dataset_version: str = "v1",
    seed: int = 42,
) -> dict[str, Any]:
    if len(samples) < 10:
        raise ValueError("At least 10 labeled samples are required to train")

    train_samples, val_samples, test_samples = split_by_game(samples, seed=seed)
    eval_samples = test_samples if test_samples else (val_samples if val_samples else train_samples)

    x_train = np.array([s.features.to_numeric_row() for s in train_samples], dtype=np.float32)
    y_train = np.array([s.label for s in train_samples])

    x_eval = np.array([s.features.to_numeric_row() for s in eval_samples], dtype=np.float32)
    y_eval = np.array([s.label for s in eval_samples])

    model = HistGradientBoostingClassifier(
        max_iter=150,
        learning_rate=0.08,
        max_depth=6,
        class_weight="balanced",
        random_state=seed,
    )
    model.fit(x_train, y_train)

    y_pred = model.predict(x_eval)
    present_labels = sorted(set(y_eval.tolist()) | set(y_pred.tolist()))
    macro_f1 = float(f1_score(y_eval, y_pred, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(y_eval, y_pred, average="weighted", zero_division=0))
    per_class = classification_report(
        y_eval, y_pred, labels=present_labels, output_dict=True, zero_division=0
    )
    cm = confusion_matrix(y_eval, y_pred, labels=present_labels).tolist()
    exact_accuracy = float(np.mean(y_eval == y_pred))
    # Heuristic review-alignment Elo benchmark derived from Stockfish agreement & Macro F1
    estimated_review_elo = int(round(1000 + (exact_accuracy * 0.6 + macro_f1 * 0.4) * 1600))

    out_dir = Path(artifact_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    model_path = out_dir / "model.joblib"
    metadata_path = out_dir / "metadata.json"

    joblib.dump(model, model_path)

    metadata: dict[str, Any] = {
        "model_id": "piran-gbdt-classifier",
        "version": version,
        "dataset_version": dataset_version,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "supported_classes": list(MOVE_CLASSES),
        "hyperparameters": {
            "algorithm": "HistGradientBoostingClassifier",
            "max_iter": 150,
            "learning_rate": 0.08,
            "max_depth": 6,
            "class_weight": "balanced",
            "random_state": seed,
        },
        "sample_counts": {
            "total": len(samples),
            "train": len(train_samples),
            "val": len(val_samples),
            "test": len(test_samples),
        },
        "label_distribution": label_distribution(samples),
        "metrics": {
            "accuracy": exact_accuracy,
            "macro_f1": macro_f1,
            "weighted_f1": weighted_f1,
            "estimated_review_elo": estimated_review_elo,
            "per_class": per_class,
            "confusion_matrix_labels": present_labels,
            "confusion_matrix": cm,
        },
    }
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Piran move classification GBDT model")
    parser.add_argument("--dataset", required=True, help="Path to labeled JSONL dataset")
    parser.add_argument("--out", default="artifacts/current", help="Output artifact directory")
    parser.add_argument("--version", default="1.0.0", help="Model version")
    parser.add_argument("--dataset-version", default="v1", help="Dataset version")
    args = parser.parse_args()

    samples = load_jsonl(args.dataset)
    meta = train_and_evaluate(
        samples,
        artifact_dir=args.out,
        version=args.version,
        dataset_version=args.dataset_version,
    )
    print(json.dumps(meta["metrics"], indent=2))


if __name__ == "__main__":
    main()
