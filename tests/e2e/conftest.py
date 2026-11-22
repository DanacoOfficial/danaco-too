# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Konfiguracja testów E2E: dostęp do pomocnika integracyjnego rdzenia i do atrap."""

import sys
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[2]
for sciezka in (KORZEN / "tests" / "integration" / "core", KORZEN / "tests" / "e2e", KORZEN / "tools"):
    if str(sciezka) not in sys.path:
        sys.path.insert(0, str(sciezka))
