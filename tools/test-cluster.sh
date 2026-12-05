#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/test-cluster.sh
# Responsibility:   Implements test-cluster.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Uruchamia polecenie z tymczasowym klastrem PostgreSQL 18 + pgvector (gniazdo w katalogu tymczasowym, bez TCP).
#   tools/test-cluster.sh <polecenie> [argumenty...]
# Polecenie dostaje zmienne DANACO_TOO_TEST_PG_HOST, _PORT i _USER. Po poleceniu klaster jest zatrzymywany i usuwany.
# Kod wyjścia = kod polecenia.
# Programy PostgreSQL: katalog z `pg_config --bindir` albo zmienna DANACO_TOO_PG_BIN. Rozszerzenie pgvector: katalog z `share/` i `lib/`
# (domyślnie /danaco-nexus/danaco-services/postgresql/extensions/pgvector) albo zmienna DANACO_TOO_PGVECTOR.
set -u
. "$(dirname "${BASH_SOURCE[0]}")/config.sh" || exit 2
[ "$#" -ge 1 ] || { echo "Użycie: tools/test-cluster.sh <polecenie> [argumenty...]" >&2; exit 2; }

PG_BIN="$DANACO_TOO_PG_BIN"
PGVECTOR="$DANACO_TOO_PGVECTOR"
[ -x "$PG_BIN/initdb" ] && [ -d "$PGVECTOR/share" ] && [ -d "$PGVECTOR/lib" ] || {
  echo "test-cluster: brak programów PostgreSQL (DANACO_TOO_PG_BIN=$PG_BIN) albo pgvector ($PGVECTOR) — uruchom na danaco-nexus" >&2
  exit 3
}
PY="${PYTHON:-$(command -v python3)}"
BASE="${TMPDIR:-/tmp}"
[ -d "$BASE" ] || BASE=/tmp
DIRECTORY="$(mktemp -d "$BASE/too-pg.XXXXXX")"
PORT="$("$PY" -c 'import socket, sys; s = socket.socket(); s.bind((sys.argv[1], 0)); print(s.getsockname()[1])' "$DANACO_TOO_LOOPBACK_ADDRESS")"
stop() {
  "$PG_BIN/pg_ctl" -D "$DIRECTORY/data" -m immediate stop > /dev/null 2>&1
  rm -rf "$DIRECTORY" "$SOCKET_DIRECTORY"
}
SOCKET_DIRECTORY="$DIRECTORY/sock"
trap stop EXIT

# Gniazdo Unix ma limit 107 bajtów ścieżki: w głębokim katalogu tymczasowym (konto serwera) katalog gniazda leży pod krótką ścieżką w /tmp.
if [ "${#SOCKET_DIRECTORY}" -gt 70 ]; then
  SOCKET_DIRECTORY="$(mktemp -d /tmp/too-sock.XXXXXX)"
else
  mkdir "$SOCKET_DIRECTORY"
fi
"$PG_BIN/initdb" -D "$DIRECTORY/data" -U admin --auth=trust --encoding=UTF8 --locale=C.UTF-8 \
  --locale-provider=icu --icu-locale=pl-PL > "$DIRECTORY/log.txt" 2>&1 || {
  echo "test-cluster: initdb nie powiódł się (zob. $DIRECTORY/log.txt)" >&2
  cat "$DIRECTORY/log.txt" >&2
  exit 4
}
cat >> "$DIRECTORY/data/postgresql.conf" << END
listen_addresses = ''
port = $PORT
unix_socket_directories = '$SOCKET_DIRECTORY'
fsync = off
extension_control_path = '$PGVECTOR/share:\$system'
dynamic_library_path = '$PGVECTOR/lib:\$libdir'
END
"$PG_BIN/pg_ctl" -D "$DIRECTORY/data" -l "$DIRECTORY/log.txt" -w start > /dev/null || {
  echo "test-cluster: klaster nie wystartował" >&2
  cat "$DIRECTORY/log.txt" >&2
  exit 4
}

export DANACO_TOO_TEST_PG_HOST="$SOCKET_DIRECTORY"
export DANACO_TOO_TEST_PG_PORT="$PORT"
export DANACO_TOO_TEST_PG_USER=admin
"$@"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
