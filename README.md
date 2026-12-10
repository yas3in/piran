# Piran (پیران) — Chess AI Ecosystem

Chess analysis platform and independent chess engine built around two decoupled AI systems sharing a Rust chess core (`shakmaty`).

## Architecture

- **Chess Move Analyzer (`ml/` + `backend/src/classifier.rs`)**: Hybrid engine analysis (`Stockfish MultiPV=3`) + calibrated Expected Points rules + `PiranChessNetV2` (`2.00M` params, PyTorch + Focal Loss).
- **Independent Chess Engine (`backend/src/piran_engine.rs`, `backend/src/bin/piran_uci.rs`)**: Standalone CPU search engine (`Alpha-Beta`, `PVS`, `Iterative Deepening`, `Transposition Table`, `Quiescence`, `NMP`, `LMR`, `Tapered HCE`) with full **UCI** protocol support.
- **Backend**: Rust (`axum`, `sqlx`, PostgreSQL)
- **Frontend**: React + TypeScript + Vite + Tailwind CSS

## Quick Start

Run the full app (Backend + Frontend + ML Inference if trained):

```bash
./scripts/dev.sh
# or: make dev
```

Run the standalone UCI engine binary:

```bash
cd backend && cargo run --release --bin piran_uci
```

Clean dataset & train `PiranChessNetV2` with Focal Loss:

```bash
cd ml && .venv/bin/python -m piran_ml.train \
  --dataset data/labeled_games.jsonl \
  --out artifacts/current \
  --version 2.2.0 --dataset-version v2.2 \
  --model-type nn --loss focal --clean-dataset
```

## Documentation

- [Technical Deep Dive (Persian)](./docs/TECHNICAL_DEEP_DIVE.md)
- [Model Benchmark & Engine Report (Persian)](./docs/MODEL_BENCHMARK.md)
- [Product & Technical Specification](./docs/SPEC.md)
- [Domain Glossary](./GLOSSARY.md)
- [Architecture Decision Records](./docs/adr/)
- [Coding Standards](./CODING_STANDARDS.md)
