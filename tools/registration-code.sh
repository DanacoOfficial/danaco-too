#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/registration-code.sh
# Responsibility:   Implements registration-code.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Danaco Too — wydanie kodu rejestracji urządzenia (pierwszego albo kolejnego) na danaco-nexus.
# Uruchamia `python -m danaco_too.admin pair` w środowisku usługi danaco-too.service: użytkownik usługi (danaco-too-embedding-api),
# EnvironmentFile=/etc/danaco/secrets/danaco-too/environment.env, zmienne Environment= jednostki (PYTHONPATH bieżącego
# wydania, gniazdo bazy), katalog roboczy i interpreter jednostki. Kod (10 znaków, ważny 10 minut, jednorazowy) jest
# wypisywany raz na standardowe wyjście; w bazie zostaje wyłącznie jego skrót, a wydanie trafia do dziennika audytowego
# (aktor admin:<NAZWA>). Kod wpisuje się na ekranie „Pierwsze urządzenie”: https://too.danaco-group.pl/app/#pierwsze-urzadzenie
# Użycie: tools/registration-code.sh [--by NAZWA]       (konto z sudo; domyślnie NAZWA = konto wywołujące)
set -euo pipefail
UNIT=danaco-too.service
WHO="${SUDO_USER:-$(id -un)}"
case "${1:-}" in
  --by) WHO="${2:?Podaj nazwę po --by}" ;;
  "") ;;
  *) echo "Użycie: $0 [--by NAZWA]" >&2; exit 2 ;;
esac
[[ "$WHO" =~ ^[A-Za-z0-9._-]{1,40}$ ]] || { echo "Nazwa po --by: litery, cyfry, kropka, podkreślnik, myślnik (do 40 znaków)." >&2; exit 2; }

value() { systemctl show -p "$1" --value "$UNIT"; }
USER="$(value User)"
DIRECTORY="$(value WorkingDirectory)"
ENVIRONMENT_FILE="$(value EnvironmentFiles)"
ENVIRONMENT_FILE="${ENVIRONMENT_FILE%% *}"
PYTHON="$(value ExecStart)"
PYTHON="${PYTHON#*path=}"
PYTHON="${PYTHON%% *}"
[ -n "$USER" ] && [ -x "$PYTHON" ] || { echo "Nie odczytano użytkownika albo interpretera jednostki $UNIT." >&2; exit 1; }

ARGUMENTS=(--quiet --pipe --wait --collect -p "User=$USER")
[ -n "$DIRECTORY" ] && ARGUMENTS+=(-p "WorkingDirectory=$DIRECTORY")
[ -n "$ENVIRONMENT_FILE" ] && ARGUMENTS+=(-p "EnvironmentFile=$ENVIRONMENT_FILE")
read -r -a VARIABLES <<< "$(value Environment)"
for variable in "${VARIABLES[@]}"; do ARGUMENTS+=(-E "$variable"); done

exec sudo -n systemd-run "${ARGUMENTS[@]}" "$PYTHON" -m danaco_too.admin pair --by "$WHO"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
