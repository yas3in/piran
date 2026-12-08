from __future__ import annotations

import argparse
import copy
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import joblib
import numpy as np
import torch
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from .dataset import label_distribution, load_jsonl, split_by_game
from .model_nn import PiranChessNetV2, count_parameters, encode_samples
from .schema import DatasetSample, FEATURE_SCHEMA_VERSION, MOVE_CLASSES

DEFAULT_ARTIFACT_VERSION = "2.0.0"


def _compute_class_weights(labels: np.ndarray, num_classes: int) -> torch.Tensor:
    counts = np.bincount(labels, minlength=num_classes).astype(np.float64)
    total = float(labels.shape[0])
    weights = np.ones((num_classes,), dtype=np.float32)
    present = counts > 0
    if np.any(present):
        n_present = float(np.sum(present))
        raw = np.sqrt(total / np.maximum(1.0, n_present * counts))
        weights[present] = np.clip(raw[present], 0.5, 6.0).astype(np.float32)
    return torch.from_numpy(weights)


def _train_neural_model(
    train_samples: list[DatasetSample],
    val_samples: list[DatasetSample],
    eval_samples: list[DatasetSample],
    out_dir: Path,
    seed: int,
    epochs: int,
    batch_size: int,
    lr: float,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any], Path]:
    torch.manual_seed(seed)
    np.random.seed(seed)
    torch.set_num_threads(max(1, min(4, os.cpu_count() or 4)))

    label_to_idx = {cls: i for i, cls in enumerate(MOVE_CLASSES)}

    tr_board, tr_move, tr_tab, tr_y = encode_samples(train_samples, label_to_idx)
    assert tr_y is not None

    feat_mean = tr_tab.mean(axis=0).astype(np.float32)
    feat_std = np.maximum(tr_tab.std(axis=0), 1e-6).astype(np.float32)
    tr_tab_norm = (tr_tab - feat_mean) / feat_std

    val_src = val_samples if val_samples else eval_samples
    va_board, va_move, va_tab, va_y = encode_samples(val_src, label_to_idx)
    assert va_y is not None
    va_tab_norm = (va_tab - feat_mean) / feat_std

    ev_board, ev_move, ev_tab, ev_y = encode_samples(eval_samples, label_to_idx)
    assert ev_y is not None
    ev_tab_norm = (ev_tab - feat_mean) / feat_std

    train_ds = TensorDataset(
        torch.from_numpy(tr_board),
        torch.from_numpy(tr_move),
        torch.from_numpy(tr_tab_norm),
        torch.from_numpy(tr_y),
    )
    train_loader = DataLoader(
        train_ds,
        batch_size=min(batch_size, max(1, len(train_ds))),
        shuffle=True,
    )

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = PiranChessNetV2(num_classes=len(MOVE_CLASSES)).to(device)
    param_count = count_parameters(model)

    class_weights = _compute_class_weights(tr_y, len(MOVE_CLASSES)).to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    best_val_f1 = -1.0
    best_state = copy.deepcopy(model.state_dict())

    va_b_t = torch.from_numpy(va_board)
    va_m_t = torch.from_numpy(va_move)
    va_x_t = torch.from_numpy(va_tab_norm)

    def predict_indices(b_t: torch.Tensor, m_t: torch.Tensor, x_t: torch.Tensor) -> np.ndarray:
        model.eval()
        preds: list[np.ndarray] = []
        with torch.no_grad():
            for start in range(0, b_t.shape[0], 1024):
                logits = model(
                    b_t[start : start + 1024].to(device),
                    m_t[start : start + 1024].to(device),
                    x_t[start : start + 1024].to(device),
                )
                preds.append(logits.argmax(dim=1).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0,), dtype=np.int64)

    for _epoch in range(epochs):
        model.train()
        for b_b, b_m, b_x, b_y in train_loader:
            optimizer.zero_grad(set_to_none=True)
            logits = model(b_b.to(device), b_m.to(device), b_x.to(device))
            loss = criterion(logits, b_y.to(device))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
        scheduler.step()

        val_pred_idx = predict_indices(va_b_t, va_m_t, va_x_t)
        val_f1 = float(f1_score(va_y, val_pred_idx, average="macro", zero_division=0))
        if val_f1 >= best_val_f1:
            best_val_f1 = val_f1
            best_state = copy.deepcopy(model.state_dict())

    model.load_state_dict(best_state)
    ev_pred_idx = predict_indices(
        torch.from_numpy(ev_board),
        torch.from_numpy(ev_move),
        torch.from_numpy(ev_tab_norm),
    )

    idx_to_label = np.array(MOVE_CLASSES)
    y_eval_labels = idx_to_label[ev_y]
    y_pred_labels = idx_to_label[ev_pred_idx]

    model_path = out_dir / "model.pt"
    torch.save(
        {
            "architecture": "PiranChessNetV2",
            "state_dict": {k: v.cpu() for k, v in best_state.items()},
            "classes": list(MOVE_CLASSES),
            "feat_mean": feat_mean,
            "feat_std": feat_std,
            "parameter_count": param_count,
        },
        model_path,
    )

    hyperparams = {
        "algorithm": "PiranChessNetV2 (Board CNN + Residual Fusion)",
        "parameter_count": param_count,
        "hidden_dim": 608,
        "residual_blocks": 3,
        "board_channels": 17,
        "epochs": epochs,
        "batch_size": batch_size,
        "learning_rate": lr,
        "best_val_macro_f1": round(best_val_f1, 4),
        "device": str(device),
        "random_state": seed,
    }
    return y_eval_labels, y_pred_labels, hyperparams, model_path


def _train_gbdt_model(
    train_samples: list[DatasetSample],
    eval_samples: list[DatasetSample],
    out_dir: Path,
    seed: int,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any], Path]:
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

    node_count = int(sum(p.nodes.shape[0] for it in model._predictors for p in it))
    model_path = out_dir / "model.joblib"
    joblib.dump(model, model_path)

    hyperparams = {
        "algorithm": "HistGradientBoostingClassifier",
        "parameter_count": node_count,
        "max_iter": 150,
        "learning_rate": 0.08,
        "max_depth": 6,
        "class_weight": "balanced",
        "random_state": seed,
    }
    return y_eval, y_pred, hyperparams, model_path


def train_and_evaluate(
    samples: list[DatasetSample],
    artifact_dir: str | Path,
    version: str = DEFAULT_ARTIFACT_VERSION,
    dataset_version: str = "v2",
    seed: int = 42,
    model_type: Literal["nn", "gbdt"] = "nn",
    epochs: int = 18,
    batch_size: int = 512,
    lr: float = 8e-4,
) -> dict[str, Any]:
    if len(samples) < 10:
        raise ValueError("At least 10 labeled samples are required to train")

    train_samples, val_samples, test_samples = split_by_game(samples, seed=seed)
    eval_samples = test_samples if test_samples else (val_samples if val_samples else train_samples)

    out_dir = Path(artifact_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    if model_type == "nn":
        y_eval, y_pred, hyperparams, _model_path = _train_neural_model(
            train_samples=train_samples,
            val_samples=val_samples,
            eval_samples=eval_samples,
            out_dir=out_dir,
            seed=seed,
            epochs=epochs,
            batch_size=batch_size,
            lr=lr,
        )
        model_id = "piran-chessnet-v2"
    else:
        y_eval, y_pred, hyperparams, _model_path = _train_gbdt_model(
            train_samples=train_samples,
            eval_samples=eval_samples,
            out_dir=out_dir,
            seed=seed,
        )
        model_id = "piran-gbdt-classifier"

    present_labels = sorted(set(y_eval.tolist()) | set(y_pred.tolist()))
    macro_f1 = float(f1_score(y_eval, y_pred, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(y_eval, y_pred, average="weighted", zero_division=0))
    per_class = classification_report(
        y_eval, y_pred, labels=present_labels, output_dict=True, zero_division=0
    )
    cm = confusion_matrix(y_eval, y_pred, labels=present_labels).tolist()
    exact_accuracy = float(np.mean(y_eval == y_pred))
    estimated_review_elo = int(round(1000 + (exact_accuracy * 0.6 + macro_f1 * 0.4) * 1600))

    metadata: dict[str, Any] = {
        "model_id": model_id,
        "version": version,
        "dataset_version": dataset_version,
        "feature_schema_version": FEATURE_SCHEMA_VERSION if model_type == "nn" else "v1",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "supported_classes": list(MOVE_CLASSES),
        "hyperparameters": hyperparams,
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
    metadata_path = out_dir / "metadata.json"
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Piran move classification model")
    parser.add_argument("--dataset", required=True, help="Path to labeled JSONL dataset")
    parser.add_argument("--out", default="artifacts/current", help="Output artifact directory")
    parser.add_argument("--version", default=DEFAULT_ARTIFACT_VERSION, help="Model version")
    parser.add_argument("--dataset-version", default="v2", help="Dataset version")
    parser.add_argument("--model-type", choices=("nn", "gbdt"), default="nn", help="Model architecture")
    parser.add_argument("--epochs", type=int, default=18, help="Training epochs for neural network")
    parser.add_argument("--batch-size", type=int, default=512, help="Mini-batch size")
    parser.add_argument("--lr", type=float, default=8e-4, help="AdamW learning rate")
    args = parser.parse_args()

    samples = load_jsonl(args.dataset)
    meta = train_and_evaluate(
        samples,
        artifact_dir=args.out,
        version=args.version,
        dataset_version=args.dataset_version,
        model_type=args.model_type,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
    )
    print(json.dumps(meta["metrics"], indent=2))


if __name__ == "__main__":
    main()
