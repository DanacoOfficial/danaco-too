#!/usr/bin/env bash
# Drabina jakości Danaco Too (PC3 §T2.2).
#   tools/ladder.sh fast   składnia (wszystkie *.sh), lint, testy jednostkowe Pythona i TypeScript (node --test: apps/web, apps/extension),
#                          zgodność tekstów interfejsu, świeżość kontraktu i tokenów
#   tools/ladder.sh full   fast + testy integracyjne (mocki) + testy rdzenia na tymczasowym klastrze PostgreSQL 18
#                          + testy klientów, gdy narzędzia działają: tsc/vitest Windows, cargo test, gradle test (brak = jawne pominięcie)
#   tools/ladder.sh release  full + budżety rozmiaru, bezpieczeństwo (13 kontroli z tests/security), E2E rdzenia, wydajność rdzenia, zestawy platform
#                            (emulator Androida, maszyna windows, rozszerzenie — gdy LADDER_ANDROID/LADDER_WINDOWS/LADDER_EXTENSION=1)
#                            Na release brak narzędzia (node, ruff, cargo, gradle, skanery zależności i kodu, pnpm) to błąd, nie pominięcie
#                            (zmienne LADDER_RELEASE=1 i SEC11_WYMAGAJ=1 ustawia drabina).
#                            Tylko na danaco-nexus (klaster próbny, programy skanujące); bramka faz „testy bezpieczeństwa, wydajności i E2E” oraz „wydania” (PC3 §T2.2). Wyniki: artifacts/test-runs/release/<sha>-<krok>.log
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
# Brak narzędzia: na fast/full to jawne pominięcie, na release — błąd (bramka wydania nie może przechodzić bez narzędzia).
brak_narzedzia() {
  if [ "$TRYB" = release ]; then
    blad "brak narzędzia wymaganego na poziomie release: $1"
  else
    info "$1"
  fi
}

# --- 1. Składnia -------------------------------------------------------------
pokaz "1. składnia"
# Wszystkie śledzone skrypty *.sh (całe repozytorium, nie tylko tools/) oraz haki .githooks/* (ustalenie „bash -n tylko dla tools/*.sh i .githooks”).
SKRYPTY_POWLOKI=()
while IFS= read -r -d '' plik; do
  [ -f "$plik" ] && SKRYPTY_POWLOKI+=("$plik")
done < <(git ls-files -z '*.sh' 2> /dev/null)
if [ "${#SKRYPTY_POWLOKI[@]}" -eq 0 ]; then
  # katalog bez metadanych gita (np. rozpakowane archiwum): lista z systemu plików
  while IFS= read -r -d '' plik; do
    SKRYPTY_POWLOKI+=("$plik")
  done < <(find . \( -name node_modules -o -name target -o -name .venv -o -name .git \) -prune -o -name '*.sh' -type f -print0)
fi
for plik in .githooks/*; do
  [ -f "$plik" ] && SKRYPTY_POWLOKI+=("$plik")
done
for plik in "${SKRYPTY_POWLOKI[@]}"; do
  bash -n "$plik" || blad "składnia powłoki: $plik"
done
ok "powłoka (bash -n, ${#SKRYPTY_POWLOKI[@]} plików)"
if command -v shellcheck > /dev/null 2>&1; then
  # shellcheck jest dodatkiem: ostrzeżenia to informacja, nie błąd (nie zatrzymują drabiny)
  if shellcheck -x -S warning "${SKRYPTY_POWLOKI[@]}" > "$TMP/danaco-too-shellcheck.log" 2>&1; then
    ok "powłoka (shellcheck)"
  else
    info "shellcheck zgłosił ostrzeżenia (nie blokują): $TMP/danaco-too-shellcheck.log"
  fi
else
  info "shellcheck niedostępny — analiza statyczna skryptów powłoki"
fi

if command -v node > /dev/null 2>&1; then
  for plik in contracts/generate/*.mjs tools/*.mjs; do
    [ -f "$plik" ] || continue
    node --check "$plik" || blad "składnia JavaScript: $plik"
  done
  ok "JavaScript (node --check)"
else
  brak_narzedzia "node niedostępny — składnia JavaScript"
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
# ruff: kolejno .venv repozytorium, moduł ruff w interpreterze ($PY -m ruff), na końcu ruff z PATH (ustalenie „ruff pomijany, gdy nie ma go w PATH”).
RUFF=()
if [ -x "$KORZEN/.venv/bin/ruff" ]; then
  RUFF=("$KORZEN/.venv/bin/ruff")
elif [ -n "$PY" ] && "$PY" -c 'import ruff' > /dev/null 2>&1; then
  RUFF=("$PY" -m ruff)
elif command -v ruff > /dev/null 2>&1; then
  RUFF=(ruff)
fi
if [ "${#RUFF[@]}" -gt 0 ]; then
  "${RUFF[@]}" check --no-cache . || blad "ruff check"
  ok "Python (ruff check: ${RUFF[*]})"
else
  brak_narzedzia "ruff niedostępny (.venv/bin/ruff, $PY -m ruff, PATH) — lint Pythona"
fi
info "Kotlin (ktlint/detekt), Rust (clippy), ESLint — narzędzia na nexusie, dodawane w fazach „klient Android”, „klient Windows” i „rozszerzenie przeglądarki”"

# --- 3. Testy jednostkowe Pythona ---------------------------------------------
pokaz "3. testy jednostkowe Pythona"
uruchom_testy services/core/tests services/worker/tests tests/contract || blad "testy jednostkowe Pythona (rdzeń + worker + kontrakt)"
ok "testy: services/core/tests, services/worker/tests, tests/contract"

# --- 3b. Testy TypeScript uruchamiane przez node (bez instalacji zależności; node >= 22.18 usuwa typy sam) -------
pokaz "3b. testy TypeScript (node --test) i zgodność tekstów"
if command -v node > /dev/null 2>&1 && node -e 'process.exit(process.features.typescript ? 0 : 1)' > /dev/null 2>&1; then
  node --test 'apps/web/tests/*.test.ts' > "$TMP/danaco-too-node-web.log" 2>&1 \
    || { tail -n 40 "$TMP/danaco-too-node-web.log"; blad "testy klienta webowego (node --test apps/web/tests)"; }
  ok "testy: apps/web/tests ($(grep -E '^# pass ' "$TMP/danaco-too-node-web.log" | tr -dc '0-9') przeszło)"
  (cd apps/extension && node --test 'tests/unit/*.test.ts') > "$TMP/danaco-too-node-ext.log" 2>&1 \
    || { tail -n 40 "$TMP/danaco-too-node-ext.log"; blad "testy jednostkowe rozszerzenia (apps/extension: node --test tests/unit)"; }
  ok "testy: apps/extension/tests/unit ($(grep -E '^# pass ' "$TMP/danaco-too-node-ext.log" | tr -dc '0-9') przeszło)"
  node apps/web/tools/eksport-tekstow.ts --sprawdz || blad "teksty interfejsu niezgodne z contracts/tekst-pl.json (node apps/web/tools/eksport-tekstow.ts)"
  ok "teksty interfejsu zgodne z contracts/tekst-pl.json"
else
  brak_narzedzia "node (z obsługą TypeScript, >= 22.18) niedostępny — testy apps/web, apps/extension i eksport tekstów"
fi

# --- 4. Świeżość wytworów generatorów ----------------------------------------
pokaz "4. świeżość kontraktu i tokenów"
bash tools/check-freshness.sh || blad "świeżość wytworów generatorów (uruchom: node contracts/generate/generate.mjs oraz node tools/generate-tokens.mjs)"
ok "kontrakt i tokeny świeże"

# --- 5. Testy integracyjne (full i release) --------------------------------------
if [ "$TRYB" = full ] || [ "$TRYB" = release ]; then
  pokaz "5. testy integracyjne (mocki)"
  if "$PY" -c 'import pytest' > /dev/null 2>&1; then
    # testy rdzenia z bazą (tests/integration/core) uruchamia krok „testy integracyjne rdzenia” na tymczasowym klastrze PostgreSQL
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

  # --- 6b. Testy klientów: Windows (TypeScript i Rust), biblioteki Kotlin (ustalenie „Drabina nie uruchamia testów TS/Kotlin/Rust”) --------------------------------
  # Narzędzie „działa”, gdy da się je uruchomić w tym środowisku; na full brak to jawne pominięcie, na release — błąd.
  pokaz "6b. testy klientów (tsc i vitest Windows, cargo test, gradle test)"
  if [ -x apps/windows/node_modules/.bin/tsc ] && [ -x apps/windows/node_modules/.bin/vitest ]; then
    (cd apps/windows && node_modules/.bin/tsc --noEmit && node_modules/.bin/vitest run) || blad "tsc/vitest klienta Windows (apps/windows)"
    ok "testy: apps/windows (tsc --noEmit, vitest run)"
  else
    brak_narzedzia "tsc/vitest klienta Windows — brak apps/windows/node_modules (pnpm install w korzeniu)"
  fi
  # Tauri na Linuksie wymaga bibliotek systemowych WebKitGTK (pkg-config); bez nich cargo test nie zbuduje skrzynki
  if command -v cargo > /dev/null 2>&1 && { [ "$(uname -s)" != Linux ] || pkg-config --exists webkit2gtk-4.1 2> /dev/null; }; then
    cargo test --manifest-path apps/windows/src-tauri/Cargo.toml || blad "cargo test (apps/windows/src-tauri)"
    ok "testy: apps/windows/src-tauri (cargo test)"
  else
    brak_narzedzia "cargo albo biblioteki systemowe Tauri (webkit2gtk-4.1) niedostępne — cargo test (apps/windows/src-tauri)"
  fi
  # Moduły Kotlin zależą od wtyczki Android Library, więc gradle wymaga Android SDK
  if command -v gradle > /dev/null 2>&1 && { [ -n "${ANDROID_HOME:-}" ] || [ -n "${ANDROID_SDK_ROOT:-}" ]; }; then
    (cd packages/kotlin && gradle --no-daemon -q test) || blad "gradle test (packages/kotlin)"
    ok "testy: packages/kotlin (gradle test)"
  else
    brak_narzedzia "gradle albo Android SDK (ANDROID_HOME) niedostępne — gradle test (packages/kotlin)"
  fi
fi

# --- 7–12. Bramka wydania (tylko release; PC3 §T2.2) ------------------------------
if [ "$TRYB" = release ]; then
  SHA="$(git rev-parse --short=12 HEAD 2> /dev/null || echo bez-gita)"
  [ -z "$(git status --porcelain 2> /dev/null)" ] || SHA="$SHA-zmiany"
  WYNIK_RELEASE="$KORZEN/artifacts/test-runs/release"
  mkdir -p "$WYNIK_RELEASE"
  # Wymagania wydania: klaster próbny i zależności rdzenia (tylko danaco-nexus) — ich brak to błąd, nie pominięcie.
  # Bramka wydania nie przepuszcza pominięć: testy manifestów (node) i skany zależności i kodu traktują brak narzędzia jak błąd.
  export LADDER_RELEASE=1 SEC11_WYMAGAJ=1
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
  krok_logowany rozmiary bash tests/performance/budzety_rozmiaru.sh --wymagaj || blad "budżety rozmiaru (tests/performance/budzety_rozmiaru.sh)"
  ok "budżety rozmiaru"

  pokaz "8. bezpieczeństwo: 13 kontroli na klastrze próbnym"
  krok_logowany bezpieczenstwo-testy bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$WYNIK_RELEASE/$SHA-bezpieczenstwo.xml" tests/security || blad "testy bezpieczeństwa (tests/security)"
  ok "testy: tests/security (wstrzyknięcia, urządzenia, audyt, wytwory + manifesty)"
  # PIPESTATUS w krok_logowany przekazuje kod skryptu; „ok” dla skanów tylko przy kodzie 0 (błąd skanera = błąd kroku)
  krok_logowany bezpieczenstwo-skany bash tests/security/skany.sh "$WYNIK_RELEASE/$SHA-skany" || blad "skany zależności i kodu (tests/security/skany.sh)"
  ok "skany zależności i kodu, sekrety w historii"
  if [ -n "${DANACO_TOO_STAGING_URL:-}" ]; then
    krok_logowany staging bash tests/security/api_staging.sh "$DANACO_TOO_STAGING_URL" "$WYNIK_RELEASE/$SHA-staging" \
      || blad "kontrola TLS i nagłówków API na staging (tests/security/api_staging.sh)"
    ok "kontrola TLS i nagłówków API: staging"
  else
    info "kontrola TLS i nagłówków API — brak DANACO_TOO_STAGING_URL (staging: T8-Q8)"
  fi
  if [ -n "${DANACO_TOO_ARTEFAKTY:-}" ]; then
    ok "klucze, adresy wewnętrzne, sudo i klucze SSH na rozpakowanych artefaktach: wykonane w kroku testów (DANACO_TOO_ARTEFAKTY=$DANACO_TOO_ARTEFAKTY)"
  else
    info "klucze, adresy wewnętrzne, sudo i klucze SSH na artefaktach (APK, NSIS, ZIP) — brak DANACO_TOO_ARTEFAKTY; skanowane tylko źródła klientów"
  fi

  pokaz "9. E2E: scenariusze odbioru (część rdzeniowa)"
  krok_logowany e2e bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider \
    --junitxml="$WYNIK_RELEASE/$SHA-e2e.xml" tests/e2e || blad "testy E2E (tests/e2e)"
  ok "testy: tests/e2e (rdzeń; części urządzeniowe pominięte do czasu faz „klient Android”, „klient Windows” i „rozszerzenie przeglądarki”)"

  pokaz "10. wydajność rdzenia (kolejka offline, pamięć rdzenia, TTFB API)"
  krok_logowany wydajnosc bash tools/klaster-testowy.sh "$PY" tests/performance/pomiar_rdzenia.py \
    --wyniki "$WYNIK_RELEASE/$SHA-wydajnosc" || blad "wydajność rdzenia (tests/performance/pomiar_rdzenia.py)"
  ok "wydajność rdzenia: cele z cele.json spełnione"

  pokaz "11. zestawy platform (emulator Androida, maszyna windows, rozszerzenie)"
  if [ "${LADDER_ANDROID:-0}" = 1 ]; then
    krok_logowany android env DANACO_TOO_E2E_ANDROID=1 bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || blad "zestaw emulatora Androida (tests/e2e z DANACO_TOO_E2E_ANDROID=1)"
    krok_logowany android-start bash tests/performance/urzadzenia/start_android.sh zimny || blad "start Androida: zimny"
    krok_logowany android-start-cieply bash tests/performance/urzadzenia/start_android.sh cieply || blad "start Androida: ciepły"
    ok "emulator Androida: przepływy E2E i start aplikacji"
  else
    info "emulator Androida — LADDER_ANDROID=1 po scaleniu fazy „klient Android” (instrumentacja, maestro, start, bateria-trend)"
  fi
  if [ "${LADDER_WINDOWS:-0}" = 1 ]; then
    krok_logowany windows env DANACO_TOO_E2E_WINDOWS=1 bash tools/klaster-testowy.sh "$PY" -m pytest -q -p no:cacheprovider tests/e2e \
      || blad "zestaw maszyny windows (tests/e2e z DANACO_TOO_E2E_WINDOWS=1)"
    ok "maszyna windows: przepływy E2E"
  else
    info "maszyna windows — LADDER_WINDOWS=1 po scaleniu fazy „klient Windows” (budowa, WebDriver, start, aktualizacja)"
  fi
  if [ "${LADDER_EXTENSION:-0}" = 1 ]; then
    # Zestaw Playwright rozszerzenia (apps/extension/tests/e2e) na atrapie rdzenia; wynik junit — każde pominięcie to błąd (ustalenie „E2E platform przechodzą pozornie (brak adaptera)”),
    # bo pominięty test rozszerzenia oznacza, że przepływ nie został sprawdzony.
    command -v pnpm > /dev/null 2>&1 || blad "release z LADDER_EXTENSION=1 wymaga pnpm"
    JUNIT_ROZSZERZENIE="$WYNIK_RELEASE/$SHA-rozszerzenie.xml"
    rm -f "$JUNIT_ROZSZERZENIE"
    krok_logowany rozszerzenie bash -c 'pnpm --dir apps/extension install --frozen-lockfile \
      && pnpm --dir apps/extension run build:e2e \
      && PLAYWRIGHT_JUNIT_OUTPUT_FILE="$1" pnpm --dir apps/extension run e2e --reporter=list,junit' _ "$JUNIT_ROZSZERZENIE" \
      || blad "zestaw rozszerzenia (pnpm --dir apps/extension run build:e2e && run e2e)"
    [ -s "$JUNIT_ROZSZERZENIE" ] || blad "brak wyniku junit zestawu rozszerzenia: $JUNIT_ROZSZERZENIE"
    POMINIETE="$("$PY" - "$JUNIT_ROZSZERZENIE" << 'KONIEC'
import sys
import xml.etree.ElementTree as ET

korzen = ET.parse(sys.argv[1]).getroot()
print(sum(1 for _ in korzen.iter("skipped")))
KONIEC
)" || blad "nie udało się odczytać wyniku junit: $JUNIT_ROZSZERZENIE"
    [ "$POMINIETE" = 0 ] || blad "zestaw rozszerzenia: pominięte testy ($POMINIETE) w $JUNIT_ROZSZERZENIE"
    ok "rozszerzenie: przepływy E2E (Playwright, 0 pominiętych)"
  else
    info "rozszerzenie — LADDER_EXTENSION=1 po scaleniu fazy „rozszerzenie przeglądarki” (Playwright, nakładka, CSP)"
  fi

  pokaz "12. dostępność, regresja wizualna, aktualizacje"
  info "dostępność, regresja wizualna, test aktualizacji APK/Tauri — zestawy powstają w następnych pakietach fazy „testy bezpieczeństwa, wydajności i E2E”"
fi

printf '\nladder %s: OK (%s kroków zielonych)\n' "$TRYB" "$KROKI_OK"
exit 0
