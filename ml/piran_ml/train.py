from __future__ import annotations

import argparse
import copy
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import joblib
import numpy as np
import torch
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from torch import nn
import torch.nn.functional as F

from .dataset import (
    audit_and_clean_jsonl,
    label_distribution,
    load_jsonl,
    split_by_game,
    split_game_id_sets,
)
from .model_nn import (
    BOARD_CHANNELS,
    MOVE_VECTOR_DIM,
    PiranChessNetV2,
    TABULAR_DIM,
    count_parameters,
    encode_fen_planes,
    encode_move_vector,
    encode_sacrifice_features,
    encode_samples,
)
from .schema import DatasetSample, FEATURE_SCHEMA_VERSION, FeatureVector, MOVE_CLASSES

DEFAULT_ARTIFACT_VERSION = "2.2.0"
ENGINE_FEATURE_START_IDX = 10


class FocalLoss(nn.Module):
    """Multi-class Focal Loss with optional class weights for rare move classes."""

    def __init__(
        self,
        weight: torch.Tensor | None = None,
        gamma: float = 2.0,
        label_smoothing: float = 0.02,
    ) -> None:
        super().__init__()
        self.weight = weight
        self.gamma = gamma
        self.label_smoothing = label_smoothing

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(
            logits,
            targets,
            weight=self.weight,
            reduction="none",
            label_smoothing=self.label_smoothing,
        )
        probs = F.softmax(logits, dim=1)
        pt = probs.gather(1, targets.unsqueeze(1)).squeeze(1).clamp(min=1e-6, max=1.0)
        focal_factor = (1.0 - pt).pow(self.gamma)
        return (focal_factor * ce).mean()


def _apply_feature_mode(tab: np.ndarray, feature_mode: Literal["hybrid", "position_only"]) -> np.ndarray:
    if feature_mode == "position_only" and tab.shape[1] > ENGINE_FEATURE_START_IDX:
        masked = tab.copy()
        masked[:, ENGINE_FEATURE_START_IDX:18] = 0.0
        return masked
    return tab


def _export_portable_artifacts(
    model: nn.Module,
    out_dir: Path,
    verbose: bool = False,
) -> dict[str, bool]:
    model.eval()
    cpu_model = copy.deepcopy(model).cpu().eval()
    b_ex = torch.zeros((1, BOARD_CHANNELS, 8, 8), dtype=torch.float32)
    m_ex = torch.zeros((1, MOVE_VECTOR_DIM), dtype=torch.float32)
    x_ex = torch.zeros((1, TABULAR_DIM), dtype=torch.float32)

    exported = {"torchscript": False, "onnx": False}
    try:
        traced = torch.jit.trace(cpu_model, (b_ex, m_ex, x_ex))
        traced.save(str(out_dir / "model.torchscript.pt"))
        exported["torchscript"] = True
    except Exception as exc:
        if verbose:
            print(f"TorchScript export skipped: {exc}", flush=True)

    try:
        import onnx  # noqa: F401

        torch.onnx.export(
            cpu_model,
            (b_ex, m_ex, x_ex),
            str(out_dir / "model.onnx"),
            input_names=["board_planes", "move_vec", "tabular_features"],
            output_names=["logits"],
            dynamic_axes={
                "board_planes": {0: "batch"},
                "move_vec": {0: "batch"},
                "tabular_features": {0: "batch"},
                "logits": {0: "batch"},
            },
            opset_version=17,
        )
        exported["onnx"] = True
    except Exception as exc:
        if verbose:
            print(f"ONNX export skipped (onnx package optional): {exc}", flush=True)
    return exported


def _compute_class_weights(labels: np.ndarray, num_classes: int) -> torch.Tensor:
    counts = np.bincount(labels, minlength=num_classes).astype(np.float64)
    total = float(labels.shape[0])
    weights = np.ones((num_classes,), dtype=np.float32)
    present = counts > 0
    if np.any(present):
        n_present = float(np.sum(present))
        raw = np.sqrt(total / np.maximum(1.0, n_present * counts))
        weights[present] = np.clip(raw[present], 0.5, 10.0).astype(np.float32)
    return torch.from_numpy(weights)


def _train_neural_from_arrays(
    tr_board: np.ndarray,
    tr_move: np.ndarray,
    tr_tab: np.ndarray,
    tr_y: np.ndarray,
    va_board: np.ndarray,
    va_move: np.ndarray,
    va_tab: np.ndarray,
    va_y: np.ndarray,
    ev_board: np.ndarray,
    ev_move: np.ndarray,
    ev_tab: np.ndarray,
    ev_y: np.ndarray,
    out_dir: Path,
    seed: int,
    epochs: int,
    batch_size: int,
    lr: float,
    loss_mode: Literal["focal", "ce"] = "focal",
    focal_gamma: float = 2.0,
    feature_mode: Literal["hybrid", "position_only"] = "hybrid",
    minority_target: int = 0,
    verbose: bool = True,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any], Path]:
    torch.manual_seed(seed)
    np.random.seed(seed)
    torch.set_num_threads(max(1, min(4, os.cpu_count() or 4)))

    tr_tab = _apply_feature_mode(tr_tab, feature_mode)
    va_tab = _apply_feature_mode(va_tab, feature_mode)
    ev_tab = _apply_feature_mode(ev_tab, feature_mode)

    feat_mean = tr_tab.mean(axis=0).astype(np.float32)
    raw_std = tr_tab.std(axis=0)
    # Never divide near-constant features (e.g. search_depth) by 1e-6: unseen depths would explode at inference.
    feat_std = np.where(raw_std < 1e-3, 1.0, raw_std).astype(np.float32)
    tr_tab_norm = (tr_tab - feat_mean) / feat_std
    va_tab_norm = (va_tab - feat_mean) / feat_std
    ev_tab_norm = (ev_tab - feat_mean) / feat_std

    rng = np.random.default_rng(seed)
    if minority_target > 0 and tr_y.size > 0:
        extra_indices: list[np.ndarray] = []
        for cls_idx in range(len(MOVE_CLASSES)):
            cls_pos = np.where(tr_y == cls_idx)[0]
            if 0 < cls_pos.size < minority_target:
                need = min(minority_target - cls_pos.size, cls_pos.size * 8)
                extra_indices.append(rng.choice(cls_pos, size=need, replace=True))
        if extra_indices:
            all_idx = np.concatenate([np.arange(tr_y.shape[0]), *extra_indices], axis=0)
            tr_board = tr_board[all_idx]
            tr_move = tr_move[all_idx]
            tr_tab_norm = tr_tab_norm[all_idx]
            tr_y = tr_y[all_idx]

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = PiranChessNetV2(num_classes=len(MOVE_CLASSES)).to(device)
    param_count = count_parameters(model)

    class_weights = _compute_class_weights(tr_y, len(MOVE_CLASSES)).to(device)
    criterion: nn.Module = (
        FocalLoss(weight=class_weights, gamma=focal_gamma, label_smoothing=0.02)
        if loss_mode == "focal"
        else nn.CrossEntropyLoss(weight=class_weights)
    )
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    best_val_f1 = -1.0
    best_state = copy.deepcopy(model.state_dict())
    n_train = tr_y.shape[0]
    eff_batch = min(batch_size, max(1, n_train))

    def predict_indices(
        b_arr: np.ndarray, m_arr: np.ndarray, x_arr: np.ndarray
    ) -> np.ndarray:
        model.eval()
        preds: list[np.ndarray] = []
        with torch.no_grad():
            for start in range(0, b_arr.shape[0], 1024):
                b_t = torch.from_numpy(b_arr[start : start + 1024]).to(
                    device=device, dtype=torch.float32
                )
                m_t = torch.from_numpy(m_arr[start : start + 1024]).to(
                    device=device, dtype=torch.float32
                )
                x_t = torch.from_numpy(x_arr[start : start + 1024]).to(
                    device=device, dtype=torch.float32
                )
                logits = model(b_t, m_t, x_t)
                preds.append(logits.argmax(dim=1).cpu().numpy())
        return np.concatenate(preds, axis=0) if preds else np.empty((0,), dtype=np.int64)

    for epoch in range(1, epochs + 1):
        t0 = time.monotonic()
        model.train()
        perm = rng.permutation(n_train)
        total_loss = 0.0
        steps = 0
        for start in range(0, n_train, eff_batch):
            idx = perm[start : start + eff_batch]
            b_t = torch.from_numpy(tr_board[idx]).to(device=device, dtype=torch.float32)
            m_t = torch.from_numpy(tr_move[idx]).to(device=device, dtype=torch.float32)
            x_t = torch.from_numpy(tr_tab_norm[idx]).to(device=device, dtype=torch.float32)
            y_t = torch.from_numpy(tr_y[idx]).to(device=device)

            optimizer.zero_grad(set_to_none=True)
            logits = model(b_t, m_t, x_t)
            loss = criterion(logits, y_t)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            total_loss += float(loss.item())
            steps += 1

        scheduler.step()
        val_pred_idx = predict_indices(va_board, va_move, va_tab_norm)
        val_f1 = float(f1_score(va_y, val_pred_idx, average="macro", zero_division=0))
        val_acc = float(np.mean(va_y == val_pred_idx)) if va_y.size > 0 else 0.0
        if val_f1 >= best_val_f1:
            best_val_f1 = val_f1
            best_state = copy.deepcopy(model.state_dict())

        if verbose:
            elapsed = time.monotonic() - t0
            print(
                f"Epoch {epoch:02d}/{epochs:02d} | loss={total_loss / max(1, steps):.4f} "
                f"| val_acc={val_acc:.4f} | val_macro_f1={val_f1:.4f} ({elapsed:.1f}s)",
                flush=True,
            )

    model.load_state_dict(best_state)
    ev_pred_idx = predict_indices(ev_board, ev_move, ev_tab_norm)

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
            "feature_mode": feature_mode,
        },
        model_path,
    )
    exported = _export_portable_artifacts(model, out_dir, verbose=verbose)

    hyperparams = {
        "algorithm": "PiranChessNetV2 (Board CNN + Residual Fusion)",
        "parameter_count": param_count,
        "hidden_dim": 608,
        "residual_blocks": 3,
        "board_channels": BOARD_CHANNELS,
        "epochs": epochs,
        "batch_size": batch_size,
        "learning_rate": lr,
        "loss": loss_mode,
        "focal_gamma": focal_gamma if loss_mode == "focal" else 0.0,
        "feature_mode": feature_mode,
        "torchscript_exported": exported["torchscript"],
        "onnx_exported": exported["onnx"],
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


def _finalize_metadata(
    y_eval: np.ndarray,
    y_pred: np.ndarray,
    hyperparams: dict[str, Any],
    model_id: str,
    version: str,
    dataset_version: str,
    feature_schema_version: str,
    sample_counts: dict[str, int],
    dist: dict[str, int],
    out_dir: Path,
) -> dict[str, Any]:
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
        "feature_schema_version": feature_schema_version,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "supported_classes": list(MOVE_CLASSES),
        "hyperparameters": hyperparams,
        "sample_counts": sample_counts,
        "label_distribution": dist,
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
    loss_mode: Literal["focal", "ce"] = "focal",
    focal_gamma: float = 2.0,
    feature_mode: Literal["hybrid", "position_only"] = "hybrid",
    minority_target: int = 3000,
) -> dict[str, Any]:
    if len(samples) < 10:
        raise ValueError("At least 10 labeled samples are required to train")

    train_samples, val_samples, test_samples = split_by_game(samples, seed=seed)
    eval_samples = test_samples if test_samples else (val_samples if val_samples else train_samples)

    out_dir = Path(artifact_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    if model_type == "nn":
        label_to_idx = {cls: i for i, cls in enumerate(MOVE_CLASSES)}
        tr_b, tr_m, tr_x, tr_y = encode_samples(train_samples, label_to_idx)
        val_src = val_samples if val_samples else eval_samples
        va_b, va_m, va_x, va_y = encode_samples(val_src, label_to_idx)
        ev_b, ev_m, ev_x, ev_y = encode_samples(eval_samples, label_to_idx)
        assert tr_y is not None and va_y is not None and ev_y is not None
        y_eval, y_pred, hyperparams, _ = _train_neural_from_arrays(
            tr_b, tr_m, tr_x, tr_y,
            va_b, va_m, va_x, va_y,
            ev_b, ev_m, ev_x, ev_y,
            out_dir=out_dir,
            seed=seed,
            epochs=epochs,
            batch_size=batch_size,
            lr=lr,
            loss_mode=loss_mode,
            focal_gamma=focal_gamma,
            feature_mode=feature_mode,
            verbose=False,
        )
        model_id = "piran-chessnet-v2"
    else:
        y_eval, y_pred, hyperparams, _ = _train_gbdt_model(
            train_samples=train_samples,
            eval_samples=eval_samples,
            out_dir=out_dir,
            seed=seed,
        )
        model_id = "piran-gbdt-classifier"

    return _finalize_metadata(
        y_eval=y_eval,
        y_pred=y_pred,
        hyperparams=hyperparams,
        model_id=model_id,
        version=version,
        dataset_version=dataset_version,
        feature_schema_version=FEATURE_SCHEMA_VERSION if model_type == "nn" else "v1",
        sample_counts={
            "total": len(samples),
            "train": len(train_samples),
            "val": len(val_samples),
            "test": len(test_samples),
        },
        dist=label_distribution(samples),
        out_dir=out_dir,
    )


def train_nn_streaming(
    dataset_path: str | Path,
    artifact_dir: str | Path,
    version: str = DEFAULT_ARTIFACT_VERSION,
    dataset_version: str = "v2",
    seed: int = 42,
    epochs: int = 18,
    batch_size: int = 512,
    lr: float = 8e-4,
    loss_mode: Literal["focal", "ce"] = "focal",
    focal_gamma: float = 2.0,
    feature_mode: Literal["hybrid", "position_only"] = "hybrid",
    minority_target: int = 3000,
) -> dict[str, Any]:
    """Two-pass streaming JSONL loader keeping RAM < 300 MB for large datasets."""
    path = Path(dataset_path)
    seen: set[tuple[str, int]] = set()
    game_ids_set: set[str] = set()
    dist: dict[str, int] = {}

    with path.open("r", encoding="utf-8") as f:
        for raw in f:
            stripped = raw.strip()
            if not stripped:
                continue
            obj = json.loads(stripped)
            key = (obj["game_id"], int(obj["ply_index"]))
            if key in seen:
                continue
            seen.add(key)
            game_ids_set.add(obj["game_id"])
            lbl = obj["label"]
            dist[lbl] = dist.get(lbl, 0) + 1

    if len(seen) < 10:
        raise ValueError("At least 10 labeled samples are required to train")

    train_ids, val_ids, test_ids = split_game_id_sets(game_ids_set, seed=seed)

    split_counts = [0, 0, 0]  # train, val, test
    seen.clear()
    with path.open("r", encoding="utf-8") as f:
        for raw in f:
            stripped = raw.strip()
            if not stripped:
                continue
            obj = json.loads(stripped)
            key = (obj["game_id"], int(obj["ply_index"]))
            if key in seen:
                continue
            seen.add(key)
            gid = obj["game_id"]
            if gid in train_ids:
                split_counts[0] += 1
            elif gid in val_ids:
                split_counts[1] += 1
            elif gid in test_ids:
                split_counts[2] += 1

    tr_n, va_n, te_n = split_counts
    tr_b = np.empty((tr_n, BOARD_CHANNELS, 8, 8), dtype=np.uint8)
    tr_m = np.empty((tr_n, MOVE_VECTOR_DIM), dtype=np.uint8)
    tr_x = np.empty((tr_n, TABULAR_DIM), dtype=np.float32)
    tr_y = np.empty((tr_n,), dtype=np.int64)

    va_b = np.empty((va_n, BOARD_CHANNELS, 8, 8), dtype=np.uint8)
    va_m = np.empty((va_n, MOVE_VECTOR_DIM), dtype=np.uint8)
    va_x = np.empty((va_n, TABULAR_DIM), dtype=np.float32)
    va_y = np.empty((va_n,), dtype=np.int64)

    te_b = np.empty((te_n, BOARD_CHANNELS, 8, 8), dtype=np.uint8)
    te_m = np.empty((te_n, MOVE_VECTOR_DIM), dtype=np.uint8)
    te_x = np.empty((te_n, TABULAR_DIM), dtype=np.float32)
    te_y = np.empty((te_n,), dtype=np.int64)

    label_to_idx = {cls: i for i, cls in enumerate(MOVE_CLASSES)}
    seen.clear()
    pos = [0, 0, 0]
    with path.open("r", encoding="utf-8") as f:
        for raw in f:
            stripped = raw.strip()
            if not stripped:
                continue
            obj = json.loads(stripped)
            key = (obj["game_id"], int(obj["ply_index"]))
            if key in seen:
                continue
            seen.add(key)
            gid = obj["game_id"]
            b = encode_fen_planes(obj.get("fen_before")).astype(np.uint8)
            m = encode_move_vector(obj.get("move_uci")).astype(np.uint8)
            sac_flag, sac_cp = encode_sacrifice_features(obj.get("fen_before"), obj.get("move_uci"))
            x = np.asarray(
                [*FeatureVector.dict_to_numeric_row(obj["features"]), sac_flag, sac_cp],
                dtype=np.float32,
            )
            y = label_to_idx[obj["label"]]
            if gid in train_ids:
                i = pos[0]
                tr_b[i], tr_m[i], tr_x[i], tr_y[i] = b, m, x, y
                pos[0] += 1
            elif gid in val_ids:
                i = pos[1]
                va_b[i], va_m[i], va_x[i], va_y[i] = b, m, x, y
                pos[1] += 1
            elif gid in test_ids:
                i = pos[2]
                te_b[i], te_m[i], te_x[i], te_y[i] = b, m, x, y
                pos[2] += 1

    total_n = len(seen)
    seen.clear()

    ev_b, ev_m, ev_x, ev_y = (te_b, te_m, te_x, te_y) if te_n > 0 else (
        (va_b, va_m, va_x, va_y) if va_n > 0 else (tr_b, tr_m, tr_x, tr_y)
    )
    v_b, v_m, v_x, v_y = (va_b, va_m, va_x, va_y) if va_n > 0 else (ev_b, ev_m, ev_x, ev_y)

    out_dir = Path(artifact_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    y_eval, y_pred, hyperparams, _ = _train_neural_from_arrays(
        tr_b, tr_m, tr_x, tr_y,
        v_b, v_m, v_x, v_y,
        ev_b, ev_m, ev_x, ev_y,
        out_dir=out_dir,
        seed=seed,
        epochs=epochs,
        batch_size=batch_size,
        lr=lr,
        loss_mode=loss_mode,
        focal_gamma=focal_gamma,
        feature_mode=feature_mode,
        minority_target=minority_target,
        verbose=True,
    )

    return _finalize_metadata(
        y_eval=y_eval,
        y_pred=y_pred,
        hyperparams=hyperparams,
        model_id="piran-chessnet-v2",
        version=version,
        dataset_version=dataset_version,
        feature_schema_version=FEATURE_SCHEMA_VERSION,
        sample_counts={"total": total_n, "train": tr_n, "val": va_n, "test": te_n},
        dist=dict(sorted(dist.items())),
        out_dir=out_dir,
    )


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
    parser.add_argument("--loss", choices=("focal", "ce"), default="focal", help="Loss function")
    parser.add_argument("--focal-gamma", type=float, default=2.0, help="Focal loss focusing gamma")
    parser.add_argument(
        "--feature-mode",
        choices=("hybrid", "position_only"),
        default="hybrid",
        help="Include engine features (hybrid) or mask them for leakage ablation (position_only)",
    )
    parser.add_argument(
        "--minority-target",
        type=int,
        default=3000,
        help="Oversample rare training classes (e.g. brilliant, miss) up to this target",
    )
    parser.add_argument(
        "--clean-dataset",
        action="store_true",
        help="Audit and fix legacy non-PV1 Best labels in-place before training",
    )
    args = parser.parse_args()

    if args.clean_dataset:
        cleaned_tmp = Path(args.dataset).with_suffix(".cleaned.jsonl")
        report = audit_and_clean_jsonl(args.dataset, dst_path=cleaned_tmp)
        cleaned_tmp.replace(Path(args.dataset))
        print(f"Dataset cleaned: {json.dumps(report)}", flush=True)

    if args.model_type == "nn":
        meta = train_nn_streaming(
            dataset_path=args.dataset,
            artifact_dir=args.out,
            version=args.version,
            dataset_version=args.dataset_version,
            epochs=args.epochs,
            batch_size=args.batch_size,
            lr=args.lr,
            loss_mode=args.loss,
            focal_gamma=args.focal_gamma,
            feature_mode=args.feature_mode,
            minority_target=args.minority_target,
        )
    else:
        samples = load_jsonl(args.dataset)
        meta = train_and_evaluate(
            samples,
            artifact_dir=args.out,
            version=args.version,
            dataset_version=args.dataset_version,
            model_type=args.model_type,
            loss_mode=args.loss,
            focal_gamma=args.focal_gamma,
            feature_mode=args.feature_mode,
            minority_target=args.minority_target,
        )
    print(json.dumps(meta["metrics"], indent=2))


if __name__ == "__main__":
    main()
