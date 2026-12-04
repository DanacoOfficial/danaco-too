#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Uruchamia polecenie z tymczasowym klastrem PostgreSQL 18 + pgvector (gniazdo w katalogu tymczasowym, bez TCP).
#   tools/test-cluster.sh <polecenie> [argumenty...]
# Polecenie dostaje zmienne DANACO_TOO_TEST_PG_HOST, _PORT i _USER. Po poleceniu klaster jest zatrzymywany i usuwany.
# Kod wyjścia = kod polecenia.
# Programy PostgreSQL: katalog z `pg_config --bindir` albo zmienna PG_BIN. Rozszerzenie pgvector: katalog z `share/` i `lib/`
# (domyślnie /danaco-nexus/danaco-services/postgresql/extensions/pgvector) albo zmienna DANACO_TOO_PGVECTOR.
set -u
[ "$#" -ge 1 ] || { echo "Użycie: tools/test-cluster.sh <polecenie> [argumenty...]" >&2; exit 2; }

PG_BIN="${PG_BIN:-$(pg_config --bindir 2> /dev/null)}"
PGVECTOR="${DANACO_TOO_PGVECTOR:-/danaco-nexus/danaco-services/postgresql/extensions/pgvector}"
[ -x "$PG_BIN/initdb" ] && [ -d "$PGVECTOR/share" ] && [ -d "$PGVECTOR/lib" ] || {
  echo "test-cluster: brak programów PostgreSQL (PG_BIN=$PG_BIN) albo pgvector ($PGVECTOR) — uruchom na danaco-nexus" >&2
  exit 3
}
PY="${PYTHON:-$(command -v python3)}"
BAZA="${TMPDIR:-/tmp}"
[ -d "$BAZA" ] || BAZA=/tmp
KATALOG="$(mktemp -d "$BAZA/too-pg.XXXXXX")"
PORT="$("$PY" -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
zatrzymaj() {
  "$PG_BIN/pg_ctl" -D "$KATALOG/data" -m immediate stop > /dev/null 2>&1
  rm -rf "$KATALOG"
}
trap zatrzymaj EXIT

mkdir "$KATALOG/sock"
"$PG_BIN/initdb" -D "$KATALOG/data" -U admin --auth=trust --encoding=UTF8 --locale=C.UTF-8 \
  --locale-provider=icu --icu-locale=pl-PL > "$KATALOG/log.txt" 2>&1 || {
  echo "test-cluster: initdb nie powiódł się (zob. $KATALOG/log.txt)" >&2
  cat "$KATALOG/log.txt" >&2
  exit 4
}
cat >> "$KATALOG/data/postgresql.conf" << KONIEC
listen_addresses = ''
port = $PORT
unix_socket_directories = '$KATALOG/sock'
fsync = off
extension_control_path = '$PGVECTOR/share:\$system'
dynamic_library_path = '$PGVECTOR/lib:\$libdir'
KONIEC
"$PG_BIN/pg_ctl" -D "$KATALOG/data" -l "$KATALOG/log.txt" -w start > /dev/null || {
  echo "test-cluster: klaster nie wystartował" >&2
  cat "$KATALOG/log.txt" >&2
  exit 4
}

export DANACO_TOO_TEST_PG_HOST="$KATALOG/sock"
export DANACO_TOO_TEST_PG_PORT="$PORT"
export DANACO_TOO_TEST_PG_USER=admin
"$@"
