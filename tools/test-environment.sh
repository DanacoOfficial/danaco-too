#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/test-environment.sh
# Responsibility:   Prepares the Python environment of the tests in the project build directory from the declared dependencies.
# Dependencies:     tools/config.sh, services/core/pyproject.toml, services/worker/pyproject.toml
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Tworzy środowisko testów Pythona w katalogu DANACO_TOO_TEST_VENV (domyślnie build/test-venv w repozytorium, poza gitem) i instaluje
# rdzeń z grupą dev oraz worker z deklaracji pyproject.toml. Środowisko produkcyjne (venv-too) nie jest ruszane. Wywołanie jest idempotentne:
# odcisk deklaracji zależności zapisany w środowisku decyduje, czy trzeba je odtworzyć. Na standardowe wyjście trafia ścieżka interpretera.
#   tools/test-environment.sh
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
. "$ROOT/tools/config.sh" || exit 2

DECLARATIONS=(services/core/pyproject.toml services/worker/pyproject.toml)
FINGERPRINT="$(cat "${DECLARATIONS[@]}" | sha256sum | cut -d' ' -f1)-$DANACO_TOO_PYTHON_VERSION"
ENVIRONMENT="$DANACO_TOO_TEST_VENV"
STAMP="$ENVIRONMENT/.danaco-too-dependencies"

if [ ! -x "$ENVIRONMENT/bin/python" ] || [ "$(cat "$STAMP" 2> /dev/null)" != "$FINGERPRINT" ]; then
  rm -rf "$ENVIRONMENT"
  mkdir -p "$(dirname "$ENVIRONMENT")"
  if command -v uv > /dev/null 2>&1; then
    uv venv --quiet --python "$DANACO_TOO_PYTHON_VERSION" "$ENVIRONMENT" >&2
    uv pip install --quiet --python "$ENVIRONMENT/bin/python" -e "services/core[dev]" -e services/worker >&2
  else
    "$DANACO_TOO_PYTHON_BASE" -m venv "$ENVIRONMENT" >&2
    "$ENVIRONMENT/bin/python" -m pip install --quiet --disable-pip-version-check -e "services/core[dev]" -e services/worker >&2
  fi
  printf '%s\n' "$FINGERPRINT" > "$STAMP"
fi
printf '%s\n' "$ENVIRONMENT/bin/python"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
