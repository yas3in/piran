#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ML_DIR="$ROOT_DIR/ml"
USERS=("${@:-yas3in_official}")
MAX_GAMES="${MAX_GAMES:-20}"
DEPTH="${DEPTH:-12}"
OUT_FILE="$ML_DIR/data/labeled_games.jsonl"

cd "$ML_DIR"

if [[ ! -x ".venv/bin/python" ]]; then
  echo "Setting up Python virtual environment in ml/.venv ..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

for user in "${USERS[@]}"; do
  echo "Collecting & labeling games for '$user' (max_games=$MAX_GAMES, depth=$DEPTH)..."
  .venv/bin/python -m piran_ml.collect \
    --username "$user" \
    --max-games "$MAX_GAMES" \
    --depth "$DEPTH" \
    --out "$OUT_FILE"
done

echo "Training GBDT model..."
.venv/bin/python -m piran_ml.train \
  --dataset "$OUT_FILE" \
  --out "$ML_DIR/artifacts/current" \
  --version "1.0.0"

echo "Done! Model saved to $ML_DIR/artifacts/current"
