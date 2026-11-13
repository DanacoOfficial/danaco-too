# tests/security

Testy bezpieczeństwa (13 kontroli opisanych w tabeli poniżej; PC3 §T2.5) oraz uzupełniające (PC1 §C4). Wszystkie rdzeniowe działają na tymczasowym klastrze PostgreSQL 18 + pgvector
(`tools/klaster-testowy.sh python -m pytest -q tests/security`), atrapy: `../integration/mocks`.

| Plik | Zakres |
|---|---|
| `test_sec_tresc_zewnetrzna.py` + `korpus_wstrzykniec.json` | wstrzyknięcia w treści zewnętrznej (5 kanałów × 6 poleceń), zasady niezależne od modelu, kategorie wyłączone, eskalacja autonomii |
| `test_sec_urzadzenia.py` | odwołanie urządzenia (WS ≤ 5 s), działania krytyczne, kod rejestracji i limit prób, integralność i powtórzenia, podszycie urządzenia, odwołany klucz, limit szybkości, fuzzing wejść |
| `test_sec_audyt_logi.py` | łańcuch skrótów audytu, audyt bez treści, redakcja sekretów, wyciek w dzienniku technicznym (prawdziwy proces) |
| `test_sec_wytwory.py` | klucze i adresy wewnętrzne oraz sudo i klucze SSH w źródłach i w rozpakowanych artefaktach (`DANACO_TOO_ARTEFAKTY`) |
| `test_sec_manifesty.py` | uprawnienia Androida, CSP i uprawnienia rozszerzenia `apps/extension` (manifesty Chromium i Firefox z `zbudujManifest` przez `node`, decyzja „Rozszerzenie przeglądarki (Manifest V3)”; przy `LADDER_RELEASE=1` brak `node` jest błędem, poza tym test się pomija), CSP i uprawnienia Tauri; regresja `tools/secret-scan.sh` (nazwy plików z polskimi znakami) |
| `skany.sh` | skany zależności i kodu: osv-scanner, trivy fs, semgrep, gitleaks (bramka: 0 krytycznych bez wyjątku w `sec11-wyjatki.txt`; brak pliku wyniku lub błąd odczytu raportu to błąd skanu; `SEC11_WYMAGAJ=1`, ustawiane przez `ladder release`, czyni błędem także brak narzędzia) |
| `api_staging.sh` | kontrola TLS i nagłówków bezpieczeństwa API: testssl.sh, nagłówki, ZAP — wymaga adresu staging (T8-Q8) |

Kontrola klucza w sprzęcie wymaga klienta (fazy „klient Android” i „klient Windows”): kryterium w `tests/e2e` (część urządzeniowa scenariusza rejestracji urządzenia kodem jednorazowym z odciskiem palca). Znane błędy rdzenia są oznaczone `@znany_blad("BLAD-C6-NN")`
(`znane_bledy.py`): test opisuje bezpieczne zachowanie i jest „oczekiwaną porażką”; po poprawce kodu unittest zgłosi „unexpected success” — znacznik usuwa się.
