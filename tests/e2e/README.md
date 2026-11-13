# tests/e2e

Testy end-to-end: rdzeń + emulator Androida, rdzeń + maszyna `windows`, rozszerzenie w Playwright (PC3 §T2.1, T4.4).

| Plik | Zawartość |
|---|---|
| `scenariusze/test_s01_s15.py` | 15 scenariuszy odbioru: część rdzeniowa (działa zawsze: rejestracja kodem jednorazowym, rozmowa tekstowa, start agenta, strona z poleceniem w treści, przejście telefon–komputer, odwołanie urządzenia, odporność na SMS z poleceniem i kolejka offline) i szkielety części urządzeniowych z atrapą platformy |
| `platformy.py` | atrapy platform Android / Windows / rozszerzenie; `wymagaj()` pomija test z opisem, co go włączy; przy jawnie włączonej platformie (`DANACO_TOO_E2E_<P>=1`) bez zarejestrowanego adaptera kończy test **porażką**, nie pominięciem |
| `conftest.py` | ścieżki do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący) |

Uruchomienie (nexus, klaster próbny): `tools/klaster-testowy.sh python -m pytest -q tests/e2e`. Część urządzeniowa włącza się po scaleniu klienta:
`DANACO_TOO_E2E_ANDROID=1` (faza „klient Android”), `DANACO_TOO_E2E_WINDOWS=1` (faza „klient Windows”), `DANACO_TOO_E2E_EXTENSION=1` (faza „rozszerzenie przeglądarki”) oraz rejestracją adaptera
(`platformy.ANDROID.adapter = …`) przez fazę dostarczającą klienta. Kryteria zaliczenia scenariuszy są w docstringach testów (kopia T4.4).
Regresja wizualna (`tests/e2e/visual/`) i dostępność powstają w fazie „testy bezpieczeństwa, wydajności i E2E”.

## Pominięcie to nie zaliczenie (bramka wydania)

Zestaw urządzeniowy nie może „przechodzić” przez pominięcie testów:

- `PlatformaUrzadzenia.wymagaj()` — gdy `DANACO_TOO_E2E_<PLATFORMA>=1`, a adapter platformy nie jest zarejestrowany, zgłasza `AssertionError` (porażka). Pominięcie (`SkipTest`) zostaje wyłącznie wtedy, gdy platforma nie jest włączona zmienną.
- `tools/ladder.sh release` z `LADDER_EXTENSION=1` uruchamia zestaw rozszerzenia (Playwright, atrapa rdzenia): `pnpm --dir apps/extension install --frozen-lockfile && pnpm --dir apps/extension run build:e2e && pnpm --dir apps/extension run e2e --reporter=list,junit` (wynik junit: `artifacts/test-runs/release/<sha>-rozszerzenie.xml`), po czym **liczy elementy `skipped` w junit — wartość > 0 jest błędem kroku**. Brak pliku junit też jest błędem.
- `LADDER_ANDROID=1` i `LADDER_WINDOWS=1` uruchamiają `tests/e2e` z odpowiednią zmienną `DANACO_TOO_E2E_<P>=1`; do czasu rejestracji adaptera (fazy „klient Android” lub „klient Windows”) kończy się to porażką, co jest zamierzone: bramka nie może zostać zaliczona bez klienta.
