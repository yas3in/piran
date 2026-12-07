from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from piran_ml.collect import classify_distilled_move, expected_points_white
from piran_ml.dataset import split_by_game
from piran_ml.schema import DatasetSample, FeatureVector, MOVE_CLASSES
from piran_ml.server import create_app
from piran_ml.train import train_and_evaluate


def _make_sample(game_id: str, ply: int, ep_loss: float, label: str) -> DatasetSample:
    is_best = label == "best"
    return DatasetSample(
        game_id=game_id,
        ply_index=ply,
        player_color="white" if ply % 2 == 1 else "black",
        fen_before="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        move_uci="e2e4",
        fen_after="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        features=FeatureVector(
            material_balance_white=0,
            white_piece_count=16,
            black_piece_count=16,
            is_check=False,
            is_checkmate=False,
            is_stalemate=False,
            position_phase="middlegame",
            is_capture=False,
            is_promotion=False,
            is_castle=False,
            is_best_move=is_best,
            best_move_rank=1 if is_best else 3,
            centipawn_loss=int(ep_loss * 500),
            expected_points_loss=ep_loss,
            evaluation_before_white_cp=20,
            evaluation_after_white_cp=20 - int(ep_loss * 500),
            search_depth=18,
            candidate_eval_gap_player_cp=15,
        ),
        label=label,  # type: ignore[arg-type]
    )


def test_split_by_game_prevents_data_leakage() -> None:
    samples = []
    for g in range(10):
        for p in range(1, 5):
            samples.append(_make_sample(f"game_{g}", p, 0.0 if p == 1 else 0.25, "best" if p == 1 else "blunder"))

    train, val, test = split_by_game(samples, seed=42)
    train_games = {s.game_id for s in train}
    val_games = {s.game_id for s in val}
    test_games = {s.game_id for s in test}

    assert train_games.isdisjoint(val_games)
    assert train_games.isdisjoint(test_games)
    assert val_games.isdisjoint(test_games)
    assert len(train) + len(val) + len(test) == len(samples)


def test_train_and_serve_predict_contract(tmp_path: Path) -> None:
    samples = []
    for g in range(12):
        samples.append(_make_sample(f"g_{g}", 1, 0.0, "best"))
        samples.append(_make_sample(f"g_{g}", 2, 0.03, "good"))
        samples.append(_make_sample(f"g_{g}", 3, 0.28, "blunder"))

    artifact_dir = tmp_path / "artifacts"
    meta = train_and_evaluate(samples, artifact_dir=artifact_dir, version="1.0.0-test")
    assert "macro_f1" in meta["metrics"]
    assert (artifact_dir / "model.joblib").exists()

    app = create_app(artifact_dir)
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["model_loaded"] is True

    sample_fv = samples[0].features.model_dump()
    pred = client.post(
        "/predict",
        json={"feature_schema_version": "v1", "features": sample_fv},
    )
    assert pred.status_code == 200
    body = pred.json()
    assert body["model_version"] == "1.0.0-test"
    assert set(body["probabilities"].keys()) == set(MOVE_CLASSES)
    assert abs(sum(body["probabilities"].values()) - 1.0) < 1e-4


def test_distilled_labeling_rules() -> None:
    assert classify_distilled_move(True, 0.0, 200, False, 150) == "great"
    assert classify_distilled_move(False, 0.01, 20, True, 250) == "brilliant"
    assert classify_distilled_move(False, 0.15, 220, False, 10) == "miss"
    assert classify_distilled_move(False, 0.25, 10, False, -200) == "blunder"
    assert expected_points_white(0) == 0.5
