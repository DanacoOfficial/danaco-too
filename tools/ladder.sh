#!/usr/bin/env bash
# Drabina jakości Danaco Too (PC3 §T2.2).
#   tools/ladder.sh fast   składnia, lint dostępnych języków, testy jednostkowe Pythona, świeżość kontraktu i tokenów
#   tools/ladder.sh full   fast + testy integracyjne (mocki) + testy rdzenia na tymczasowym klastrze PostgreSQL 18
# Kod wyjścia: 0 = wszystko zielone, ≠ 0 = pierwszy nieudany krok.
set -u
set -o pipefail

KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN" || exit 2

TRYB="${1:-fast}"
case "$TRYB" in
  fast | szybka) TRYB=fast ;;
  full | pelna) TRYB=full ;;
  *)
    echo "Użycie: tools/ladder.sh fast|full" >&2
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

# --- 5. Testy integracyjne (tylko full) -----------------------------------------
if [ "$TRYB" = full ]; then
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

printf '\nladder %s: OK (%s kroków zielonych)\n' "$TRYB" "$KROKI_OK"
exit 0
