---
status: accepted
---

# 0002 — Isolate Chess Engine (UCI) and ML Inference Behind Explicit Seams

The Rust backend will interact with Stockfish exclusively through an `EngineAnalyzer` seam speaking UCI over an isolated child process, and with the Machine Learning model exclusively through a `MoveClassifierModel` seam accepting a `FeatureVector` and returning class probabilities.

## Considered Options

- **Direct UCI + Embedded ML Training in Rust**: Rejected because ML research/training ecosystems (LightGBM, XGBoost, CatBoost, calibration, evaluation) live in Python, and tight coupling would lock Piran to one engine binary or one ML runtime.
- **Explicit Seams with Swappable Adapters (Chosen)**:
  - `EngineAnalyzer` seam: `StockfishUciAdapter` for production, `FakeEngineAdapter` for deterministic tests without spawning Stockfish. No classification logic is allowed inside the engine adapter.
  - `MoveClassifierModel` seam: `RuleFallbackModel` in Phases 1–3, later swapped for an ONNX Runtime (`ort`) adapter or an independent HTTP/gRPC Python inference adapter trained offline in Python.

## Consequences

- Training and inference stay strictly separated; no model training runs inside the request or analysis worker path.
- Both Stockfish versions and ML model versions can be upgraded, A/B tested, or rolled back independently, and every `AnalysisJob` records both `engine_version` and `model_version`.
