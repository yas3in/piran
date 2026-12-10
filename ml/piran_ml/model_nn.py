from __future__ import annotations

from typing import Sequence

import chess
import numpy as np
import torch
from torch import nn

from .schema import DatasetSample, MOVE_CLASSES

PIECE_CHANNEL: dict[str, int] = {
    "P": 0,
    "N": 1,
    "B": 2,
    "R": 3,
    "Q": 4,
    "K": 5,
    "p": 6,
    "n": 7,
    "b": 8,
    "r": 9,
    "q": 10,
    "k": 11,
}

PROMOTION_MAP: dict[str, int] = {
    "": 0,
    "q": 1,
    "r": 2,
    "b": 3,
    "n": 4,
}

BOARD_CHANNELS = 17
MOVE_VECTOR_DIM = 133
TABULAR_DIM = 20

_PIECE_CP = {
    chess.PAWN: 100,
    chess.KNIGHT: 300,
    chess.BISHOP: 320,
    chess.ROOK: 500,
    chess.QUEEN: 900,
    chess.KING: 20000,
}


def encode_sacrifice_features(fen_before: str | None, move_uci: str | None) -> tuple[float, float]:
    """Detects tactical sacrifice candidates: (is_sacrifice_candidate, net_sacrificed_cp)."""
    if not fen_before or not move_uci:
        return 0.0, 0.0
    try:
        board = chess.Board(fen_before)
        mv = chess.Move.from_uci(move_uci)
        if mv not in board.legal_moves:
            return 0.0, 0.0
        moved_piece = board.piece_at(mv.from_square)
        if moved_piece is None or moved_piece.piece_type == chess.KING:
            return 0.0, 0.0
        moved_cp = _PIECE_CP[moved_piece.piece_type]
        captured = board.piece_at(mv.to_square)
        captured_cp = _PIECE_CP[captured.piece_type] if captured is not None else 0
        if board.is_en_passant(mv):
            captured_cp = 100

        mover_color = board.turn
        board.push(mv)
        opp_color = board.turn
        attackers = board.attackers(opp_color, mv.to_square)
        if not attackers:
            return 0.0, 0.0
        defenders = board.attackers(mover_color, mv.to_square)
        min_attacker_cp = min(_PIECE_CP[board.piece_type_at(sq)] for sq in attackers)  # type: ignore[index]
        net_loss = moved_cp - captured_cp
        if net_loss > 0 and (min_attacker_cp < moved_cp or not defenders) and moved_cp >= 300:
            return 1.0, float(net_loss)
        return 0.0, 0.0
    except Exception:
        return 0.0, 0.0


def square_to_index(sq: str) -> int | None:
    if len(sq) != 2:
        return None
    file_idx = ord(sq[0]) - ord("a")
    rank_idx = ord(sq[1]) - ord("1")
    if 0 <= file_idx < 8 and 0 <= rank_idx < 8:
        return rank_idx * 8 + file_idx
    return None


def encode_fen_planes(fen: str | None) -> np.ndarray:
    """Encodes a FEN position into a (17, 8, 8) float32 tensor."""
    planes = np.zeros((BOARD_CHANNELS, 8, 8), dtype=np.float32)
    if not fen:
        return planes

    parts = fen.strip().split()
    if not parts:
        return planes

    rows = parts[0].split("/")
    if len(rows) != 8:
        return planes

    for fen_row_idx, row_str in enumerate(rows):
        rank_idx = 7 - fen_row_idx
        file_idx = 0
        for ch in row_str:
            if "1" <= ch <= "8":
                file_idx += int(ch)
            elif ch in PIECE_CHANNEL and file_idx < 8:
                planes[PIECE_CHANNEL[ch], rank_idx, file_idx] = 1.0
                file_idx += 1

    if len(parts) >= 2 and parts[1] == "w":
        planes[12, :, :] = 1.0

    if len(parts) >= 3:
        castling = parts[2]
        if "K" in castling:
            planes[13, :, :] = 1.0
        if "Q" in castling:
            planes[14, :, :] = 1.0
        if "k" in castling:
            planes[15, :, :] = 1.0
        if "q" in castling:
            planes[16, :, :] = 1.0

    return planes


def encode_move_vector(move_uci: str | None) -> np.ndarray:
    """Encodes UCI move into a 133-dim vector (64 from + 64 to + 5 promotion)."""
    vec = np.zeros((MOVE_VECTOR_DIM,), dtype=np.float32)
    if not move_uci or len(move_uci) < 4:
        return vec

    from_idx = square_to_index(move_uci[:2].lower())
    to_idx = square_to_index(move_uci[2:4].lower())
    if from_idx is not None:
        vec[from_idx] = 1.0
    if to_idx is not None:
        vec[64 + to_idx] = 1.0

    promo = move_uci[4:5].lower() if len(move_uci) >= 5 else ""
    promo_idx = PROMOTION_MAP.get(promo, 0)
    vec[128 + promo_idx] = 1.0
    return vec


def encode_samples(
    samples: Sequence[DatasetSample],
    label_to_idx: dict[str, int] | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    n = len(samples)
    boards = np.empty((n, BOARD_CHANNELS, 8, 8), dtype=np.uint8)
    moves = np.empty((n, MOVE_VECTOR_DIM), dtype=np.uint8)
    tabs = np.empty((n, TABULAR_DIM), dtype=np.float32)
    labels = np.empty((n,), dtype=np.int64) if label_to_idx is not None else None

    for i, s in enumerate(samples):
        boards[i] = encode_fen_planes(s.fen_before)
        moves[i] = encode_move_vector(s.move_uci)
        sac_flag, sac_cp = encode_sacrifice_features(s.fen_before, s.move_uci)
        tabs[i] = [*s.features.to_numeric_row(), sac_flag, sac_cp]
        if labels is not None and label_to_idx is not None:
            labels[i] = label_to_idx[s.label]

    return boards, moves, tabs, labels


class _ResidualBlock(nn.Module):
    def __init__(self, hidden_dim: int, dropout: float) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(hidden_dim, hidden_dim),
            nn.LayerNorm(hidden_dim),
            nn.GELU(),
            nn.Dropout(dropout),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return x + self.net(x)


class PiranChessNetV2(nn.Module):
    """~2.0M-parameter convolutional + residual fusion network for move classification."""

    def __init__(
        self,
        num_classes: int = len(MOVE_CLASSES),
        hidden_dim: int = 608,
        dropout: float = 0.15,
        tabular_dim: int = TABULAR_DIM,
    ) -> None:
        super().__init__()
        self.conv_stem = nn.Sequential(
            nn.Conv2d(BOARD_CHANNELS, 64, kernel_size=3, padding=1),
            nn.GroupNorm(8, 64),
            nn.GELU(),
            nn.Conv2d(64, 128, kernel_size=3, padding=1),
            nn.GroupNorm(16, 128),
            nn.GELU(),
        )
        self.board_proj = nn.Sequential(
            nn.Conv2d(128, 16, kernel_size=1),
            nn.GELU(),
        )
        fusion_dim = (16 * 64 + 128) + MOVE_VECTOR_DIM + tabular_dim
        self.input_fc = nn.Sequential(
            nn.Linear(fusion_dim, hidden_dim),
            nn.LayerNorm(hidden_dim),
            nn.GELU(),
            nn.Dropout(dropout),
        )
        self.blocks = nn.ModuleList(
            [_ResidualBlock(hidden_dim, dropout) for _ in range(3)]
        )
        self.head = nn.Linear(hidden_dim, num_classes)

    def forward(
        self,
        board: torch.Tensor,
        move: torch.Tensor,
        tab: torch.Tensor,
    ) -> torch.Tensor:
        conv = self.conv_stem(board)
        spatial = self.board_proj(conv).flatten(1)
        pooled = conv.mean(dim=(2, 3))
        fused = torch.cat([spatial, pooled, move, tab], dim=1)
        h = self.input_fc(fused)
        for blk in self.blocks:
            h = blk(h)
        return self.head(h)


def count_parameters(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters() if p.requires_grad)
