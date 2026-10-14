"""Konfiguracja testów E2E: dostęp do pomocnika integracyjnego rdzenia i do atrap."""

import sys
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[2]
for sciezka in (KORZEN / "tests" / "integration" / "core", KORZEN / "tests" / "e2e", KORZEN / "tools"):
    if str(sciezka) not in sys.path:
        sys.path.insert(0, str(sciezka))
