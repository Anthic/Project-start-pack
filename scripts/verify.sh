#!/usr/bin/env bash
# Generic verification. Add your project's real commands here.
set -euo pipefail
run() { echo "▶ $*"; "$@"; }
has_script() { [ "$(node -p "Object.keys(require('./package.json').scripts||{}).includes('$1')")" = "true" ]; }

if [ -f package.json ]; then
  for s in lint typecheck test build; do
    if has_script "$s"; then run npm run "$s"; else echo "⚠ skipped: no '$s' script"; fi
  done
fi

if [ -f pyproject.toml ] || [ -f requirements.txt ]; then
  command -v ruff   >/dev/null && run ruff check .
  command -v pytest >/dev/null && run pytest -q
fi

echo "✔ verify finished"