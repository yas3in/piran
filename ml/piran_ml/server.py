from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException

from .schema import FEATURE_SCHEMA_VERSION, InferenceRequest, InferenceResponse, MOVE_CLASSES


def create_app(artifact_dir: str | Path | None = None) -> FastAPI:
    resolved_dir = Path(
        artifact_dir
        or os.environ.get("PIRAN_ML_ARTIFACT_DIR", "artifacts/current")
    )

    model_path = resolved_dir / "model.joblib"
    metadata_path = resolved_dir / "metadata.json"

    state: dict[str, Any] = {
        "model": joblib.load(model_path) if model_path.exists() else None,
        "metadata": (
            json.loads(metadata_path.read_text(encoding="utf-8"))
            if metadata_path.exists()
            else {
                "model_id": "piran-gbdt-unloaded",
                "version": "0.0.0",
                "feature_schema_version": FEATURE_SCHEMA_VERSION,
                "supported_classes": list(MOVE_CLASSES),
            }
        ),
    }

    app = FastAPI(title="Piran ML Inference Service", version="0.1.0")

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "model_loaded": state["model"] is not None,
            "model_version": state["metadata"]["version"],
        }

    @app.get("/model/current")
    def current_model() -> dict[str, Any]:
        return state["metadata"]

    @app.post("/predict", response_model=InferenceResponse)
    def predict(req: InferenceRequest) -> InferenceResponse:
        if req.feature_schema_version != FEATURE_SCHEMA_VERSION:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported feature_schema_version `{req.feature_schema_version}`",
            )

        model = state["model"]
        if model is None:
            raise HTTPException(status_code=503, detail="No trained model artifact loaded")

        row = np.array([req.features.to_numeric_row()], dtype=np.float32)
        probs_arr = model.predict_proba(row)[0]
        class_names = list(model.classes_)

        probabilities = {cls: 0.0 for cls in MOVE_CLASSES}
        for cls, prob in zip(class_names, probs_arr):
            probabilities[str(cls)] = float(prob)

        return InferenceResponse(
            model_version=str(state["metadata"]["version"]),
            probabilities=probabilities,
        )

    return app


app = create_app()
