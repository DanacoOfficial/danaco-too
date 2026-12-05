# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wspólna konfiguracja testów bezpieczeństwa: dostęp do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT / "tests" / "integration" / "core", ROOT / "tests" / "security"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))
