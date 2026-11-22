#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Tworzy lokalne środowisko wirtualne .venv (ignorowane przez git) i instaluje rdzeń z zależnościami testowymi.
# Zależności instalowane są wyłącznie w .venv.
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
