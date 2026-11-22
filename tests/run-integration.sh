#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Testy integracyjne rdzenia z tymczasowym klastrem PostgreSQL 18 + pgvector.
#   tests/run-integration.sh core [argumenty pytest]
# Klaster powstaje w katalogu tymczasowym (gniazdo, bez TCP, ICU pl-PL), po testach jest zatrzymywany i usuwany.
# Skrypt klastra: skill psql (scripts/klaster-probny.sh), ścieżkę można zmienić zmienną KLASTER_PROBNY.
# Wynik: artifacts/test-runs/core/<sha>.log oraz <sha>.xml (JUnit). Kod wyjścia = kod pytest (0 = zielono).
set -u
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN" || exit 2

if [ "${1:-}" != core ]; then
  echo "Użycie: tests/run-integration.sh core [argumenty pytest]" >&2
  exit 2
fi
shift

if [ -n "${PYTHON:-}" ]; then
  PY="$PYTHON"
elif [ -x "$KORZEN/.venv/bin/python" ]; then
  PY="$KORZEN/.venv/bin/python"
else
  PY="$(command -v python3 || true)"
fi
"$PY" -c 'import pytest, asyncpg, starlette' 2> /dev/null || {
  echo "run-integration: brak pytest/asyncpg/starlette w $PY (tools/setup-venv.sh)" >&2
  exit 3
}

SKRYPT="${KLASTER_PROBNY:-/danaco-nexus/danaco-programs/katalog/skille/psql/scripts/klaster-probny.sh}"
command -v initdb > /dev/null 2>&1 && [ -f "$SKRYPT" ] || {
  echo "run-integration: brak initdb albo skryptu klastra próbnego ($SKRYPT) — uruchom na danaco-nexus" >&2
  exit 3
}

BAZA="${TMPDIR:-/tmp}"
[ -d "$BAZA" ] || BAZA=/tmp
KATALOG="$(mktemp -d "$BAZA/too-pg.XXXXXX")"
PORT="$("$PY" -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
zatrzymaj() {
  sh "$SKRYPT" stop "$KATALOG" > /dev/null 2>&1
  rm -rf "$KATALOG"
}
trap zatrzymaj EXIT
sh "$SKRYPT" start "$KATALOG" "$PORT" --rozszerzenia || {
  echo "run-integration: klaster próbny nie wystartował (zob. $KATALOG/log.txt)" >&2
  exit 4
}

export DANACO_TOO_TEST_PG_HOST="$KATALOG/sock"
export DANACO_TOO_TEST_PG_PORT="$PORT"
export DANACO_TOO_TEST_PG_USER=admin
export PYTHONPATH="$KORZEN/services/core/src:$KORZEN/services/worker/src:$KORZEN/packages/python${PYTHONPATH:+:$PYTHONPATH}"
export PYTHONDONTWRITEBYTECODE=1

SHA="$(git rev-parse --short=12 HEAD 2> /dev/null || echo bez-gita)"
[ -z "$(git status --porcelain 2> /dev/null)" ] || SHA="$SHA-zmiany"
WYNIK="$KORZEN/artifacts/test-runs/core"
mkdir -p "$WYNIK"
echo "== klaster próbny: $(psql --version 2> /dev/null | head -1), gniazdo $DANACO_TOO_TEST_PG_HOST, port $PORT"
"$PY" -m pytest -p no:cacheprovider -q --junitxml="$WYNIK/$SHA.xml" tests/integration/core "$@" 2>&1 | tee "$WYNIK/$SHA.log"
KOD="${PIPESTATUS[0]}"
echo "== wynik: $WYNIK/$SHA.log (kod pytest: $KOD)"
exit "$KOD"
