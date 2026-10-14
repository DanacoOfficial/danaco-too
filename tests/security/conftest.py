"""Wspólna konfiguracja testów bezpieczeństwa: dostęp do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący)."""

import sys
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[2]
for sciezka in (KORZEN / "tests" / "integration" / "core", KORZEN / "tests" / "security"):
    if str(sciezka) not in sys.path:
        sys.path.insert(0, str(sciezka))
