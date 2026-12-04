#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Danaco Too — wydanie kodu rejestracji urządzenia (pierwszego albo kolejnego) na danaco-nexus.
# Uruchamia `python -m danaco_too.admin pair` w środowisku usługi danaco-too.service: użytkownik usługi (danaco-too-embedding-api),
# EnvironmentFile=/etc/danaco/secrets/danaco-too/environment.env, zmienne Environment= jednostki (PYTHONPATH bieżącego
# wydania, gniazdo bazy), katalog roboczy i interpreter jednostki. Kod (10 znaków, ważny 10 minut, jednorazowy) jest
# wypisywany raz na standardowe wyjście; w bazie zostaje wyłącznie jego skrót, a wydanie trafia do dziennika audytowego
# (aktor admin:<NAZWA>). Kod wpisuje się na ekranie „Pierwsze urządzenie”: https://too.danaco-group.pl/app/#pierwsze-urzadzenie
# Użycie: tools/registration-code.sh [--by NAZWA]       (konto z sudo; domyślnie NAZWA = konto wywołujące)
set -euo pipefail
JEDNOSTKA=danaco-too.service
KTO="${SUDO_USER:-$(id -un)}"
case "${1:-}" in
  --by) KTO="${2:?Podaj nazwę po --by}" ;;
  "") ;;
  *) echo "Użycie: $0 [--by NAZWA]" >&2; exit 2 ;;
esac
[[ "$KTO" =~ ^[A-Za-z0-9._-]{1,40}$ ]] || { echo "Nazwa po --by: litery, cyfry, kropka, podkreślnik, myślnik (do 40 znaków)." >&2; exit 2; }

wartosc() { systemctl show -p "$1" --value "$JEDNOSTKA"; }
UZYTKOWNIK="$(wartosc User)"
KATALOG="$(wartosc WorkingDirectory)"
PLIK_SRODOWISKA="$(wartosc EnvironmentFiles)"
PLIK_SRODOWISKA="${PLIK_SRODOWISKA%% *}"
PYTHON="$(wartosc ExecStart)"
PYTHON="${PYTHON#*path=}"
PYTHON="${PYTHON%% *}"
[ -n "$UZYTKOWNIK" ] && [ -x "$PYTHON" ] || { echo "Nie odczytano użytkownika albo interpretera jednostki $JEDNOSTKA." >&2; exit 1; }

ARGUMENTY=(--quiet --pipe --wait --collect -p "User=$UZYTKOWNIK")
[ -n "$KATALOG" ] && ARGUMENTY+=(-p "WorkingDirectory=$KATALOG")
[ -n "$PLIK_SRODOWISKA" ] && ARGUMENTY+=(-p "EnvironmentFile=$PLIK_SRODOWISKA")
read -r -a ZMIENNE <<< "$(wartosc Environment)"
for zmienna in "${ZMIENNE[@]}"; do ARGUMENTY+=(-E "$zmienna"); done

exec sudo -n systemd-run "${ARGUMENTY[@]}" "$PYTHON" -m danaco_too.admin pair --by "$KTO"
