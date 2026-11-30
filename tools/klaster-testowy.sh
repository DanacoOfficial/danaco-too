#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Uruchamia polecenie z tymczasowym klastrem PostgreSQL 18 + pgvector (gniazdo w katalogu tymczasowym, bez TCP).
#   tools/klaster-testowy.sh <polecenie> [argumenty...]
# Polecenie dostaje zmienne: DANACO_TOO_TEST_PG_HOST, _PORT, _USER (jak w tests/run-integration.sh) oraz
# DANACO_TOO_TEST_PG_SOCKET_DIR. Po poleceniu klaster jest zatrzymywany i usuwany. Kod wyjścia = kod polecenia.
# Skrypt klastra: skill psql (scripts/klaster-probny.sh), ścieżkę można zmienić zmienną KLASTER_PROBNY.
set -u
[ "$#" -ge 1 ] || { echo "Użycie: tools/klaster-testowy.sh <polecenie> [argumenty...]" >&2; exit 2; }

SKRYPT="${KLASTER_PROBNY:-/danaco-nexus/danaco-programs/katalog/skille/psql/scripts/klaster-probny.sh}"
command -v initdb > /dev/null 2>&1 && [ -f "$SKRYPT" ] || {
  echo "klaster-testowy: brak initdb albo skryptu klastra próbnego ($SKRYPT) — uruchom na danaco-nexus" >&2
  exit 3
}
PY="${PYTHON:-$(command -v python3)}"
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
  echo "klaster-testowy: klaster próbny nie wystartował (zob. $KATALOG/log.txt)" >&2
  exit 4
}
export DANACO_TOO_TEST_PG_HOST="$KATALOG/sock"
export DANACO_TOO_TEST_PG_PORT="$PORT"
export DANACO_TOO_TEST_PG_USER=admin
"$@"
