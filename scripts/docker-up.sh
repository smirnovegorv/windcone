#!/usr/bin/env bash
# Build both images, download the weights once, start the stack.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ базовый образ: python + torch (несколько минут)"
docker build -f Dockerfile.base -t windcone-base:local .

echo "→ образы движка и веба"
docker compose build

echo "→ веса Aurora 1.5 (4,8 ГБ, только в первый раз)"
docker compose run --rm app windcone init --model aurora-1.5-6h

echo "→ запуск"
docker compose up -d

echo
docker compose ps
cat <<'EOF'

готово: http://localhost:8080

первый прогноз — кнопка «Обновить» на странице, или из терминала:
  docker compose run --rm app windcone run --model aurora-1.5-6h --days 1 --source ifs

EOF
