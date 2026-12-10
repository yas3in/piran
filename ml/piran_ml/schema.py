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


def _encode_numeric_features(
    material_balance_white: int,
    white_piece_count: int,
    black_piece_count: int,
    is_check: bool,
    is_checkmate: bool,
    is_stalemate: bool,
    position_phase: PositionPhase,
    is_capture: bool,
    is_promotion: bool,
    is_castle: bool,
    is_best_move: bool,
    best_move_rank: int | None,
    centipawn_loss: int,
    expected_points_loss: float,
    evaluation_before_white_cp: int,
    evaluation_after_white_cp: int,
    search_depth: int,
    candidate_eval_gap_player_cp: int | None,
) -> list[float]:
    return [
        float(material_balance_white),
        float(white_piece_count),
        float(black_piece_count),
        1.0 if is_check else 0.0,
        1.0 if is_checkmate else 0.0,
        1.0 if is_stalemate else 0.0,
        PHASE_ENCODING[position_phase],
        1.0 if is_capture else 0.0,
        1.0 if is_promotion else 0.0,
        1.0 if is_castle else 0.0,
        1.0 if is_best_move else 0.0,
        float(best_move_rank if best_move_rank is not None else 99),
        float(centipawn_loss),
        float(expected_points_loss),
        float(evaluation_before_white_cp),
        float(evaluation_after_white_cp),
        float(search_depth),
        float(candidate_eval_gap_player_cp if candidate_eval_gap_player_cp is not None else 0),
    ]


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

    @staticmethod
    def dict_to_numeric_row(fv: dict[str, object]) -> list[float]:
        return _encode_numeric_features(
            material_balance_white=fv["material_balance_white"],  # type: ignore[arg-type]
            white_piece_count=fv["white_piece_count"],  # type: ignore[arg-type]
            black_piece_count=fv["black_piece_count"],  # type: ignore[arg-type]
            is_check=bool(fv["is_check"]),
            is_checkmate=bool(fv["is_checkmate"]),
            is_stalemate=bool(fv["is_stalemate"]),
            position_phase=fv["position_phase"],  # type: ignore[arg-type]
            is_capture=bool(fv["is_capture"]),
            is_promotion=bool(fv["is_promotion"]),
            is_castle=bool(fv["is_castle"]),
            is_best_move=bool(fv["is_best_move"]),
            best_move_rank=fv.get("best_move_rank"),  # type: ignore[arg-type]
            centipawn_loss=fv["centipawn_loss"],  # type: ignore[arg-type]
            expected_points_loss=fv["expected_points_loss"],  # type: ignore[arg-type]
            evaluation_before_white_cp=fv["evaluation_before_white_cp"],  # type: ignore[arg-type]
            evaluation_after_white_cp=fv["evaluation_after_white_cp"],  # type: ignore[arg-type]
            search_depth=fv["search_depth"],  # type: ignore[arg-type]
            candidate_eval_gap_player_cp=fv.get("candidate_eval_gap_player_cp"),  # type: ignore[arg-type]
        )

    def to_numeric_row(self) -> list[float]:
        return _encode_numeric_features(
            material_balance_white=self.material_balance_white,
            white_piece_count=self.white_piece_count,
            black_piece_count=self.black_piece_count,
            is_check=self.is_check,
            is_checkmate=self.is_checkmate,
            is_stalemate=self.is_stalemate,
            position_phase=self.position_phase,
            is_capture=self.is_capture,
            is_promotion=self.is_promotion,
            is_castle=self.is_castle,
            is_best_move=self.is_best_move,
            best_move_rank=self.best_move_rank,
            centipawn_loss=self.centipawn_loss,
            expected_points_loss=self.expected_points_loss,
            evaluation_before_white_cp=self.evaluation_before_white_cp,
            evaluation_after_white_cp=self.evaluation_after_white_cp,
            search_depth=self.search_depth,
            candidate_eval_gap_player_cp=self.candidate_eval_gap_player_cp,
        )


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
