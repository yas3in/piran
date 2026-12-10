#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ML_DIR="$ROOT_DIR/ml"
MAX_PLAYERS="${MAX_PLAYERS:-100}"
MAX_GAMES="${MAX_GAMES:-10}"
MAX_ARCHIVES="${MAX_ARCHIVES:-6}"
MIN_ELO="${MIN_ELO:-1000}"
DEPTH="${DEPTH:-10}"
WORKERS="${WORKERS:-4}"
EPOCHS="${EPOCHS:-18}"
BATCH_SIZE="${BATCH_SIZE:-512}"
OUT_FILE="$ML_DIR/data/labeled_games.jsonl"

cd "$ML_DIR"

if [[ ! -x ".venv/bin/python" ]]; then
  echo "Setting up Python virtual environment in ml/.venv ..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

echo "Collecting Chess.com >${MIN_ELO} Elo dataset (max_players=$MAX_PLAYERS, max_games=$MAX_GAMES, depth=$DEPTH, workers=$WORKERS)..."
.venv/bin/python -m piran_ml.collect \
  --leaderboard live_blitz live_bullet daily live_rapid \
  --titled FM CM NM IM \
  --countries IR US DE IN GB \
  --min-elo "$MIN_ELO" \
  --sample-pool-size 120 \
  --reviewed-only \
  --max-players "$MAX_PLAYERS" \
  --max-games "$MAX_GAMES" \
  --max-archives "$MAX_ARCHIVES" \
  --depth "$DEPTH" \
  --workers "$WORKERS" \
  --out "$OUT_FILE"

echo "Training ~2M-parameter PiranChessNetV2 model..."
.venv/bin/python -m piran_ml.train \
  --dataset "$OUT_FILE" \
  --out "$ML_DIR/artifacts/current" \
  --version "2.0.0" \
  --dataset-version "v2" \
  --model-type nn \
  --epochs "$EPOCHS" \
  --batch-size "$BATCH_SIZE"

echo "Done! Model saved to $ML_DIR/artifacts/current"
