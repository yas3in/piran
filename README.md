# Piran (پیران) — Chess Analysis Platform

Independent web-based chess analysis platform inspired by Chess.com Game Review.

## Architecture

- **Backend**: Rust (`axum`, `sqlx`, PostgreSQL, Redis)
- **Chess Engine**: Stockfish via UCI (`EngineAnalyzer` seam)
- **Classification**: Hybrid rule-based + dedicated ML model (Python training → ONNX / independent inference seam)
- **Frontend**: React + TypeScript + Vite + Tailwind CSS

## Quick Start

Run the full app (Backend + Frontend + ML Inference if trained) with a single command:

```bash
./scripts/dev.sh
# or: make dev
```

Collect & train the ML model from Chess.com games with a single command:

```bash
./scripts/train_ml.sh yas3in_official
# or: make train USER=yas3in_official
```

## Documentation

- [Domain Glossary](./GLOSSARY.md)
- [Architecture Decision Records](./docs/adr/)
- [Coding Standards](./CODING_STANDARDS.md)
- [Product & Technical Specification](./docs/SPEC.md)
