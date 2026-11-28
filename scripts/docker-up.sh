#!/usr/bin/env bash
# Build the CUDA base image and start the stack (no make required).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ собираю базовый образ CUDA 12.8 (несколько минут)"
docker build -f Dockerfile.base -t windcone-base:local .

echo "→ собираю движок и веб, поднимаю сервисы"
docker compose up -d --build

echo
docker compose ps
cat <<'EOF'

готово. дальше:

  docker compose run --rm app windcone init --model aurora-1.5-6h
  open http://localhost:8080

EOF
