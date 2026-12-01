#!/usr/bin/env bash
# One-command health check: tests, offline forecast, API and a map tile.
set -euo pipefail
cd "$(dirname "$0")/.."

# shellcheck disable=SC1091
source .venv/bin/activate

export WINDCONE_DATA="${WINDCONE_DATA:-$PWD/data}"
port="${WINDCONE_TEST_PORT:-8123}"

echo "→ тесты"
python -m pytest -q

echo
echo "→ движки"
windcone models

echo
echo "→ офлайн-прогноз (baseline, без весов и сети)"
windcone run --model persistence --days 1 >/dev/null
windcone runs

echo
echo "→ API и тайл"
windcone serve --port "$port" >/dev/null 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT

for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

health=$(curl -fsS "http://127.0.0.1:$port/health")
run_id=$(curl -fsS "http://127.0.0.1:$port/v1/runs" \
  | python -c 'import json,sys; print(json.load(sys.stdin)["runs"][0]["run_id"])')
tile_bytes=$(curl -fsS "http://127.0.0.1:$port/v1/runs/$run_id/tiles/t2m/0/2/2/1.png" | wc -c)
point=$(curl -fsS "http://127.0.0.1:$port/v1/runs/$run_id/point?lat=59.85&lon=30.14" \
  | python -c 'import json,sys; d=json.load(sys.stdin); print(str(d["lat"]) + ", " + str(d["lon"]))')

python - "$health" "$tile_bytes" "$point" <<'PY'
import json
import sys

health = json.loads(sys.argv[1])
gpu = (health.get("gpu") or {}).get("name", "нет")
print(f"  health: {health['status']} · GPU: {gpu}")
print(f"  тайл: {sys.argv[2]} байт · точка: {sys.argv[3]}")
PY

echo
echo "проверка пройдена"
