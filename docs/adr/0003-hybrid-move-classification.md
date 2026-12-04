---
status: accepted
---

# 0003 — Hybrid Move Classification with Explainable Reasons

Final Move Classifications will be produced by a Hybrid Classification Engine that combines deterministic engine/tactical rules with calibrated ML model probabilities, rather than trusting either fixed CPL thresholds or raw ML predictions alone.

## Considered Options

- **Pure CPL Thresholds**: Simple and transparent, but fails to capture nuanced Chess.com Game Review categories (`Brilliant`, `Great`, `Miss`) and position-dependent context.
- **Pure ML Prediction**: Learns patterns from reviewed games, but can produce chess-illogical labels (e.g., calling a blunder "Brilliant" or missing a forced mate) and lacks deterministic guardrails.
- **Hybrid Classification with Structured Reasons (Chosen)**: The ML model provides calibrated class probabilities while deterministic rules validate engine strength, sacrifices, forced moves, and missed tactics. Every classified ply stores structured `ClassificationReason` entries indicating which parts came from rules vs. the ML model.

## Consequences

- Phases 1–3 ship with deterministic baseline rules behind the hybrid seam (`Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`), and Phases 5–6 plug in the trained ML model and advanced tactical checks (`Brilliant`, `Great`, `Miss`) without changing callers or the database contract.
- Raw engine evaluations are always preserved separately from classifications so games can be reclassified when models improve.
