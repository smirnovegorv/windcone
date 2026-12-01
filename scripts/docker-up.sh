#!/usr/bin/env bash
# Pull the published images (or build them from source with --build), download
# the Aurora weights once, and start the stack.
set -euo pipefail
cd "$(dirname "$0")/.."

mode="pull"
for arg in "$@"; do
  case "$arg" in
    --build|-b) mode="build" ;;
    -h|--help)
      cat <<'EOF'
usage: scripts/docker-up.sh [--build]

  no flag   pull ghcr.io images, download Aurora weights, start the stack
  --build   build the base, engine and web images from this checkout
EOF
      exit 0
      ;;
    *)
      echo "unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

# The base file is always named explicitly: an exported COMPOSE_FILE could
# otherwise pull in the build overlay and make `up` build a missing image.
compose=(docker compose -f compose.yaml)
if [ "$mode" = "build" ]; then
  echo "→ базовый образ: python + torch (несколько минут)"
  docker build -f Dockerfile.base -t windcone-base:local .

  compose=(docker compose -f compose.yaml -f compose.build.yaml)
  echo "→ образы движка и веба"
  "${compose[@]}" build
else
  echo "→ готовые образы:"
  echo "    ${WINDCONE_REGISTRY:-ghcr.io/smirnovegorv}/windcone-engine:${WINDCONE_TAG:-latest}"
  echo "    ${WINDCONE_REGISTRY:-ghcr.io/smirnovegorv}/windcone-web:${WINDCONE_TAG:-latest}"
  if ! "${compose[@]}" pull; then
    echo "не удалось скачать образы: проверьте WINDCONE_TAG/WINDCONE_REGISTRY" >&2
    echo "или соберите их из исходников: ./scripts/docker-up.sh --build" >&2
    exit 1
  fi
fi

echo "→ веса Aurora 1.5 (4,8 ГБ, только в первый раз)"
"${compose[@]}" run --rm app windcone init --model aurora-1.5-6h

echo "→ запуск"
"${compose[@]}" up -d

echo
"${compose[@]}" ps
cat <<'EOF'

готово: http://localhost:8080

первый прогноз — кнопка «Обновить» на странице, или из терминала:
  docker compose run --rm app windcone run --model aurora-1.5-6h --days 1 --source ifs

EOF
