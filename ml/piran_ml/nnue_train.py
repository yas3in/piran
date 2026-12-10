"""Train a 768->512->32->1 NNUE evaluator and export compact little-endian binary weights."""

from __future__ import annotations

import argparse
import json
import struct
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
from torch import nn

PIECE_ORDER = {
    "P": 0, "N": 1, "B": 2, "R": 3, "Q": 4, "K": 5,
    "p": 6, "n": 7, "b": 8, "r": 9, "q": 10, "k": 11,
}
NUM_FEATURES = 768
NUM_KING_BUCKETS = 16
NUM_HALFKA_FEATURES = NUM_KING_BUCKETS * NUM_FEATURES  # 12288
HIDDEN1 = 512
HIDDEN2 = 32
QA = 255
QB = 64
SCALE = 400.0


def encode_halfka_indices(fen: str) -> tuple[list[int], bool] | None:
    """Returns active 16-bucket horizontally mirrored HalfKA indices (0..12288) and `is_white_turn`."""
    parts = fen.strip().split()
    if len(parts) < 2:
        return None
    rows = parts[0].split("/")
    if len(rows) != 8:
        return None
    is_white = parts[1] == "w"

    pieces: list[tuple[int, int, int]] = []
    stm_king: tuple[int, int] | None = None
    stm_king_type = 5 if is_white else 11
    for fen_r, row_str in enumerate(rows):
        rank = 7 - fen_r
        file_idx = 0
        for ch in row_str:
            if "1" <= ch <= "8":
                file_idx += int(ch)
            elif ch in PIECE_ORDER and file_idx < 8:
                raw_type = PIECE_ORDER[ch]
                pieces.append((raw_type, rank, file_idx))
                if raw_type == stm_king_type:
                    stm_king = (rank, file_idx)
                file_idx += 1

    if stm_king is None:
        return None
    kr, kf = stm_king
    persp_kr = kr if is_white else 7 - kr
    mirror = kf >= 4
    bucket_f = (7 - kf) if mirror else kf
    bucket = (persp_kr // 2) * 4 + bucket_f
    base = bucket * NUM_FEATURES

    indices: list[int] = []
    for raw_type, rank, file_idx in pieces:
        persp_type = raw_type if is_white else (raw_type + 6) % 12
        persp_r = rank if is_white else 7 - rank
        persp_f = (7 - file_idx) if mirror else file_idx
        indices.append(base + persp_type * 64 + persp_r * 8 + persp_f)
    return indices, is_white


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


class PiranHalfKA(nn.Module):
    """16-Bucket Horizontally Mirrored HalfKA NNUE (12288 -> 512 -> 32 -> 1)."""

    def __init__(self, hidden1: int = HIDDEN1) -> None:
        super().__init__()
        self.emb = nn.EmbeddingBag(
            NUM_HALFKA_FEATURES + 1,
            hidden1,
            mode="sum",
            padding_idx=NUM_HALFKA_FEATURES,
        )
        nn.init.normal_(self.emb.weight, std=0.05)
        with torch.no_grad():
            self.emb.weight[NUM_HALFKA_FEATURES].zero_()
        self.b1 = nn.Parameter(torch.zeros(hidden1))
        self.fc2 = nn.Linear(hidden1, HIDDEN2)
        self.fc3 = nn.Linear(HIDDEN2, 1)

    def forward(self, x_idx: torch.Tensor) -> torch.Tensor:
        h1 = torch.clamp(self.emb(x_idx) + self.b1, 0.0, 1.0)
        h2 = torch.clamp(self.fc2(h1), 0.0, 1.0)
        return self.fc3(h2).squeeze(-1) * SCALE


class PiranNNUE(nn.Module):
    def __init__(self, hidden1: int = HIDDEN1) -> None:
        super().__init__()
        self.fc1 = nn.Linear(NUM_FEATURES, hidden1)
        self.fc2 = nn.Linear(hidden1, HIDDEN2)
        self.fc3 = nn.Linear(HIDDEN2, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h1 = torch.clamp(self.fc1(x), 0.0, 1.0)
        h2 = torch.clamp(self.fc2(h1), 0.0, 1.0)
        return self.fc3(h2).squeeze(-1) * SCALE


def load_positions_from_sources(
    dataset_path: Path,
    lichess_evals_path: Path | None = None,
    maizelis_evals_path: Path | None = None,
    maizelis_repeat: int = 8,
    max_samples: int | None = None,
    halfka: bool = True,
) -> tuple[np.ndarray, np.ndarray]:
    seen_fens: set[str] = set()
    rows_idx: list[list[int]] = []
    targets: list[float] = []

    def add_record(fen: str, white_cp: int, allow_dup: bool = False) -> bool:
        if not allow_dup and fen in seen_fens:
            return False
        encoded = encode_halfka_indices(fen) if halfka else encode_nnue_indices(fen)
        if encoded is None:
            return False
        indices, is_white = encoded
        seen_fens.add(fen)
        stm_cp = white_cp if is_white else -white_cp
        stm_cp = max(-2500, min(2500, stm_cp))
        wdl_target = float(1.0 / (1.0 + np.exp(-stm_cp / 400.0)))
        rows_idx.append(indices)
        targets.append(wdl_target)
        return True

    if dataset_path.exists():
        with dataset_path.open("r", encoding="utf-8") as f:
            for raw in f:
                s = raw.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    fen = str(obj["fen_before"])
                    white_cp = int(obj["features"]["evaluation_before_white_cp"])
                except Exception:
                    continue
                add_record(fen, white_cp)

    if maizelis_evals_path is not None and maizelis_evals_path.exists():
        with maizelis_evals_path.open("r", encoding="utf-8") as f:
            for raw in f:
                s = raw.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    fen = str(obj["fen"])
                    white_cp = int(obj["white_cp"])
                except Exception:
                    continue
                if add_record(fen, white_cp):
                    for _ in range(max(0, maizelis_repeat - 1)):
                        add_record(fen, white_cp, allow_dup=True)
                if max_samples is not None and len(targets) >= max_samples:
                    break

    if lichess_evals_path is not None and lichess_evals_path.exists():
        with lichess_evals_path.open("r", encoding="utf-8") as f:
            for raw in f:
                if max_samples is not None and len(targets) >= max_samples:
                    break
                s = raw.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    fen = str(obj["fen"])
                    white_cp = int(obj["white_cp"])
                except Exception:
                    continue
                add_record(fen, white_cp)

    if maizelis_evals_path is not None and maizelis_evals_path.exists():
        with maizelis_evals_path.open("r", encoding="utf-8") as f:
            for raw in f:
                s = raw.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    fen = str(obj["fen"])
                    white_cp = int(obj["white_cp"])
                except Exception:
                    continue
                if add_record(fen, white_cp):
                    for _ in range(max(0, maizelis_repeat - 1)):
                        add_record(fen, white_cp, allow_dup=True)

    n = len(targets)
    if halfka:
        x = np.full((n, 32), NUM_HALFKA_FEATURES, dtype=np.int32)
        for i, idxs in enumerate(rows_idx):
            k = min(32, len(idxs))
            x[i, :k] = idxs[:k]
    else:
        x = np.zeros((n, NUM_FEATURES), dtype=np.uint8)
        for i, idxs in enumerate(rows_idx):
            x[i, idxs] = 1
    y = np.asarray(targets, dtype=np.float32)
    return x, y


def export_quantized_halfka_bin(model: PiranHalfKA, out_path: Path) -> dict[str, Any]:
    state = model.state_dict()
    w1 = state["emb.weight"][:NUM_HALFKA_FEATURES].cpu().numpy()  # (12288, 512)
    b1 = state["b1"].cpu().numpy()  # (512,)
    w2 = state["fc2.weight"].cpu().numpy()  # (32, 512)
    b2 = state["fc2.bias"].cpu().numpy()  # (32,)
    w3 = state["fc3.weight"].cpu().numpy().reshape(-1)  # (32,)
    b3 = float(state["fc3.bias"].cpu().numpy().item())

    w1_q = np.clip(np.round(w1 * QA), -32000, 32000).astype("<i2")  # (12288, 512)
    b1_q = np.clip(np.round(b1 * QA), -32000, 32000).astype("<i2")  # (512,)
    w2_q = np.clip(np.round(w2 * QB), -32000, 32000).astype("<i2")  # (32, 512)
    b2_q = np.clip(np.round(b2 * QA * QB), -1_000_000_000, 1_000_000_000).astype("<i4")
    w3_q = np.clip(np.round(w3 * QB * SCALE), -1_000_000_000, 1_000_000_000).astype("<i4")
    b3_q = int(round(b3 * QA * QB * SCALE))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    header = struct.pack("<4sIIIiiq", b"PNN3", NUM_HALFKA_FEATURES, HIDDEN1, HIDDEN2, QA, QB, b3_q)
    with out_path.open("wb") as f:
        f.write(header)
        f.write(w1_q.tobytes(order="C"))
        f.write(b1_q.tobytes(order="C"))
        f.write(w2_q.tobytes(order="C"))
        f.write(b2_q.tobytes(order="C"))
        f.write(w3_q.tobytes(order="C"))

    return {
        "architecture": f"PiranHalfKA-{NUM_HALFKA_FEATURES}x{HIDDEN1}x{HIDDEN2}x1",
        "bytes": out_path.stat().st_size,
        "params": sum(p.numel() for p in model.parameters()),
    }


def export_quantized_nnue_bin(model: PiranNNUE, out_path: Path) -> dict[str, Any]:
    state = model.state_dict()
    w1 = state["fc1.weight"].cpu().numpy()  # (512, 768)
    b1 = state["fc1.bias"].cpu().numpy()    # (512,)
    w2 = state["fc2.weight"].cpu().numpy()  # (32, 512)
    b2 = state["fc2.bias"].cpu().numpy()    # (32,)
    w3 = state["fc3.weight"].cpu().numpy().reshape(-1)  # (32,)
    b3 = float(state["fc3.bias"].cpu().numpy().item())

    w1_q = np.clip(np.round(w1.T * QA), -32000, 32000).astype("<i2")  # (768, 512)
    b1_q = np.clip(np.round(b1 * QA), -32000, 32000).astype("<i2")    # (512,)
    w2_q = np.clip(np.round(w2 * QB), -32000, 32000).astype("<i2")    # (32, 512)
    b2_q = np.clip(np.round(b2 * QA * QB), -1_000_000_000, 1_000_000_000).astype("<i4")
    w3_q = np.clip(np.round(w3 * QB * SCALE), -1_000_000_000, 1_000_000_000).astype("<i4")
    b3_q = int(round(b3 * QA * QB * SCALE))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    header = struct.pack("<4sIIiiq", b"PNN2", HIDDEN1, HIDDEN2, QA, QB, b3_q)
    with out_path.open("wb") as f:
        f.write(header)
        f.write(w1_q.tobytes(order="C"))
        f.write(b1_q.tobytes(order="C"))
        f.write(w2_q.tobytes(order="C"))
        f.write(b2_q.tobytes(order="C"))
        f.write(w3_q.tobytes(order="C"))

    return {
        "architecture": f"PiranNNUE-768x{HIDDEN1}x{HIDDEN2}x1",
        "bytes": out_path.stat().st_size,
        "params": sum(p.numel() for p in model.parameters()),
    }


def train_nnue(
    dataset_path: Path,
    out_path: Path,
    lichess_evals_path: Path | None = None,
    maizelis_evals_path: Path | None = None,
    epochs: int = 15,
    batch_size: int = 512,
    lr: float = 1.5e-3,
    seed: int = 42,
    max_samples: int | None = None,
) -> dict[str, Any]:
    torch.manual_seed(seed)
    np.random.seed(seed)

    x, y = load_positions_from_sources(
        dataset_path,
        lichess_evals_path=lichess_evals_path,
        maizelis_evals_path=maizelis_evals_path,
        max_samples=max_samples,
        halfka=True,
    )
    n = x.shape[0]
    if n < 100:
        raise ValueError(f"Need at least 100 unique FENs for NNUE training, got {n}")

    rng = np.random.default_rng(seed)
    perm = rng.permutation(n)
    split = int(n * 0.9)
    tr_idx, va_idx = perm[:split], perm[split:]

    model = PiranHalfKA(HIDDEN1)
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
            xb = torch.from_numpy(x[b_idx]).long()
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
            va_losses = []
            for s in range(0, len(va_idx), 2048):
                vb = va_idx[s : s + 2048]
                va_cp = model(torch.from_numpy(x[vb]).long())
                va_wdl = torch.sigmoid(va_cp / 400.0)
                va_losses.append(float(torch.sum((va_wdl - torch.from_numpy(y[vb])) ** 2).item()))
            va_loss = sum(va_losses) / max(1, len(va_idx))

        if va_loss < best_val:
            best_val = va_loss
            best_state = {k: v.clone() for k, v in model.state_dict().items()}

        print(
            f"HalfKA-512 Epoch {epoch:02d}/{epochs:02d} | train_wdl_mse={total_loss / max(1, steps):.5f} "
            f"| val_wdl_mse={va_loss:.5f} ({time.monotonic() - t0:.1f}s)",
            flush=True,
        )

    model.load_state_dict(best_state)
    export_info = export_quantized_halfka_bin(model, out_path)
    export_info["unique_positions"] = n
    export_info["best_val_wdl_mse"] = round(best_val, 6)
    return export_info


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Piran NNUE Evaluator (768->512->32->1)")
    parser.add_argument("--dataset", default="data/labeled_games.jsonl")
    parser.add_argument("--lichess-evals", default=None, help="Optional filtered Lichess evals JSONL")
    parser.add_argument("--maizelis-evals", default=None, help="Optional Maizelis endgame/tactical JSONL")
    parser.add_argument("--out", default="../backend/assets/piran_nnue.bin")
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=512)
    parser.add_argument("--lr", type=float, default=1.5e-3)
    args = parser.parse_args()

    lichess_path = Path(args.lichess_evals) if args.lichess_evals else None
    maizelis_path = Path(args.maizelis_evals) if args.maizelis_evals else None
    info = train_nnue(
        dataset_path=Path(args.dataset),
        out_path=Path(args.out),
        lichess_evals_path=lichess_path,
        maizelis_evals_path=maizelis_path,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
    )
    print(f"NNUE exported: {json.dumps(info)}")


if __name__ == "__main__":
    main()
