from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import torch
from fastapi import FastAPI, HTTPException

from .model_nn import (
    PiranChessNetV2,
    encode_fen_planes,
    encode_move_vector,
    encode_sacrifice_features,
)
from .schema import (
    FEATURE_SCHEMA_VERSION,
    InferenceRequest,
    InferenceResponse,
    MOVE_CLASSES,
    SUPPORTED_SCHEMA_VERSIONS,
)


def _load_artifact(resolved_dir: Path) -> tuple[str | None, Any, dict[str, Any]]:
    nn_path = resolved_dir / "model.pt"
    gbdt_path = resolved_dir / "model.joblib"
    metadata_path = resolved_dir / "metadata.json"

    metadata = (
        json.loads(metadata_path.read_text(encoding="utf-8"))
        if metadata_path.exists()
        else {
            "model_id": "piran-unloaded",
            "version": "0.0.0",
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "supported_classes": list(MOVE_CLASSES),
        }
    )

    if nn_path.exists():
        ckpt = torch.load(nn_path, map_location="cpu", weights_only=False)
        classes = list(ckpt.get("classes", MOVE_CLASSES))
        feat_mean = np.asarray(ckpt["feat_mean"], dtype=np.float32)
        feat_std = np.asarray(ckpt["feat_std"], dtype=np.float32)
        tabular_dim = int(feat_mean.shape[0])
        model = PiranChessNetV2(num_classes=len(classes), tabular_dim=tabular_dim)
        model.load_state_dict(ckpt["state_dict"])
        model.eval()
        bundle = {
            "model": model,
            "classes": classes,
            "feat_mean": feat_mean,
            "feat_std": feat_std,
            "tabular_dim": tabular_dim,
            "feature_mode": str(ckpt.get("feature_mode", "hybrid")),
        }
        return "nn", bundle, metadata

    if gbdt_path.exists():
        return "gbdt", joblib.load(gbdt_path), metadata

    return None, None, metadata


def create_app(artifact_dir: str | Path | None = None) -> FastAPI:
    resolved_dir = Path(
        artifact_dir
        or os.environ.get("PIRAN_ML_ARTIFACT_DIR", "artifacts/current")
    )
    kind, loaded_model, metadata = _load_artifact(resolved_dir)
    state: dict[str, Any] = {
        "kind": kind,
        "model": loaded_model,
        "metadata": metadata,
    }

    app = FastAPI(title="Piran ML Inference Service", version="0.2.0")

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "model_loaded": state["model"] is not None,
            "model_version": state["metadata"]["version"],
            "model_kind": state["kind"],
        }

    @app.get("/model/current")
    def current_model() -> dict[str, Any]:
        return state["metadata"]

    @app.post("/predict", response_model=InferenceResponse)
    def predict(req: InferenceRequest) -> InferenceResponse:
        if req.feature_schema_version not in SUPPORTED_SCHEMA_VERSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported feature_schema_version `{req.feature_schema_version}`",
            )

        model_obj = state["model"]
        if model_obj is None:
            raise HTTPException(status_code=503, detail="No trained model artifact loaded")

        tab_row = np.array([req.features.to_numeric_row()], dtype=np.float32)

        if state["kind"] == "nn":
            board_t = torch.from_numpy(encode_fen_planes(req.fen_before)).unsqueeze(0)
            move_t = torch.from_numpy(encode_move_vector(req.move_uci)).unsqueeze(0)
            sac_flag, sac_cp = encode_sacrifice_features(req.fen_before, req.move_uci)
            nn_tab = np.concatenate(
                [tab_row, np.array([[sac_flag, sac_cp]], dtype=np.float32)], axis=1
            )[:, : model_obj.get("tabular_dim", 20)]
            if model_obj.get("feature_mode") == "position_only" and nn_tab.shape[1] > 10:
                nn_tab = nn_tab.copy()
                nn_tab[:, 10:18] = 0.0
            tab_norm = (nn_tab - model_obj["feat_mean"]) / model_obj["feat_std"]
            tab_t = torch.from_numpy(tab_norm)
            with torch.no_grad():
                logits = model_obj["model"](board_t, move_t, tab_t)
                probs_arr = torch.softmax(logits, dim=1)[0].numpy()
            class_names = model_obj["classes"]
        else:
            probs_arr = model_obj.predict_proba(tab_row)[0]
            class_names = list(model_obj.classes_)

        probabilities = {cls: 0.0 for cls in MOVE_CLASSES}
        for cls, prob in zip(class_names, probs_arr):
            probabilities[str(cls)] = float(prob)

        return InferenceResponse(
            model_version=str(state["metadata"]["version"]),
            probabilities=probabilities,
        )

    return app


app = create_app()
