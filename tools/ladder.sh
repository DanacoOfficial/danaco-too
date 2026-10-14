#!/usr/bin/env bash
# Drabina jakości Danaco Too (PC3 §T2.2).
#   tools/ladder.sh fast   składnia, lint dostępnych języków, testy jednostkowe Pythona, świeżość kontraktu i tokenów
#   tools/ladder.sh full   fast + testy integracyjne (mocki) + testy rdzenia na tymczasowym klastrze PostgreSQL 18
#   tools/ladder.sh release  full + budżety rozmiaru, bezpieczeństwo (SEC01–SEC13), E2E rdzenia, wydajność rdzenia, zestawy platform
#                            (emulator Androida, maszyna windows, rozszerzenie — gdy LADDER_ANDROID/LADDER_WINDOWS/LADDER_EXTENSION=1)
#                            Tylko na danaco-nexus (klaster próbny, programy skanujące); bramka C6 i C8 (PC3 §T2.2). Wyniki: artifacts/test-runs/release/<sha>-<krok>.log
# Kod wyjścia: 0 = wszystko zielone, ≠ 0 = pierwszy nieudany krok.
set -u
set -o pipefail

KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN" || exit 2

TRYB="${1:-fast}"
case "$TRYB" in
  fast | szybka) TRYB=fast ;;
  full | pelna) TRYB=full ;;
  release | wydanie) TRYB=release ;;
  *)
    echo "Użycie: tools/ladder.sh fast|full|release" >&2
    exit 2
    ;;
esac

TMP="${TMPDIR:-/tmp}"
[ -d "$TMP" ] || TMP=/tmp
export PYTHONPYCACHEPREFIX="$TMP/danaco-too-pycache"
export PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$KORZEN/services/core/src:$KORZEN/services/worker/src:$KORZEN/packages/python${PYTHONPATH:+:$PYTHONPATH}"
# Interpreter: PYTHON z otoczenia, potem .venv (jeśli jest), na końcu python3 z PATH.
if [ -n "${PYTHON:-}" ]; then
  PY="$PYTHON"
elif [ -x "$KORZEN/.venv/bin/python" ]; then
  PY="$KORZEN/.venv/bin/python"
else
  PY="$(command -v python3 || true)"
fi
# Uruchamia testy: pytest, gdy jest w interpreterze; w przeciwnym razie unittest (testy są zgodne z oboma).
uruchom_testy() {
  if "$PY" -c 'import pytest' > /dev/null 2>&1; then
    "$PY" -m pytest -q -p no:cacheprovider "$@"
  else
    echo "   (pytest niedostępny w $PY — uruchamiam unittest; testy wymagające Starlette są pomijane)"
    local katalog status=0
    for katalog in "$@"; do
      "$PY" -m unittest discover -s "$katalog" -p 'test_*.py' || status=1
    done
    return "$status"
  fi
}

KROKI_OK=0
pokaz() { printf '\n== %s\n' "$1"; }
ok() { printf '   [OK] %s\n' "$1"; KROKI_OK=$((KROKI_OK + 1)); }
blad() { printf '   [BŁĄD] %s\n' "$1" >&2; printf 'ladder %s: PRZERWANO na kroku: %s\n' "$TRYB" "$1" >&2; exit 1; }
info() { printf '   [POMINIĘTO] %s\n' "$1"; }

# --- 1. Składnia -------------------------------------------------------------
pokaz "1. składnia"
for plik in tools/*.sh .githooks/*; do
  [ -f "$plik" ] || continue
  bash -n "$plik" || blad "składnia powłoki: $plik"
done
ok "powłoka (bash -n)"

if command -v node > /dev/null 2>&1; then
  for plik in contracts/generate/*.mjs tools/*.mjs; do
    [ -f "$plik" ] || continue
    node --check "$plik" || blad "składnia JavaScript: $plik"
  done
  ok "JavaScript (node --check)"
else
  info "node niedostępny — składnia JavaScript"
fi

if [ -n "$PY" ] && [ -x "$PY" ]; then
  "$PY" - << 'KONIEC' || blad "składnia Pythona"
import pathlib
import sys

katalogi = ["services", "tests", "packages/python", "tools"]
liczba = 0
for katalog in katalogi:
    for plik in pathlib.Path(katalog).rglob("*.py"):
        if ".venv" in plik.parts:
            continue
        compile(plik.read_text(encoding="utf-8"), str(plik), "exec")
        liczba += 1
print(f"   sprawdzono plików .py: {liczba}")
sys.exit(0)
KONIEC
  ok "Python (compile)"
else
  blad "brak interpretera Pythona (ustaw PYTHON albo zainstaluj python3)"
fi

# --- 2. Lint -----------------------------------------------------------------
pokaz "2. lint"
if command -v ruff > /dev/null 2>&1; then
  ruff check --no-cache . || blad "ruff check"
  ok "Python (ruff check)"
else
  info "ruff niedostępny — lint Pythona"
fi
info "Kotlin (ktlint/detekt), Rust (clippy), ESLint — narzędzia na nexusie, dodawane w fazach C2–C4"

# --- 3. Testy jednostkowe Pythona ---------------------------------------------
pokaz "3. testy jednostkowe Pythona"
uruchom_testy services/core/tests services/worker/tests tests/contract || blad "testy jednostkowe Pythona (rdzeń + worker + kontrakt)"
ok "testy: services/core/tests, services/worker/tests, tests/contract"

# --- 4. Świeżość wytworów generatorów ----------------------------------------
pokaz "4. świeżość kontraktu i tokenów"
bash tools/check-freshness.sh || blad "świeżość wytworów generatorów (uruchom: node contracts/generate/generate.mjs oraz node tools/generate-tokens.mjs)"
ok "kontrakt i tokeny świeże"

# --- 5. Testy integracyjne (full i release) --------------------------------------
if [ "$TRYB" = full ] || [ "$TRYB" = release ]; then
  pokaz "5. testy integracyjne (mocki)"
  if "$PY" -c 'import pytest' > /dev/null 2>&1; then
    # testy rdzenia z bazą (tests/integration/core) uruchamia krok 6 na tymczasowym klastrze PostgreSQL
    "$PY" -m pytest -q -p no:cacheprovider tests/integration --ignore=tests/integration/core || blad "testy integracyjne (mocki)"
  else
    uruchom_testy tests/integration || blad "testy integracyjne (mocki)"
  fi
  ok "testy: tests/integration (mock-model i mock-core)"

  # --- 6. Testy integracyjne rdzenia z klastrem PostgreSQL 18 + pgvector (tylko full) ---------------------------
  pokaz "6. testy integracyjne rdzenia (tymczasowy klaster PostgreSQL 18 + pgvector)"
  if command -v initdb > /dev/null 2>&1 && "$PY" -c 'import pytest, asyncpg, starlette' > /dev/null 2>&1; then
    bash tests/run-integration.sh core || blad "testy integracyjne rdzenia (tests/run-integration.sh core)"
    ok "testy: tests/integration/core (klaster próbny)"
  else
    info "brak initdb albo zależności rdzenia (pytest, asyncpg, starlette) — krok wykonuje się na danaco-nexus"
  fi
fi

# --- 7–12. Bramka wydania (tylko release; PC3 §T2.2) ------------------------------
if [ "$TRYB" = release ]; then
  SHA="$(git rev-parse --short=12 HEAD 2> /dev/null || echo bez-gita)"
  [ -z "$(git status --porcelain 2> /dev/null)" ] || SHA="$SHA-zmiany"
  WYNIK_RELEASE="$KORZEN/artifacts/test-runs/release"
  mkdir -p "$WYNIK_RELEASE"
  # Wymagania wydania: klaster próbny i zależności rdzenia (tylko danaco-nexus) — ich brak to błąd, nie pominięcie.
  command -v initdb > /dev/null 2>&1 || blad "release wymaga initdb (klaster próbny) — uruchom na danaco-nexus"
  "$PY" -c 'import pytest, asyncpg, starlette, httpx, websockets' > /dev/null 2>&1 \
    || blad "release wymaga pytest, asyncpg, starlette, httpx, websockets w $PY (tools/setup-venv.sh; uv pip install -r tests/performance/requirements.txt)"
  # Uruchamia krok z zapisem do artifacts/test-runs/release/<sha>-<krok>.log (zasada „jedno uruchomienie”).
  krok_logowany() {
    local nazwa="$1"
    shift
    "$@" 2>&1 | tee "$WYNIK_RELEASE/$SHA-$nazwa.log"
    return "${PIPESTATUS[0]}"
  }

  pokaz "7. budżety rozmiaru (APK ≤ 25 MB, NSIS ≤ 15 MB, ZIP ≤ 500 KB)"
  krok_logowany rozmiary bash tests/performance/budzety_rozmiaru.sh || blad "budżety rozmiaru (tests/performance/budzety_rozmiaru.sh)"
  ok "budżety rozmiaru"

  pokaz "8. bezpieczeństwo: SEC01–SEC13 na klastrze próbnym"
  krok_logowany bezpieczenstwo-testy bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$WYNIK_RELEASE/$SHA-bezpieczenstwo.xml" tests/security || blad "testy bezpieczeństwa (tests/security)"
  ok "testy: tests/security (SEC01–SEC08, SEC10, SEC12 + manifesty)"
  krok_logowany bezpieczenstwo-skany bash tests/security/skany.sh "$WYNIK_RELEASE/$SHA-skany" || blad "skany SEC11 (tests/security/skany.sh)"
  ok "SEC11: skany zależności i kodu, gitleaks"
  if [ -n "${DANACO_TOO_STAGING_URL:-}" ]; then
    krok_logowany staging bash tests/security/api_staging.sh "$DANACO_TOO_STAGING_URL" "$WYNIK_RELEASE/$SHA-staging" \
      || blad "SEC13 i TLS na staging (tests/security/api_staging.sh)"
    ok "SEC13 i TLS: staging"
  else
    info "SEC13/TLS — brak DANACO_TOO_STAGING_URL (staging: T8-Q8)"
  fi
  if [ -n "${DANACO_TOO_ARTEFAKTY:-}" ]; then
    ok "SEC04/SEC12 na rozpakowanych artefaktach: wykonane w kroku testów (DANACO_TOO_ARTEFAKTY=$DANACO_TOO_ARTEFAKTY)"
  else
    info "SEC04/SEC12 na artefaktach (APK, NSIS, ZIP) — brak DANACO_TOO_ARTEFAKTY; skanowane tylko źródła klientów"
  fi

  pokaz "9. E2E: scenariusze S01–S15 (część rdzeniowa)"
  krok_logowany e2e bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$WYNIK_RELEASE/$SHA-e2e.xml" tests/e2e || blad "testy E2E (tests/e2e)"
  ok "testy: tests/e2e (rdzeń; części urządzeniowe pominięte do czasu klientów C2–C4)"

  pokaz "10. wydajność rdzenia (P09, P13, P14)"
  krok_logowany wydajnosc bash tools/klaster-testowy.sh "$PY" tests/performance/pomiar_rdzenia.py \
    --wyniki "$WYNIK_RELEASE/$SHA-wydajnosc" || blad "wydajność rdzenia (tests/performance/pomiar_rdzenia.py)"
  ok "wydajność rdzenia: cele z cele.json spełnione"

  pokaz "11. zestawy platform (emulator Androida, maszyna windows, rozszerzenie)"
  if [ "${LADDER_ANDROID:-0}" = 1 ]; then
    krok_logowany android env DANACO_TOO_E2E_ANDROID=1 bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || blad "zestaw emulatora Androida (tests/e2e z DANACO_TOO_E2E_ANDROID=1)"
    krok_logowany android-start bash tests/performance/urzadzenia/start_android.sh zimny || blad "start Androida: zimny (P02)"
    krok_logowany android-start-cieply bash tests/performance/urzadzenia/start_android.sh cieply || blad "start Androida: ciepły (P03)"
    ok "emulator Androida: przepływy E2E i start aplikacji"
  else
    info "emulator Androida — LADDER_ANDROID=1 po scaleniu C2 (instrumentacja, maestro, start, bateria-trend)"
  fi
  if [ "${LADDER_WINDOWS:-0}" = 1 ]; then
    krok_logowany windows env DANACO_TOO_E2E_WINDOWS=1 bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || blad "zestaw maszyny windows (tests/e2e z DANACO_TOO_E2E_WINDOWS=1)"
    ok "maszyna windows: przepływy E2E"
  else
    info "maszyna windows — LADDER_WINDOWS=1 po scaleniu C3 (budowa, WebDriver, start, aktualizacja)"
  fi
  if [ "${LADDER_EXTENSION:-0}" = 1 ]; then
    krok_logowany rozszerzenie env DANACO_TOO_E2E_EXTENSION=1 bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || blad "zestaw rozszerzenia (tests/e2e z DANACO_TOO_E2E_EXTENSION=1)"
    ok "rozszerzenie: przepływy E2E"
  else
    info "rozszerzenie — LADDER_EXTENSION=1 po scaleniu C4 (Playwright, nakładka, CSP)"
  fi

  pokaz "12. dostępność, regresja wizualna, aktualizacje"
  info "dostępność (C6.6), regresja wizualna (C6.7), test aktualizacji APK/Tauri (C6.8) — zestawy powstają w następnych WP C6"
fi

printf '\nladder %s: OK (%s kroków zielonych)\n' "$TRYB" "$KROKI_OK"
exit 0
