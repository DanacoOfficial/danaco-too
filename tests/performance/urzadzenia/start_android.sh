#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# P02/P03: start aplikacji Android — zimny (≤ 1,5 s) i ciepły (≤ 0,5 s), mediana z 10 przebiegów (`adb shell am start -W`, TotalTime).
#   tests/performance/urzadzenia/start_android.sh zimny|cieply [pakiet] [aktywnosc]
# Wymaga emulatora `android` (trend) albo telefonu referencyjnego (pomiar odbiorczy).
# Polecenie adb: ADB (domyślnie `adb`); na nexusie przez program android-emulator (describe przed użyciem).
set -u
TRYB="${1:-zimny}"
PAKIET="${2:-pl.danaco.too}"
AKTYWNOSC="${3:-.MainActivity}"
ADB="${ADB:-adb}"
command -v "$ADB" > /dev/null 2>&1 || { echo "[POMINIĘTO] brak adb (ustaw ADB albo uruchom na nexusie z emulatorem)"; exit 0; }
$ADB shell pm list packages 2> /dev/null | grep -q "package:$PAKIET" || { echo "[POMINIĘTO] aplikacja $PAKIET nie jest zainstalowana"; exit 0; }
CZASY=()
for i in $(seq 1 10); do
  if [ "$TRYB" = zimny ]; then
    $ADB shell am force-stop "$PAKIET"
  else
    $ADB shell input keyevent KEYCODE_HOME
  fi
  sleep 1
  WYNIK="$($ADB shell am start -W -n "$PAKIET/$AKTYWNOSC" | tr -d '\r')"
  CZAS="$(printf '%s\n' "$WYNIK" | awk -F': ' '/TotalTime/ {print $2}')"
  CZASY+=("$CZAS")
done
MEDIANA="$(printf '%s\n' "${CZASY[@]}" | sort -n | awk '{a[NR]=$1} END {print a[int((NR+1)/2)]}')"
LIMIT=1500
[ "$TRYB" = zimny ] || LIMIT=500
echo "start $TRYB: mediana ${MEDIANA} ms (limit ${LIMIT} ms), przebiegi: ${CZASY[*]}"
[ "$MEDIANA" -le "$LIMIT" ]
