#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ML_DIR="$ROOT_DIR/ml"
CATEGORIES=("${@:-live_rapid}")
MAX_PLAYERS="${MAX_PLAYERS:-30}"
MAX_GAMES="${MAX_GAMES:-10}"
MAX_ARCHIVES="${MAX_ARCHIVES:-12}"
DEPTH="${DEPTH:-10}"
WORKERS="${WORKERS:-4}"
OUT_FILE="$ML_DIR/data/labeled_games.jsonl"

cd "$ML_DIR"

if [[ ! -x ".venv/bin/python" ]]; then
  echo "Setting up Python virtual environment in ml/.venv ..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

echo "Collecting reviewed leaderboard games (${CATEGORIES[*]}, max_players=$MAX_PLAYERS, max_games=$MAX_GAMES, depth=$DEPTH, workers=$WORKERS)..."
.venv/bin/python -m piran_ml.collect \
  --leaderboard "${CATEGORIES[@]}" \
  --reviewed-only \
  --max-players "$MAX_PLAYERS" \
  --max-games "$MAX_GAMES" \
  --max-archives "$MAX_ARCHIVES" \
  --depth "$DEPTH" \
  --workers "$WORKERS" \
  --out "$OUT_FILE"

echo "Training GBDT model..."
.venv/bin/python -m piran_ml.train \
  --dataset "$OUT_FILE" \
  --out "$ML_DIR/artifacts/current" \
  --version "1.0.0"

echo "Done! Model saved to $ML_DIR/artifacts/current"
