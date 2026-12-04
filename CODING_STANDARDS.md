# Piran Coding Standards

These standards apply to all code in this repository and serve as the baseline for code reviews.

## 1. Architecture & Module Design

- **Deep modules**: Prefer small, clear interfaces hiding substantial implementation. Avoid pass-through wrappers that fail the deletion test.
- **Real seams only**: Introduce a trait/interface seam when at least two concrete adapters exist (e.g., production + fake/alternative implementation).
- **Strict separation of concerns**:
  - `engine` (UCI adapter) must contain **zero** move-classification or feature-engineering logic.
  - `classifier` must not invoke Stockfish directly; it operates on extracted features, engine evaluations, and ML predictions.
  - `ml_client` must not depend on any ML training library; it exchanges `FeatureVector` and class probability distributions.
  - `api` handlers stay thin: validate input, call domain modules, map errors to HTTP responses.
- **Domain language**: Use exact terms from [GLOSSARY.md](./GLOSSARY.md). Avoid synonyms listed under `_Avoid_`.

## 2. Rust (Backend)

- **Error handling**: Use typed domain errors (`thiserror`) inside modules; convert to structured HTTP error responses at the `api` seam. Never use `.unwrap()` or `.expect()` in production request/worker paths.
- **Domain types over primitives**: Wrap domain identifiers (`GameId`, `JobId`), scores (`Centipawns`, `ExpectedPoints`), and enums (`MoveClassification`, `AnalysisLevel`) in dedicated types instead of raw strings or unchecked integers.
- **Perspective explicitness**: Every evaluation and CPL function must document and enforce whose perspective (White vs. side-to-move) it uses.
- **Async & resources**: Any external process (Stockfish) must enforce timeouts and guarantee cleanup on drop, cancellation, or error.
- **Formatting & lints**: Code must pass `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test`.

## 3. TypeScript & React (Frontend)

- **Strict TypeScript**: `strict: true` enabled; no `any` in application code.
- **API isolation**: All HTTP requests and DTOs live in `src/api/` and `src/types/`. UI components never call `fetch` directly.
- **State clarity**: Server state is managed via TanStack Query; local UI/review navigation state (selected ply, board orientation, theme) via Zustand.
- **Accessibility, i18n & responsiveness**: Desktop and mobile layouts must keep the chessboard primary; support Dark/Light themes and **bilingual English/Persian (EN/FA)** UI with dynamic `dir="ltr"` / `dir="rtl"` and RTL-safe spacing (`ms-*`/`me-*` or logical CSS properties).
- **Checks**: Code must pass `pnpm typecheck` and `pnpm build`.

## 4. Testing

- **Test through the interface**: Test modules through their public interface at the seam using fake adapters (e.g., `FakeEngineAdapter`), not by reaching into private helpers.
- **Deterministic tests**: Unit tests must not depend on network access, wall-clock races, or an installed Stockfish binary.
- **No data leakage in ML**: Dataset splits must always group by `Game`, never by individual `Ply`.

## 5. Git & Pull Requests

- Follow Conventional Commits (`type(scope): imperative summary`, referencing `Refs: #<issue>`).
- One issue per branch and PR; keep PRs focused and reviewable.
- Never commit secrets, `.env` files, build artifacts, or raw datasets.
- Never merge without explicit code review approval.
