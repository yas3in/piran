from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from piran_ml.collect import (
    classify_distilled_move,
    expected_points_white,
    fetch_chesscom_country_usernames,
    fetch_chesscom_leaderboard_usernames,
    fetch_chesscom_pgns,
    fetch_player_max_rating,
    load_trained_players,
    save_trained_players,
)
from piran_ml.dataset import audit_and_clean_jsonl, split_by_game
from piran_ml.lichess import export_filtered_evals_jsonl
from piran_ml.model_nn import (
    PiranChessNetV2,
    count_parameters,
    encode_fen_planes,
    encode_move_vector,
)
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
    meta = train_and_evaluate(
        samples,
        artifact_dir=artifact_dir,
        version="2.0.0-test",
        epochs=2,
        batch_size=16,
    )
    assert "macro_f1" in meta["metrics"]
    assert meta["hyperparameters"]["parameter_count"] == count_parameters(PiranChessNetV2())
    assert meta["hyperparameters"]["parameter_count"] >= 1_950_000
    assert (artifact_dir / "model.pt").exists()

    app = create_app(artifact_dir)
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["model_loaded"] is True
    assert health.json()["model_kind"] == "nn"

    sample_fv = samples[0].features.model_dump()
    pred_v1 = client.post(
        "/predict",
        json={"feature_schema_version": "v1", "features": sample_fv},
    )
    assert pred_v1.status_code == 200
    body_v1 = pred_v1.json()
    assert body_v1["model_version"] == "2.0.0-test"
    assert set(body_v1["probabilities"].keys()) == set(MOVE_CLASSES)
    assert abs(sum(body_v1["probabilities"].values()) - 1.0) < 1e-4

    pred_v2 = client.post(
        "/predict",
        json={
            "feature_schema_version": "v2",
            "features": sample_fv,
            "fen_before": samples[0].fen_before,
            "move_uci": samples[0].move_uci,
        },
    )
    assert pred_v2.status_code == 200
    body_v2 = pred_v2.json()
    assert abs(sum(body_v2["probabilities"].values()) - 1.0) < 1e-4


def test_distilled_labeling_rules() -> None:
    assert classify_distilled_move(True, 0.0, 200, False, 150) == "great"
    assert classify_distilled_move(False, 0.01, 20, True, 250, eval_before_for_player_cp=50) == "brilliant"
    assert classify_distilled_move(False, 0.01, 20, True, 250, eval_before_for_player_cp=500) != "brilliant"
    assert classify_distilled_move(False, 0.15, 220, False, 10) == "miss"
    assert classify_distilled_move(False, 0.25, 10, False, -200) == "blunder"
    assert expected_points_white(0) == 0.5


def test_leaderboard_and_deduplication(tmp_path: Path) -> None:
    manifest = tmp_path / "trained_players.json"
    save_trained_players(manifest, {"Hikaru": {"username": "Hikaru"}})
    loaded = load_trained_players(manifest)
    assert "hikaru" in loaded

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/leaderboards"):
            return httpx.Response(
                200,
                json={
                    "live_rapid": [
                        {"username": "MagnusCarlsen"},
                        {"username": "Hikaru"},
                        {"username": "GutovAndrey"},
                    ]
                },
            )
        if url.endswith("/games/archives"):
            return httpx.Response(200, json={"archives": ["https://api.chess.com/pub/player/gutovandrey/games/2026/12"]})
        if url.endswith("/games/2026/12"):
            return httpx.Response(
                200,
                json={
                    "games": [
                        {"rules": "chess", "url": "https://www.chess.com/game/live/111", "pgn": "1. e4 e5 *", "accuracies": {"white": 90, "black": 88}},
                        {"rules": "chess", "url": "https://www.chess.com/game/live/222", "pgn": "1. d4 d5 *"},
                        {"rules": "chess", "url": "https://www.chess.com/game/live/333", "pgn": "1. c4 e5 *", "accuracies": {"white": 85, "black": 84}},
                    ]
                },
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    orig_client = httpx.Client

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)

    with patch("piran_ml.collect.httpx.Client", side_effect=mock_client):
        users = fetch_chesscom_leaderboard_usernames(
            categories=["live_rapid"],
            exclude_usernames=set(loaded.keys()) | {"magnuscarlsen"},
        )
        assert users == ["GutovAndrey"]

        games = fetch_chesscom_pgns(
            "GutovAndrey",
            max_games=5,
            reviewed_only=True,
            existing_game_ids={"chesscom_333"},
        )
        assert [gid for gid, _ in games] == ["chesscom_111"]


def test_fen_move_encoding_and_min_elo_filter() -> None:
    planes = encode_fen_planes("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")
    assert planes.shape == (17, 8, 8)
    assert planes[0, 1, 4] == 1.0  # White pawn on e2 (rank=1, file=4)
    assert planes[11, 7, 4] == 1.0  # Black king on e8 (rank=7, file=4)
    assert planes[12, 0, 0] == 1.0  # White to move
    assert planes[13, 0, 0] == 1.0  # White kingside castle

    move_vec = encode_move_vector("e2e4")
    assert move_vec.shape == (133,)
    assert move_vec[1 * 8 + 4] == 1.0  # e2
    assert move_vec[64 + 3 * 8 + 4] == 1.0  # e4
    assert move_vec[128] == 1.0  # no promotion

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/country/IR/players"):
            return httpx.Response(200, json={"players": ["low_user", "high_user"]})
        if url.endswith("/player/low_user/stats"):
            return httpx.Response(200, json={"chess_rapid": {"last": {"rating": 850}}})
        if url.endswith("/player/high_user/stats"):
            return httpx.Response(200, json={"chess_blitz": {"last": {"rating": 1450}}})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    orig_client = httpx.Client

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)

    with patch("piran_ml.collect.httpx.Client", side_effect=mock_client):
        candidates = fetch_chesscom_country_usernames(
            countries=["IR"],
            sample_per_country=10,
            exclude_usernames=set(),
            seed=1,
        )
        assert set(candidates) == {"low_user", "high_user"}
        with httpx.Client() as client:
            assert fetch_player_max_rating(client, "low_user") == 850
            assert fetch_player_max_rating(client, "high_user") == 1450


def test_audit_and_clean_fixes_non_pv1_best_and_deduplicates(tmp_path: Path) -> None:
    src = tmp_path / "raw.jsonl"
    dst = tmp_path / "clean.jsonl"
    s_valid_best = _make_sample("g1", 1, 0.0, "best")
    s_bad_best = _make_sample("g1", 2, 0.0, "excellent")
    s_bad_best.label = "best"  # Simulate legacy ep_loss<=0.005 label when is_best_move=False
    s_dup = _make_sample("g1", 1, 0.0, "best")

    src.write_text(
        "\n".join(
            [
                s_valid_best.model_dump_json(),
                s_bad_best.model_dump_json(),
                s_dup.model_dump_json(),
                "{broken json",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    report = audit_and_clean_jsonl(src, dst_path=dst)
    assert report["kept_rows"] == 2
    assert report["duplicate_keys"] == 1
    assert report["invalid_rows"] == 1
    assert report["relabelled_non_pv1_best"] == 1
    assert report["label_distribution"] == {"best": 1, "excellent": 1}


def test_lichess_eval_filter_and_focal_position_ablation(tmp_path: Path) -> None:
    import json

    raw_eval = tmp_path / "lichess_eval.jsonl"
    out_eval = tmp_path / "filtered_eval.jsonl"
    raw_eval.write_text(
        "\n".join(
            [
                json.dumps({"fen": "f1", "evals": [{"depth": 12, "knodes": 2000, "pvs": [{"cp": 30, "line": "e2e4"}]}]}),
                json.dumps({"fen": "f2", "evals": [{"depth": 22, "knodes": 1200, "pvs": [{"cp": -45, "line": "d7d5 c2c4"}]}]}),
                json.dumps({"fen": "f2", "evals": [{"depth": 24, "knodes": 2500, "pvs": [{"cp": -50, "line": "d7d5"}]}]}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    n = export_filtered_evals_jsonl(raw_eval, out_eval, min_depth=18, min_knodes=500)
    assert n == 1

    samples = []
    for g in range(10):
        samples.append(_make_sample(f"g_{g}", 1, 0.0, "best"))
        samples.append(_make_sample(f"g_{g}", 2, 0.015, "excellent"))
        samples.append(_make_sample(f"g_{g}", 3, 0.25, "blunder"))

    meta = train_and_evaluate(
        samples,
        artifact_dir=tmp_path / "pos_only",
        version="2.2.0-ablation",
        epochs=1,
        batch_size=16,
        loss_mode="focal",
        feature_mode="position_only",
    )
    assert meta["hyperparameters"]["loss"] == "focal"
    assert meta["hyperparameters"]["feature_mode"] == "position_only"
    assert meta["hyperparameters"]["torchscript_exported"] is True
