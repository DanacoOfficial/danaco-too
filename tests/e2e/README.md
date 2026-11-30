<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# tests/e2e

Testy end-to-end: rdzeń + emulator Androida, rdzeń + maszyna `windows`, rozszerzenie w Playwright.

| Plik | Zawartość |
|---|---|
| `scenariusze/test_s01_s15.py` | scenariusze odbioru S01–S15: część rdzeniowa (działa zawsze: S01, S02, S07, S11, S12, S13, S15a, S15b) i szkielety części urządzeniowych z atrapą platformy |
| `platformy.py` | atrapy platform Android / Windows / rozszerzenie; `wymagaj()` pomija test z opisem, co go włączy; przy jawnie włączonej platformie (`DANACO_TOO_E2E_<P>=1`) bez zarejestrowanego adaptera kończy test **porażką**, nie pominięciem |
| `conftest.py` | ścieżki do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący) |

Uruchomienie (nexus, klaster próbny): `tools/klaster-testowy.sh python -m pytest -q tests/e2e`. Część urządzeniowa włącza się zmiennymi:
`DANACO_TOO_E2E_ANDROID=1`, `DANACO_TOO_E2E_WINDOWS=1`, `DANACO_TOO_E2E_EXTENSION=1` oraz rejestracją adaptera
(`platformy.ANDROID.adapter = …`) przez klienta. Kryteria zaliczenia scenariuszy są w docstringach testów.

## Pominięcie to nie zaliczenie (bramka wydania)

Zestaw urządzeniowy nie może „przechodzić” przez pominięcie testów:

- `PlatformaUrzadzenia.wymagaj()` — gdy `DANACO_TOO_E2E_<PLATFORMA>=1`, a adapter platformy nie jest zarejestrowany, zgłasza `AssertionError` (porażka). Pominięcie (`SkipTest`) zostaje wyłącznie wtedy, gdy platforma nie jest włączona zmienną.
- `tools/ladder.sh release` z `LADDER_EXTENSION=1` uruchamia zestaw rozszerzenia (Playwright, atrapa rdzenia): `pnpm --dir apps/extension install --frozen-lockfile && pnpm --dir apps/extension run build:e2e && pnpm --dir apps/extension run e2e --reporter=list,junit` (wynik junit: `artifacts/test-runs/release/<sha>-rozszerzenie.xml`), po czym **liczy elementy `skipped` w junit — wartość > 0 jest błędem kroku**. Brak pliku junit też jest błędem.
- `LADDER_ANDROID=1` i `LADDER_WINDOWS=1` uruchamiają `tests/e2e` z odpowiednią zmienną `DANACO_TOO_E2E_<P>=1`; do czasu rejestracji adaptera kończy się to porażką, co jest zamierzone: bramka nie może zostać zaliczona bez klienta.
