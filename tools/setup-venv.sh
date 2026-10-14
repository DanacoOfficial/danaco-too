#!/usr/bin/env bash
# Tworzy lokalne środowisko wirtualne .venv (ignorowane przez git) i instaluje rdzeń z zależnościami testowymi.
# Zależności instalowane są wyłącznie w .venv. Na danaco-server brak pip/ensurepip — użyj nexusa (uv).
set -eu
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN"

if command -v uv > /dev/null 2>&1; then
  uv venv --python "${PYTHON_WERSJA:-3.13}" .venv
  uv pip install --python .venv/bin/python -e "services/core[dev]" -e services/worker
else
  "${PYTHON_BAZOWY:-python3}" -m venv .venv
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -e "services/core[dev]" -e services/worker
fi
.venv/bin/python --version
echo "gotowe: .venv"
