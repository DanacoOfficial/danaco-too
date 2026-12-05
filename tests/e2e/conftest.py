# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Konfiguracja testów E2E: dostęp do pomocnika integracyjnego rdzenia i do atrap."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT / "tests" / "integration" / "core", ROOT / "tests" / "e2e", ROOT / "tools"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))
