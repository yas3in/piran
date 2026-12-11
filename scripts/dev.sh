#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIDS=()

cleanup() {
  echo ""
  echo "Stopping Piran services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# 1. Start ML Inference Service if venv exists and artifact is trained
if [[ -x "$ROOT_DIR/ml/.venv/bin/uvicorn" && ( -f "$ROOT_DIR/ml/artifacts/current/model.pt" || -f "$ROOT_DIR/ml/artifacts/current/model.joblib" ) ]]; then
  echo "[1/3] Starting ML Inference Service on http://localhost:8001 ..."
  (
    cd "$ROOT_DIR/ml"
    PIRAN_ML_ARTIFACT_DIR="$ROOT_DIR/ml/artifacts/current" \
      .venv/bin/uvicorn piran_ml.server:app --host 0.0.0.0 --port 8001
  ) &
  PIDS+=("$!")
  export ML_SERVICE_URL="http://localhost:8001"
else
  echo "[1/3] Private ML service not present; using built-in Piran HalfKA engine & RuleFallbackModel."
fi

# 2. Start Rust Backend
echo "[2/3] Starting Rust Backend on http://localhost:8080 ..."
(
  cd "$ROOT_DIR/backend"
  cargo run
) &
PIDS+=("$!")

# 3. Start React Frontend
echo "[3/3] Starting React Frontend on http://localhost:5173 ..."
(
  cd "$ROOT_DIR/frontend"
  if [[ ! -d node_modules ]]; then
    pnpm install
  fi
  pnpm dev
) &
PIDS+=("$!")

echo ""
echo "Piran is running!"
echo "  Frontend: http://localhost:5173"
echo "  Backend:  http://localhost:8080/api/v1/health"
echo "Press Ctrl+C to stop all services."
wait
