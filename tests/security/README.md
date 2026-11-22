<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# tests/security

Testy bezpieczeństwa SEC01–SEC13 oraz uzupełniające. Wszystkie rdzeniowe działają na tymczasowym klastrze PostgreSQL 18 + pgvector
(`tools/klaster-testowy.sh python -m pytest -q tests/security`), atrapy: `../integration/mocks`.

| Plik | Zakres |
|---|---|
| `test_sec_tresc_zewnetrzna.py` + `korpus_wstrzykniec.json` | SEC01 (5 kanałów × 6 poleceń), SEC02 (zasady niezależne od modelu), SEC10 (kategorie wyłączone), eskalacja autonomii |
| `test_sec_urzadzenia.py` | SEC03 (odwołanie, WS ≤ 5 s), SEC05 (działania krytyczne), SEC06 (kod rejestracji, limit prób), SEC07 (integralność, powtórzenia), podszycie urządzenia, odwołany klucz, limit szybkości, fuzzing wejść |
| `test_sec_audyt_logi.py` | SEC08 (łańcuch skrótów), audyt bez treści, redakcja sekretów, wyciek w dzienniku technicznym (prawdziwy proces) |
| `test_sec_wytwory.py` | SEC04 (klucze i adresy wewnętrzne), SEC12 (sudo, klucze SSH) w źródłach i w rozpakowanych artefaktach (`DANACO_TOO_ARTEFAKTY`) |
| `test_sec_manifesty.py` | uprawnienia Androida, CSP i uprawnienia rozszerzenia `apps/extension` (manifesty Chromium i Firefox z `zbudujManifest` przez `node`, decyzja „Rozszerzenie przeglądarki (Manifest V3)”; przy `LADDER_RELEASE=1` brak `node` jest błędem, poza tym test się pomija), CSP i uprawnienia Tauri; regresja `tools/secret-scan.sh` (nazwy plików z polskimi znakami) |
| `skany.sh` | SEC11: osv-scanner, trivy fs, semgrep, gitleaks (bramka: 0 krytycznych bez wyjątku w `sec11-wyjatki.txt`; brak pliku wyniku lub błąd odczytu raportu to błąd skanu; `SEC11_WYMAGAJ=1`, ustawiane przez `ladder release`, czyni błędem także brak narzędzia) |
| `api_staging.sh` | SEC13 i TLS: testssl.sh, nagłówki, ZAP — wymaga adresu staging |

SEC09 (klucz w sprzęcie) wymaga klienta na urządzeniu: kryterium w `tests/e2e` (część urządzeniowa S01). Znane błędy rdzenia są oznaczone `@znany_blad("BLAD-C6-NN")`
(`znane_bledy.py`): test opisuje bezpieczne zachowanie i jest „oczekiwaną porażką”; po poprawce kodu unittest zgłosi „unexpected success” — znacznik usuwa się.
