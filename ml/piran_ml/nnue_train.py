"""Train a lightweight 768->128->32->1 NNUE position evaluator and export quantized weights."""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
from torch import nn

PIECE_ORDER = {"P": 0, "N": 1, "B": 2, "R": 3, "Q": 4, "K": 5, "p": 6, "n": 7, "b": 8, "r": 9, "q": 10, "k": 11}
NUM_FEATURES = 768
HIDDEN1 = 128
HIDDEN2 = 32
QA = 255
QB = 64
SCALE = 400.0


def encode_nnue_indices(fen: str) -> tuple[list[int], bool] | None:
    """Returns active 768-dim indices from side-to-move perspective and `is_white_turn`."""
    parts = fen.strip().split()
    if len(parts) < 2:
        return None
    rows = parts[0].split("/")
    if len(rows) != 8:
        return None
    is_white = parts[1] == "w"

    indices: list[int] = []
    for fen_r, row_str in enumerate(rows):
        rank = 7 - fen_r
        file_idx = 0
        for ch in row_str:
            if "1" <= ch <= "8":
                file_idx += int(ch)
            elif ch in PIECE_ORDER and file_idx < 8:
                raw_type = PIECE_ORDER[ch]
                if is_white:
                    persp_type = raw_type
                    persp_sq = rank * 8 + file_idx
                else:
                    persp_type = (raw_type + 6) % 12
                    persp_sq = (7 - rank) * 8 + file_idx
                indices.append(persp_type * 64 + persp_sq)
                file_idx += 1
    return indices, is_white


class PiranNNUE(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.fc1 = nn.Linear(NUM_FEATURES, HIDDEN1)
        self.fc2 = nn.Linear(HIDDEN1, HIDDEN2)
        self.fc3 = nn.Linear(HIDDEN2, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h1 = torch.clamp(self.fc1(x), 0.0, 1.0)
        h2 = torch.clamp(self.fc2(h1), 0.0, 1.0)
        return self.fc3(h2).squeeze(-1) * SCALE


def load_positions_from_dataset(
    path: Path, max_samples: int | None = None
) -> tuple[np.ndarray, np.ndarray]:
    seen_fens: set[str] = set()
    rows_idx: list[list[int]] = []
    targets: list[float] = []

    with path.open("r", encoding="utf-8") as f:
        for raw in f:
            s = raw.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
                fen = str(obj["fen_before"])
                if fen in seen_fens:
                    continue
                encoded = encode_nnue_indices(fen)
                if encoded is None:
                    continue
                indices, is_white = encoded
                white_cp = int(obj["features"]["evaluation_before_white_cp"])
            except Exception:
                continue

            seen_fens.add(fen)
            stm_cp = white_cp if is_white else -white_cp
            stm_cp = max(-2500, min(2500, stm_cp))
            wdl_target = float(1.0 / (1.0 + np.exp(-stm_cp / 400.0)))
            rows_idx.append(indices)
            targets.append(wdl_target)
            if max_samples is not None and len(targets) >= max_samples:
                break

    n = len(targets)
    x = np.zeros((n, NUM_FEATURES), dtype=np.float32)
    for i, idxs in enumerate(rows_idx):
        x[i, idxs] = 1.0
    y = np.asarray(targets, dtype=np.float32)
    return x, y


def export_quantized_nnue(model: PiranNNUE, out_path: Path) -> dict[str, Any]:
    state = model.state_dict()
    w1 = state["fc1.weight"].cpu().numpy()  # (128, 768)
    b1 = state["fc1.bias"].cpu().numpy()    # (128,)
    w2 = state["fc2.weight"].cpu().numpy()  # (32, 128)
    b2 = state["fc2.bias"].cpu().numpy()    # (32,)
    w3 = state["fc3.weight"].cpu().numpy().reshape(-1)  # (32,)
    b3 = float(state["fc3.bias"].cpu().numpy().item())

    # Quantize layer 1 to i16 with QA=255, layers 2 & 3 to float32/i16-safe integer scaling
    w1_q = np.clip(np.round(w1.T * QA), -32000, 32000).astype(int).tolist()  # [768][128]
    b1_q = np.clip(np.round(b1 * QA), -32000, 32000).astype(int).tolist()
    w2_q = np.clip(np.round(w2 * QB), -32000, 32000).astype(int).tolist()    # [32][128]
    b2_q = np.clip(np.round(b2 * QA * QB), -1_000_000, 1_000_000).astype(int).tolist()
    w3_q = np.clip(np.round(w3 * QB * SCALE), -1_000_000, 1_000_000).astype(int).tolist()
    b3_q = int(round(b3 * QA * QB * SCALE))

    payload = {
        "architecture": "PiranNNUE-768x128x32x1",
        "qa": QA,
        "qb": QB,
        "w1": w1_q,
        "b1": b1_q,
        "w2": w2_q,
        "b2": b2_q,
        "w3": w3_q,
        "b3": b3_q,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return {
        "architecture": payload["architecture"],
        "bytes": out_path.stat().st_size,
        "params": sum(p.numel() for p in model.parameters()),
    }


def train_nnue(
    dataset_path: Path,
    out_path: Path,
    epochs: int = 12,
    batch_size: int = 512,
    lr: float = 1.5e-3,
    seed: int = 42,
    max_samples: int | None = None,
) -> dict[str, Any]:
    torch.manual_seed(seed)
    np.random.seed(seed)

    x, y = load_positions_from_dataset(dataset_path, max_samples=max_samples)
    n = x.shape[0]
    if n < 100:
        raise ValueError(f"Need at least 100 unique FENs for NNUE training, got {n}")

    rng = np.random.default_rng(seed)
    perm = rng.permutation(n)
    split = int(n * 0.9)
    tr_idx, va_idx = perm[:split], perm[split:]

    model = PiranNNUE()
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-5)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(1, epochs))

    best_val = float("inf")
    best_state = {k: v.clone() for k, v in model.state_dict().items()}

    for epoch in range(1, epochs + 1):
        t0 = time.monotonic()
        model.train()
        ep_perm = rng.permutation(len(tr_idx))
        total_loss = 0.0
        steps = 0
        for s in range(0, len(tr_idx), batch_size):
            b_idx = tr_idx[ep_perm[s : s + batch_size]]
            xb = torch.from_numpy(x[b_idx])
            yb = torch.from_numpy(y[b_idx])
            opt.zero_grad(set_to_none=True)
            pred_cp = model(xb)
            pred_wdl = torch.sigmoid(pred_cp / 400.0)
            loss = torch.mean((pred_wdl - yb) ** 2)
            loss.backward()
            opt.step()
            total_loss += float(loss.item())
            steps += 1
        sched.step()

        model.eval()
        with torch.no_grad():
            va_cp = model(torch.from_numpy(x[va_idx]))
            va_wdl = torch.sigmoid(va_cp / 400.0)
            va_loss = float(torch.mean((va_wdl - torch.from_numpy(y[va_idx])) ** 2).item())

        if va_loss < best_val:
            best_val = va_loss
            best_state = {k: v.clone() for k, v in model.state_dict().items()}

        print(
            f"NNUE Epoch {epoch:02d}/{epochs:02d} | train_wdl_mse={total_loss / max(1, steps):.5f} "
            f"| val_wdl_mse={va_loss:.5f} ({time.monotonic() - t0:.1f}s)",
            flush=True,
        )

    model.load_state_dict(best_state)
    export_info = export_quantized_nnue(model, out_path)
    export_info["unique_positions"] = n
    export_info["best_val_wdl_mse"] = round(best_val, 6)
    return export_info


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Piran NNUE Evaluator")
    parser.add_argument("--dataset", default="data/labeled_games.jsonl")
    parser.add_argument("--out", default="../backend/assets/piran_nnue.json")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch-size", type=int, default=512)
    parser.add_argument("--lr", type=float, default=1.5e-3)
    args = parser.parse_args()

    info = train_nnue(
        dataset_path=Path(args.dataset),
        out_path=Path(args.out),
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
    )
    print(f"NNUE exported: {json.dumps(info)}")


if __name__ == "__main__":
    main()
