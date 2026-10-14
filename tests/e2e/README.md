# tests/e2e

Testy end-to-end: rdzeń + emulator Androida, rdzeń + maszyna `windows`, rozszerzenie w Playwright (PC3 §T2.1, T4.4).

| Plik | Zawartość |
|---|---|
| `scenariusze/test_s01_s15.py` | scenariusze odbioru S01–S15: część rdzeniowa (działa zawsze: S01, S02, S07, S11, S12, S13, S15a, S15b) i szkielety części urządzeniowych z atrapą platformy |
| `platformy.py` | atrapy platform Android / Windows / rozszerzenie; `wymagaj()` pomija test z opisem, co go włączy |
| `conftest.py` | ścieżki do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący) |

Uruchomienie (nexus, klaster próbny): `tools/klaster-testowy.sh python -m pytest -q tests/e2e`. Część urządzeniowa włącza się po scaleniu klienta:
`DANACO_TOO_E2E_ANDROID=1` (C2), `DANACO_TOO_E2E_WINDOWS=1` (C3), `DANACO_TOO_E2E_EXTENSION=1` (C4) oraz rejestracją adaptera
(`platformy.ANDROID.adapter = …`) przez fazę dostarczającą klienta. Kryteria zaliczenia scenariuszy są w docstringach testów (kopia T4.4).
Regresja wizualna (`tests/e2e/visual/`) i dostępność powstają w C6.6–C6.7.
