---
status: accepted
---

# 0001 — Rust (Axum), PostgreSQL (sqlx), and Redis Backend Stack

We will build the Piran backend in Rust using `axum` for HTTP/REST, PostgreSQL via `sqlx` for relational persistence, and Redis for caching and job coordination, orchestrated locally with Docker Compose.

## Considered Options

- **Axum + PostgreSQL + Redis (Chosen)**: Strong async ecosystem (`tokio`/`tower`), compile-time-checked SQL queries (`sqlx`), production-grade relational modeling for games/moves/models, and Redis for engine-eval caching and worker queues.
- **Axum + SQLite + In-memory Queue**: Faster initial zero-Docker setup, but requires a costly migration once concurrent analysis workers, JSONB queries, and multi-process caching are introduced.
- **Actix-Web + PostgreSQL + Redis**: Mature performance, but `axum` integrates more cleanly with the `tokio`/`tower` middleware ecosystem and keeps handler ergonomics simpler.

## Consequences

- Local development requires Docker (or local Postgres/Redis instances) for full integration tests, while pure domain/engine/classifier unit tests remain fast and database-free.
- All schema changes are managed as versioned SQL migrations under `backend/migrations/`.
