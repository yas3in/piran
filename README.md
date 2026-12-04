# Piran (پیران) — Chess Analysis Platform

Independent web-based chess analysis platform inspired by Chess.com Game Review.

## Architecture

- **Backend**: Rust (`axum`, `sqlx`, PostgreSQL, Redis)
- **Chess Engine**: Stockfish via UCI (`EngineAnalyzer` seam)
- **Classification**: Hybrid rule-based + dedicated ML model (Python training → ONNX / independent inference seam)
- **Frontend**: React + TypeScript + Vite + Tailwind CSS

## Documentation

- [Domain Glossary](./GLOSSARY.md)
- [Architecture Decision Records](./docs/adr/)
- [Coding Standards](./CODING_STANDARDS.md)
- [Product & Technical Specification](./docs/SPEC.md)
