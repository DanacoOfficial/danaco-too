#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/ladder.sh
# Responsibility:   Implements ladder.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Drabina jakości Danaco Too.
#   tools/ladder.sh fast   składnia (wszystkie *.sh), lint, testy jednostkowe Pythona i TypeScript (node --test: apps/web, apps/extension),
#                          zgodność tekstów interfejsu, świeżość kontraktu i tokenów
#   tools/ladder.sh full   fast + testy integracyjne (mocki) + testy rdzenia na tymczasowym klastrze PostgreSQL 18
#                          + testy klientów, gdy narzędzia działają: tsc/vitest Windows, cargo test, gradle test (brak = jawne pominięcie)
#                          + aplikacja Android: gradle assembleDebug testDebugUnitTest lintDebug (wymaga Android SDK)
#   tools/ladder.sh release  full + budżety rozmiaru, bezpieczeństwo (SEC01–SEC13), E2E rdzenia, wydajność rdzenia, zestawy platform
#                            (emulator Androida, maszyna windows, rozszerzenie — gdy DANACO_TOO_LADDER_ANDROID/DANACO_TOO_LADDER_WINDOWS/DANACO_TOO_LADDER_EXTENSION=1)
#                            Na release brak narzędzia (node, ruff, cargo, gradle, skanery zależności i kodu, pnpm) to błąd, nie pominięcie
#                            (zmienne DANACO_TOO_LADDER_RELEASE=1 i DANACO_TOO_SCANS_REQUIRED=1 ustawia drabina).
#                            Tylko na danaco-nexus (klaster próbny, programy skanujące). Wyniki: artifacts/test-runs/release/<sha>-<krok>.log
# Środowisko testów Pythona (build/test-venv) przygotowuje tools/test-environment.sh z zależności pyproject.toml; PYTHON wskazuje inny interpreter.
# Każdy test ma limit czasu (pyproject.toml, opcja timeout). Na full brak initdb (PostgreSQL 18 z pgvector) jest błędem, nie pominięciem.
# Kod wyjścia: 0 = wszystko zielone, ≠ 0 = pierwszy nieudany krok.
set -u
set -o pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. "$ROOT/tools/config.sh" || exit 2

MODE="${1:-fast}"
case "$MODE" in
  fast) MODE=fast ;;
  full) MODE=full ;;
  release) MODE=release ;;
  *)
    echo "Użycie: tools/ladder.sh fast|full|release" >&2
    exit 2
    ;;
esac

TMP="${TMPDIR:-/tmp}"
[ -d "$TMP" ] || TMP=/tmp
# Katalog roboczy drabiny (dzienniki kroków, pamięć podręczna Pythona): usuwany przy każdym zakończeniu, w katalogu tymczasowym nic nie zostaje.
WORK="$(mktemp -d "$TMP/danaco-too-ladder.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
export TMPDIR="$WORK" # podprocesy (testy, node, cargo, klaster próbny) zapisują pliki tymczasowe tylko tutaj
export PYTHONPYCACHEPREFIX="$WORK/pycache"
export PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$ROOT/services/core/src:$ROOT/services/worker/src:$ROOT/packages/python${PYTHONPATH:+:$PYTHONPATH}"
# Interpreter: PYTHON z otoczenia (wybór operatora), w przeciwnym razie środowisko testów budowane w katalogu projektu
# (tools/test-environment.sh: build/test-venv z zależności zadeklarowanych w pyproject.toml; venv produkcyjny nie jest używany).
if [ -n "${PYTHON:-}" ]; then
  PY="$PYTHON"
else
  PY="$(bash "$ROOT/tools/test-environment.sh")" || { echo "ladder: nie udało się przygotować środowiska testów (tools/test-environment.sh)" >&2; exit 2; }
fi
# Uruchamia testy pytestem środowiska testów (limit czasu każdego testu: pyproject.toml, opcja timeout).
run_tests() {
  "$PY" -m pytest -q -p no:cacheprovider "$@"
}

STEPS_OK=0
show() { printf '\n== %s\n' "$1"; }
ok() { printf '   [OK] %s\n' "$1"; STEPS_OK=$((STEPS_OK + 1)); }
error() { printf '   [BŁĄD] %s\n' "$1" >&2; printf 'ladder %s: PRZERWANO na kroku: %s\n' "$MODE" "$1" >&2; exit 1; }
skipped() { printf '   [POMINIĘTO] %s\n' "$1"; }
# Brak narzędzia: na fast/full to jawne pominięcie, na release — błąd (bramka wydania nie może przechodzić bez narzędzia).
missing_tool() {
  if [ "$MODE" = release ]; then
    error "brak narzędzia wymaganego na poziomie release: $1"
  else
    skipped "$1"
  fi
}

# --- 1. Składnia -------------------------------------------------------------
show "1. składnia"
# Wszystkie śledzone skrypty *.sh (całe repozytorium, nie tylko tools/) oraz haki .githooks/* (ustalenie „bash -n tylko dla tools/*.sh i .githooks”).
SHELL_SCRIPTS=()
while IFS= read -r -d '' file; do
  [ -f "$file" ] && SHELL_SCRIPTS+=("$file")
done < <(git ls-files -z '*.sh' 2> /dev/null)
if [ "${#SHELL_SCRIPTS[@]}" -eq 0 ]; then
  # katalog bez metadanych gita (np. rozpakowane archiwum): lista z systemu plików
  while IFS= read -r -d '' file; do
    SHELL_SCRIPTS+=("$file")
  done < <(find . \( -name node_modules -o -name target -o -name .venv -o -name .git \) -prune -o -name '*.sh' -type f -print0)
fi
for file in .githooks/*; do
  [ -f "$file" ] && SHELL_SCRIPTS+=("$file")
done
for file in "${SHELL_SCRIPTS[@]}"; do
  bash -n "$file" || error "składnia powłoki: $file"
done
ok "powłoka (bash -n, ${#SHELL_SCRIPTS[@]} plików)"
if command -v shellcheck > /dev/null 2>&1; then
  # Program shellcheck jest dodatkiem: ostrzeżenia to informacja, nie błąd (nie zatrzymują drabiny)
  if shellcheck -x -S warning "${SHELL_SCRIPTS[@]}" > "$WORK/shellcheck.log" 2>&1; then
    ok "powłoka (shellcheck)"
  else
    skipped "shellcheck zgłosił ostrzeżenia (nie blokują): $TMP/danaco-too-shellcheck.log"
  fi
else
  skipped "shellcheck niedostępny — analiza statyczna skryptów powłoki"
fi

if command -v node > /dev/null 2>&1; then
  for file in tools/contracts/*.mjs tools/*.mjs; do
    [ -f "$file" ] || continue
    node --check "$file" || error "składnia JavaScript: $file"
  done
  ok "JavaScript (node --check)"
else
  missing_tool "node niedostępny — składnia JavaScript"
fi

if [ -n "$PY" ] && [ -x "$PY" ]; then
  "$PY" - << 'END' || error "składnia Pythona"
import pathlib
import sys

directories = ["services", "tests", "packages/python", "tools"]
count = 0
for directory in directories:
    for file in pathlib.Path(directory).rglob("*.py"):
        if ".venv" in file.parts:
            continue
        compile(file.read_text(encoding="utf-8"), str(file), "exec")
        count += 1
print(f"   sprawdzono plików .py: {count}")
sys.exit(0)
END
  ok "Python (compile)"
else
  error "brak interpretera Pythona (ustaw PYTHON albo zainstaluj python3)"
fi

# --- 2. Lint -----------------------------------------------------------------
show "2. lint"
# ruff: kolejno .venv repozytorium, moduł ruff w interpreterze ($PY -m ruff), na końcu ruff z PATH (ustalenie „ruff pomijany, gdy nie ma go w PATH”).
RUFF=()
if [ -x "$ROOT/.venv/bin/ruff" ]; then
  RUFF=("$ROOT/.venv/bin/ruff")
elif [ -n "$PY" ] && "$PY" -c 'import ruff' > /dev/null 2>&1; then
  RUFF=("$PY" -m ruff)
elif command -v ruff > /dev/null 2>&1; then
  RUFF=(ruff)
fi
if [ "${#RUFF[@]}" -gt 0 ]; then
  "${RUFF[@]}" check --no-cache . || error "ruff check"
  ok "Python (ruff check: ${RUFF[*]})"
else
  missing_tool "ruff niedostępny (.venv/bin/ruff, $PY -m ruff, PATH) — lint Pythona"
fi
skipped "Kotlin (ktlint/detekt), Rust (clippy), ESLint — poza drabiną"

# --- 3. Testy jednostkowe Pythona ---------------------------------------------
show "3. testy jednostkowe Pythona"
run_tests services/core/tests services/worker/tests tests/integration/contract tests/tools || error "testy jednostkowe Pythona (rdzeń + worker + kontrakt + narzędzia)"
ok "testy: services/core/tests, services/worker/tests, tests/integration/contract, tests/tools"

# --- 3b. Testy TypeScript uruchamiane przez node (bez instalacji zależności; node >= 22.18 usuwa typy sam) -------
show "3b. testy TypeScript (node --test) i zgodność tekstów"
if command -v node > /dev/null 2>&1 && node -e 'process.exit(process.features.typescript ? 0 : 1)' > /dev/null 2>&1; then
  node --test 'apps/web/tests/*.test.ts' > "$WORK/node-web.log" 2>&1 \
    || { tail -n 40 "$WORK/node-web.log"; error "testy klienta webowego (node --test apps/web/tests)"; }
  ok "testy: apps/web/tests ($(grep -E '^ℹ pass ' "$WORK/node-web.log" | tr -dc '0-9') przeszło)"
  if [ "$MODE" != fast ]; then
    # Dwa testy paczki produkcyjnej rozszerzenia (dist/chromium, dist/firefox) są pomijane bez dist/: drabina full buduje go sama (dist/ jest ignorowany przez git)
    command -v pnpm > /dev/null 2>&1 || error "brak pnpm: budowa apps/extension/dist wymaga pnpm (zależności z apps/extension/pnpm-lock.yaml)"
    if [ ! -x apps/extension/node_modules/.bin/esbuild ]; then
      (cd apps/extension && pnpm install --frozen-lockfile --prefer-offline) > "$WORK/pnpm-extension.log" 2>&1 \
        || { tail -n 20 "$WORK/pnpm-extension.log"; error "pnpm install (apps/extension)"; }
    fi
    (cd apps/extension && node scripts/build.mjs) > "$WORK/extension-build.log" 2>&1 \
      || { tail -n 20 "$WORK/extension-build.log"; error "budowa apps/extension/dist (node scripts/build.mjs)"; }
    ok "rozszerzenie: zbudowano dist/chromium i dist/firefox"
  fi
  # Kontrola typów rozszerzenia wykrywa błędy, których node --test nie widzi (użycie zmiennej przed deklaracją, złe typy wywołań).
  if [ -x apps/extension/node_modules/.bin/tsc ]; then
    (cd apps/extension && node_modules/.bin/tsc --noEmit -p .) > "$WORK/tsc-extension.log" 2>&1 \
      || { tail -n 40 "$WORK/tsc-extension.log"; error "kontrola typów rozszerzenia (apps/extension: tsc --noEmit)"; }
    ok "typy: apps/extension (tsc --noEmit)"
  else
    missing_tool "tsc rozszerzenia — brak apps/extension/node_modules (pnpm install w apps/extension)"
  fi
  (cd apps/extension && node --test 'tests/unit/*.test.ts') > "$WORK/node-ext.log" 2>&1 \
    || { tail -n 40 "$WORK/node-ext.log"; error "testy jednostkowe rozszerzenia (apps/extension: node --test tests/unit)"; }
  ok "testy: apps/extension/tests/unit ($(grep -E '^ℹ pass ' "$WORK/node-ext.log" | tr -dc '0-9') przeszło)"
  node apps/web/tools/export-texts.ts --check || error "teksty interfejsu niezgodne z contracts/schemas/text-pl.json (node apps/web/tools/export-texts.ts)"
  ok "teksty interfejsu zgodne z contracts/schemas/text-pl.json"
else
  missing_tool "node (z obsługą TypeScript, >= 22.18) niedostępny — testy apps/web, apps/extension i eksport tekstów"
fi

# --- 4. Świeżość wytworów generatorów ----------------------------------------
show "4. świeżość kontraktu i tokenów"
bash tools/check-freshness.sh || error "świeżość wytworów generatorów (uruchom: node tools/contracts/generate.mjs oraz node tools/generate-tokens.mjs)"
ok "kontrakt i tokeny świeże"

# --- 5. Testy integracyjne (full i release) --------------------------------------
if [ "$MODE" = full ] || [ "$MODE" = release ]; then
  show "5. testy integracyjne (mocki)"
  # testy rdzenia z bazą (tests/integration/core) uruchamia krok „testy integracyjne rdzenia” na tymczasowym klastrze PostgreSQL
  run_tests tests/integration --ignore=tests/integration/core || error "testy integracyjne (mocki)"
  ok "testy: tests/integration (mock-model i mock-core)"

  # --- 6. Testy integracyjne rdzenia z klastrem PostgreSQL 18 + pgvector (full i release) ---------------------------
  show "6. testy integracyjne rdzenia (tymczasowy klaster PostgreSQL 18 + pgvector)"
  # Pełny zestaw obejmuje testy z bazą: brak programów PostgreSQL (initdb) jest błędem, nie pominięciem.
  command -v "${DANACO_TOO_PG_BIN:+$DANACO_TOO_PG_BIN/}initdb" > /dev/null 2>&1 || error "brak initdb (DANACO_TOO_PG_BIN): testy z bazą wymagają PostgreSQL 18 z pgvector (danaco-nexus)"
  PYTHON="$PY" bash tests/run-integration.sh core || error "testy integracyjne rdzenia (tests/run-integration.sh core)"
  ok "testy: tests/integration/core (klaster próbny)"

  # --- 6b. Testy klientów: Windows (TypeScript i Rust), biblioteki Kotlin (ustalenie „Drabina nie uruchamia testów TS/Kotlin/Rust”) --------------------------------
  # Narzędzie „działa”, gdy da się je uruchomić w tym środowisku; na full brak to jawne pominięcie, na release — błąd.
  show "6b. testy klientów (tsc i vitest Windows, cargo test, gradle test)"
  # Zależności Node klienta Windows instaluje drabina z pnpm-lock.yaml (świeże drzewo robocze nie ma node_modules).
  if [ ! -x apps/windows/node_modules/.bin/vitest ] && command -v pnpm > /dev/null 2>&1; then
    pnpm install --frozen-lockfile --prefer-offline > "$WORK/pnpm-install.log" 2>&1 || { tail -n 20 "$WORK/pnpm-install.log"; error "pnpm install (zależności klienta Windows)"; }
  fi
  if [ -x apps/windows/node_modules/.bin/tsc ] && [ -x apps/windows/node_modules/.bin/vitest ]; then
    (cd apps/windows && node_modules/.bin/tsc --noEmit && node_modules/.bin/vitest run) || error "tsc/vitest klienta Windows (apps/windows)"
    ok "testy: apps/windows (tsc --noEmit, vitest run)"
  else
    missing_tool "tsc/vitest klienta Windows — brak apps/windows/node_modules (pnpm install w korzeniu)"
  fi
  # Tauri na Linuksie wymaga bibliotek systemowych WebKitGTK (pkg-config); bez nich cargo test nie zbuduje skrzynki
  if command -v cargo > /dev/null 2>&1 && { [ "$(uname -s)" != Linux ] || pkg-config --exists webkit2gtk-4.1 2> /dev/null; }; then
    # Tauri wymaga katalogu frontendDist (apps/windows/dist) już przy kompilacji; bez zbudowanego klienta wystarcza zastępczy index.html
    stub_dist=0
    if [ ! -d apps/windows/dist ]; then
      mkdir -p apps/windows/dist && printf '<!doctype html>\n' > apps/windows/dist/index.html && stub_dist=1
    fi
    cargo test --manifest-path apps/windows/src-tauri/Cargo.toml
    cargo_status=$?
    [ "$stub_dist" = 1 ] && rm -rf apps/windows/dist
    [ "$cargo_status" = 0 ] || error "cargo test (apps/windows/src-tauri)"
    ok "testy: apps/windows/src-tauri (cargo test)"
  else
    missing_tool "cargo albo biblioteki systemowe Tauri (webkit2gtk-4.1) niedostępne — cargo test (apps/windows/src-tauri)"
  fi
  # Moduły Kotlin zależą od pluginy Android Library, więc gradle wymaga Android SDK
  # Na full i release brak gradle albo Android SDK to błąd z instrukcją (nie pominięcie): testy Kotlin nie mogą znikać po cichu.
  command -v gradle > /dev/null 2>&1 || error "brak gradle w PATH: gradle test (packages/kotlin) wymaga gradle z JDK 21 (na danaco-nexus: /danaco-nexus/danaco-programs/bin/gradle)"
  if [ -z "$DANACO_TOO_ANDROID_SDK" ] || [ ! -d "$DANACO_TOO_ANDROID_SDK/platforms" ]; then
    error "brak Android SDK: ustaw DANACO_TOO_ANDROID_SDK na katalog SDK z podkatalogiem platforms/ (domyślnie na danaco-nexus: /danaco-nexus/danaco-programs/code/android/sdk; stan SDK: program adb, polecenie sdkmanager --list_installed) i uruchom ponownie tools/ladder.sh $MODE"
  fi
  (cd packages/kotlin && gradle --no-daemon -q test) || error "gradle test (packages/kotlin)"
  ok "testy: packages/kotlin (gradle test, Android SDK: $DANACO_TOO_ANDROID_SDK)"
  # Aplikacja Android: kompilacja, testy jednostkowe i lint (błąd kompilacji aplikacji nie może przejść niezauważony).
  (cd apps/android && ANDROID_HOME="$DANACO_TOO_ANDROID_SDK" gradle --no-daemon -q assembleDebug testDebugUnitTest lintDebug) > "$WORK/gradle-android.log" 2>&1 \
    || { grep -E '^e:|FAILED|Lint found|tests completed' "$WORK/gradle-android.log" | head -40; error "gradle assembleDebug testDebugUnitTest lintDebug (apps/android)"; }
  ok "testy: apps/android (assembleDebug, testDebugUnitTest, lintDebug)"

  # --- 6c. E2E klienta webowego (Playwright, Chromium) na zbudowanej paczce i serwerze zastępczym rdzenia ---------------
  show "6c. E2E klienta webowego (apps/web/tests/e2e/e2e.cjs)"
  # Moduł playwright pochodzi z NODE_PATH, a przeglądarki z PLAYWRIGHT_BROWSERS_PATH; oba ustawia tools/config.sh (DANACO_TOO_NODE_MODULES, DANACO_TOO_PLAYWRIGHT_BROWSERS).
  if node -e "require.resolve('playwright')" > /dev/null 2>&1; then
    mkdir -p "$WORK/web-e2e"
    (cd apps/web && npx vite build && node tools/build-site.mjs --target dist) > "$WORK/web-e2e/build.log" 2>&1 \
      || { tail -n 20 "$WORK/web-e2e/build.log"; error "budowa apps/web/dist (vite build, tools/build-site.mjs)"; }
    node apps/web/tests/e2e/e2e.cjs 4599 "$WORK/web-e2e" > "$WORK/web-e2e/e2e.log" 2>&1 \
      || { grep -E '^(OK|FAIL)' "$WORK/web-e2e/e2e.log" | tail -n 20; error "E2E klienta webowego (apps/web/tests/e2e/e2e.cjs)"; }
    ok "testy: apps/web E2E ($(grep -c '^OK' "$WORK/web-e2e/e2e.log") kroków)"
  else
    missing_tool "moduł playwright (NODE_PATH) — E2E klienta webowego (apps/web/tests/e2e/e2e.cjs)"
  fi
fi

# --- 7–12. Bramka wydania (tylko release) ------------------------------
if [ "$MODE" = release ]; then
  SHA="$(git rev-parse --short=12 HEAD 2> /dev/null || echo no-git)"
  [ -z "$(git status --porcelain 2> /dev/null)" ] || SHA="$SHA-changes"
  RELEASE_RESULT="$ROOT/artifacts/test-runs/release"
  mkdir -p "$RELEASE_RESULT"
  # Wymagania wydania: klaster próbny i zależności rdzenia (tylko danaco-nexus) — ich brak to błąd, nie pominięcie.
  # Bramka wydania nie przepuszcza pominięć: testy manifestów (node) i skany zależności i kodu traktują brak narzędzia jak błąd.
  export DANACO_TOO_LADDER_RELEASE=1 DANACO_TOO_SCANS_REQUIRED=1
  command -v initdb > /dev/null 2>&1 || error "release wymaga initdb (klaster próbny) — uruchom na danaco-nexus"
  "$PY" -c 'import pytest, asyncpg, starlette, httpx, websockets' > /dev/null 2>&1 \
    || error "release wymaga pytest, asyncpg, starlette, httpx, websockets w $PY (tools/setup-venv.sh; uv pip install -r tests/performance/requirements.txt)"
  # Uruchamia krok z zapisem do artifacts/test-runs/release/<sha>-<krok>.log (zasada „jedno uruchomienie”).
  logged_step() {
    local name="$1"
    shift
    "$@" 2>&1 | tee "$RELEASE_RESULT/$SHA-$name.log"
    return "${PIPESTATUS[0]}"
  }

  show "7. budżety rozmiaru (APK ≤ 25 MB, NSIS i MSI ≤ 15 MB, ZIP ≤ 500 KB)"
  logged_step sizes bash tests/performance/size_budgets.sh --require || error "budżety rozmiaru (tests/performance/size_budgets.sh)"
  ok "budżety rozmiaru"

  show "8. bezpieczeństwo: SEC01–SEC13 na klastrze próbnym"
  logged_step security-tests bash tools/test-cluster.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$RELEASE_RESULT/$SHA-security.xml" tests/security || error "testy bezpieczeństwa (tests/security)"
  ok "testy: tests/security (SEC01–SEC08, SEC10, SEC12 + manifesty)"
  # PIPESTATUS w logged_step przekazuje kod skryptu; „ok” dla skanów tylko przy kodzie 0 (błąd skanera = błąd kroku)
  logged_step security-scans bash tests/security/scans.sh "$RELEASE_RESULT/$SHA-scans" || error "skany zależności i kodu (tests/security/scans.sh)"
  ok "SEC11: skany zależności i kodu, sekrety w historii"
  if [ -n "$DANACO_TOO_STAGING_URL" ]; then
    logged_step staging bash tests/security/api_staging.sh "$DANACO_TOO_STAGING_URL" "$RELEASE_RESULT/$SHA-staging" \
      || error "kontrola TLS i nagłówków API na staging (tests/security/api_staging.sh)"
    ok "kontrola TLS i nagłówków API: staging"
  else
    skipped "kontrola TLS i nagłówków API — brak DANACO_TOO_STAGING_URL (adres środowiska staging)"
  fi
  if [ -n "$DANACO_TOO_ARTIFACTS" ]; then
    ok "klucze, adresy wewnętrzne, sudo i klucze SSH na rozpakowanych artefaktach: wykonane w kroku testów (DANACO_TOO_ARTIFACTS=$DANACO_TOO_ARTIFACTS)"
  else
    skipped "klucze, adresy wewnętrzne, sudo i klucze SSH na artefaktach (APK, NSIS, ZIP) — brak DANACO_TOO_ARTIFACTS; skanowane tylko źródła klientów"
  fi

  show "9. E2E: scenariusze S01–S15 (część rdzeniowa)"
  logged_step e2e bash tools/test-cluster.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$RELEASE_RESULT/$SHA-e2e.xml" tests/e2e || error "testy E2E (tests/e2e)"
  ok "testy: tests/e2e (rdzeń; części urządzeniowe pominięte bez klientów na urządzeniach)"

  show "10. wydajność rdzenia (kolejka offline, pamięć rdzenia, TTFB API)"
  logged_step performance bash tools/test-cluster.sh "$PY" tests/performance/core_benchmark.py \
    --results "$RELEASE_RESULT/$SHA-performance" || error "wydajność rdzenia (tests/performance/core_benchmark.py)"
  ok "wydajność rdzenia: cele z targets.json spełnione"

  show "11. zestawy platform (emulator Androida, maszyna windows, rozszerzenie)"
  if [ "$DANACO_TOO_LADDER_ANDROID" = 1 ]; then
    logged_step android env DANACO_TOO_E2E_ANDROID=1 bash tools/test-cluster.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || error "zestaw emulatora Androida (tests/e2e z DANACO_TOO_E2E_ANDROID=1)"
    ok "emulator Androida: przepływy E2E i trend startu aplikacji (test_device_start_time_trend)"
    # Pomiar odbiorczy startu wymaga telefonu referencyjnego widocznego dla adb; emulator strefy jest dostępny tylko przez danaco-vm.
    if "$DANACO_TOO_ADB" get-state > /dev/null 2>&1; then
      logged_step android-start bash tests/performance/devices/start_android.sh cold || error "start Androida: zimny (P02)"
      logged_step android-start-warm bash tests/performance/devices/start_android.sh warm || error "start Androida: ciepły (P03)"
      ok "telefon referencyjny: start aplikacji zimny i ciepły"
    else
      skipped "pomiar odbiorczy startu Androida (P02, P03) — brak telefonu referencyjnego w adb ($DANACO_TOO_ADB get-state)"
    fi
  else
    skipped "emulator Androida — DANACO_TOO_LADDER_ANDROID=1 (instrumentacja, maestro, start, bateria-trend)"
  fi
  if [ "$DANACO_TOO_LADDER_WINDOWS" = 1 ]; then
    logged_step windows env DANACO_TOO_E2E_WINDOWS=1 bash tools/test-cluster.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || error "zestaw maszyny windows (tests/e2e z DANACO_TOO_E2E_WINDOWS=1)"
    ok "maszyna windows: przepływy E2E"
  else
    skipped "maszyna windows — DANACO_TOO_LADDER_WINDOWS=1 (budowa, WebDriver, start, aktualizacja)"
  fi
  if [ "$DANACO_TOO_LADDER_EXTENSION" = 1 ]; then
    # Zestaw Playwright rozszerzenia (apps/extension/tests/e2e) na mocku rdzenia; wynik junit — każde pominięcie to błąd (ustalenie „E2E platform przechodzą pozornie (brak adaptera)”),
    # bo pominięty test rozszerzenia oznacza, że przepływ nie został sprawdzony.
    command -v pnpm > /dev/null 2>&1 || error "release z DANACO_TOO_LADDER_EXTENSION=1 wymaga pnpm"
    JUNIT_EXTENSION="$RELEASE_RESULT/$SHA-extension.xml"
    rm -f "$JUNIT_EXTENSION"
    # Chromium tworzy gniazdo SingletonSocket w TMPDIR, a ścieżka gniazda Unix ma najwyżej 107 znaków; katalog roboczy drabiny
    # jest o jeden poziom za głęboko, więc zestawy przeglądarkowe dostają katalog tymczasowy konta (profile usuwają same).
    logged_step extension env TMPDIR="$TMP" bash -c 'pnpm --dir apps/extension install --frozen-lockfile \
      && pnpm --dir apps/extension run build:e2e \
      && PLAYWRIGHT_JUNIT_OUTPUT_FILE="$1" pnpm --dir apps/extension run e2e --grep-invert @acceptance --reporter=list,junit' _ "$JUNIT_EXTENSION" \
      || error "zestaw rozszerzenia (pnpm --dir apps/extension run build:e2e && run e2e)"
    [ -s "$JUNIT_EXTENSION" ] || error "brak wyniku junit zestawu rozszerzenia: $JUNIT_EXTENSION"
    SKIPPED="$("$PY" - "$JUNIT_EXTENSION" << 'END'
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
print(sum(1 for _ in root.iter("skipped")))
END
)" || error "nie udało się odczytać wyniku junit: $JUNIT_EXTENSION"
    [ "$SKIPPED" = 0 ] || error "zestaw rozszerzenia: pominięte testy ($SKIPPED) w $JUNIT_EXTENSION"
    # Scenariusz odbioru podsumowań (znacznik @acceptance) uruchamia adapter rozszerzenia z tests/e2e, który sprawdza jego pomiary.
    logged_step extension-acceptance env TMPDIR="$TMP" DANACO_TOO_E2E_EXTENSION=1 bash tools/test-cluster.sh "$PY" -m pytest -q -p no:cacheprovider \
      tests/e2e -k test_device_search_overlay_and_mail || error "scenariusz odbioru rozszerzenia (tests/e2e z DANACO_TOO_E2E_EXTENSION=1)"
    ok "rozszerzenie: przepływy E2E (Playwright, 0 pominiętych) i scenariusz odbioru podsumowań"
  else
    skipped "rozszerzenie — DANACO_TOO_LADDER_EXTENSION=1 (Playwright, overlay, CSP)"
  fi

  show "12. dostępność, regresja wizualna, aktualizacje"
  # Audyt dostępności (axe-core, WCAG 2.2 AA) obejmuje 9 ekranów klienta webowego w dwóch rozmiarach okna i dwóch motywach na serwerze zastępczym rdzenia;
  # naruszenie WCAG przerywa drabinę, uwagi dobrych praktyk są tylko wypisywane. Wymaga zbudowanego apps/web/dist (krok 6c) i modułu playwright oraz axe-core z NODE_PATH (albo pliku z DANACO_TOO_AXE_CORE).
  if node -e "require.resolve('playwright')" > /dev/null 2>&1 && [ -d apps/web/dist ]; then
    mkdir -p "$WORK/web-a11y"
    if node apps/web/tests/e2e/a11y.cjs 4598 "$WORK/web-a11y" > "$WORK/web-a11y/a11y.log" 2>&1; then
      ok "dostępność: $(grep -m1 'Sprawdzono widoków' "$WORK/web-a11y/a11y.log")"
    else
      grep -E '^FAIL' "$WORK/web-a11y/a11y.log" | tail -n 20
      error "audyt dostępności (apps/web/tests/e2e/a11y.cjs)"
    fi
  else
    missing_tool "moduł playwright (NODE_PATH) albo apps/web/dist — audyt dostępności (apps/web/tests/e2e/a11y.cjs)"
  fi
  # Regresja wizualna porównuje zrzuty ekranów klienta web z wzorcami z apps/web/tests/e2e/baseline (aktualizacja wzorców: visual.cjs ... --update po zmianie wyglądu zatwierdzonej przez Danaco Official).
  if node -e "require.resolve('playwright')" > /dev/null 2>&1 && [ -d apps/web/dist ]; then
    mkdir -p "$WORK/web-visual"
    if node apps/web/tests/e2e/visual.cjs 4597 "$WORK/web-visual" > "$WORK/web-visual/visual.log" 2>&1; then
      ok "regresja wizualna: $(grep -m1 'Porównano widoków' "$WORK/web-visual/visual.log")"
    else
      grep -E '^FAIL' "$WORK/web-visual/visual.log" | tail -n 20
      error "regresja wizualna (apps/web/tests/e2e/visual.cjs; różnice w $WORK/web-visual)"
    fi
  else
    missing_tool "moduł playwright (NODE_PATH) albo apps/web/dist — regresja wizualna (apps/web/tests/e2e/visual.cjs)"
  fi
  # Test aktualizacji Androida wymaga wydania bieżącego w artefaktach (tools/release/build-android.sh) i emulatora strefy android.
  if [ "$DANACO_TOO_LADDER_ANDROID" = 1 ]; then
    logged_step android-update bash tools/release/test-update-android.sh || error "test aktualizacji Androida (tools/release/test-update-android.sh)"
    ok "aktualizacja Androida w miejscu z wersji poprzedniej"
  else
    skipped "test aktualizacji Androida — DANACO_TOO_LADDER_ANDROID=1 (tools/release/test-update-android.sh)"
  fi
  # Test aktualizacji Windows wymaga instalatorów NSIS i MSI wydania bieżącego w artefaktach oraz maszyny strefy windows.
  if [ "$DANACO_TOO_LADDER_WINDOWS" = 1 ]; then
    logged_step windows-update bash tools/release/test-update-windows.sh || error "test aktualizacji Windows (tools/release/test-update-windows.sh)"
    ok "aktualizacja Windows w miejscu z wersji poprzedniej (NSIS i MSI)"
  else
    skipped "test aktualizacji Windows — DANACO_TOO_LADDER_WINDOWS=1 (tools/release/test-update-windows.sh)"
  fi
fi

printf '\nladder %s: OK (%s kroków zielonych)\n' "$MODE" "$STEPS_OK"
exit 0

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
