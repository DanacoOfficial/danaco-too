#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/setup-venv.sh
# Responsibility:   Implements setup-venv.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Tworzy lokalne środowisko wirtualne .venv (ignorowane przez git) i instaluje rdzeń z zależnościami testowymi.
# Zależności instalowane są wyłącznie w .venv.
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
. "$ROOT/tools/config.sh"

if command -v uv > /dev/null 2>&1; then
  uv venv --python "$DANACO_TOO_PYTHON_VERSION" .venv
  uv pip install --python .venv/bin/python -e "services/core[dev]" -e services/worker
else
  "$DANACO_TOO_PYTHON_BASE" -m venv .venv
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -e "services/core[dev]" -e services/worker
fi
.venv/bin/python --version
echo "gotowe: .venv"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
