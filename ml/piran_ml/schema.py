from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

FEATURE_SCHEMA_VERSION = "v2"
SUPPORTED_SCHEMA_VERSIONS: tuple[str, ...] = ("v1", "v2")

MOVE_CLASSES: tuple[str, ...] = (
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "blunder",
    "great",
    "brilliant",
    "miss",
)

PositionPhase = Literal["opening", "middlegame", "endgame"]
MoveClass = Literal[
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "blunder",
    "great",
    "brilliant",
    "miss",
]

PHASE_ENCODING: dict[PositionPhase, float] = {
    "opening": 0.0,
    "middlegame": 1.0,
    "endgame": 2.0,
}


class FeatureVector(BaseModel):
    material_balance_white: int
    white_piece_count: int = Field(ge=0, le=16)
    black_piece_count: int = Field(ge=0, le=16)
    is_check: bool
    is_checkmate: bool
    is_stalemate: bool
    position_phase: PositionPhase
    is_capture: bool
    is_promotion: bool
    is_castle: bool
    is_best_move: bool
    best_move_rank: int | None = None
    centipawn_loss: int = Field(ge=0)
    expected_points_loss: float = Field(ge=0.0, le=1.0)
    evaluation_before_white_cp: int
    evaluation_after_white_cp: int
    search_depth: int = Field(ge=0)
    candidate_eval_gap_player_cp: int | None = None

    def to_numeric_row(self) -> list[float]:
        return [
            float(self.material_balance_white),
            float(self.white_piece_count),
            float(self.black_piece_count),
            1.0 if self.is_check else 0.0,
            1.0 if self.is_checkmate else 0.0,
            1.0 if self.is_stalemate else 0.0,
            PHASE_ENCODING[self.position_phase],
            1.0 if self.is_capture else 0.0,
            1.0 if self.is_promotion else 0.0,
            1.0 if self.is_castle else 0.0,
            1.0 if self.is_best_move else 0.0,
            float(self.best_move_rank if self.best_move_rank is not None else 99),
            float(self.centipawn_loss),
            float(self.expected_points_loss),
            float(self.evaluation_before_white_cp),
            float(self.evaluation_after_white_cp),
            float(self.search_depth),
            float(
                self.candidate_eval_gap_player_cp
                if self.candidate_eval_gap_player_cp is not None
                else 0
            ),
        ]


class DatasetSample(BaseModel):
    game_id: str
    ply_index: int = Field(ge=1)
    player_color: Literal["white", "black"]
    fen_before: str
    move_uci: str
    fen_after: str
    features: FeatureVector
    label: MoveClass
    source: str = "chesscom_review"


class InferenceRequest(BaseModel):
    feature_schema_version: str
    features: FeatureVector
    fen_before: str | None = None
    move_uci: str | None = None


class InferenceResponse(BaseModel):
    model_version: str
    probabilities: dict[str, float]
