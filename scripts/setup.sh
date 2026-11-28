#!/usr/bin/env bash
# Create .venv and install windcone with its engines.
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python3}"

if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "не найден $PYTHON; установите python 3.11+ и повторите" >&2
  exit 1
fi

if [ ! -d .venv ]; then
  echo "→ создаю .venv"
  "$PYTHON" -m venv .venv
fi

# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip >/dev/null
echo "→ устанавливаю windcone и Earth2Studio (несколько минут, ~6 ГБ)"
python -m pip install -e ".[engines]"

cat <<'EOF'

готово. команды появляются в .venv/bin:

  source .venv/bin/activate
  ./scripts/check.sh

EOF
