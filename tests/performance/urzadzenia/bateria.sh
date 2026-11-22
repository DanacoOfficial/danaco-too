#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# P06–P08: bateria — słowo aktywujące ≤ 250 mAh/dobę, usługa w tle ≤ 90 mAh/dobę, łącznie ≤ 350 mAh/dobę.
#   tests/performance/urzadzenia/bateria.sh slowo|tlo|razem [pakiet] [godziny]
# Procedura (telefon, bez ładowania): `dumpsys batterystats --reset`, odczekać N godzin (domyślnie 8, ekran zgaszony),
# `dumpsys batterystats <pakiet>` → „Estimated power use (mAh)”, przeliczenie na dobę × 24/N. Emulator: tylko wybudzenia i czas CPU (trend).
# Pomiar odbiorczy wykonuje się na telefonie Danaco Official.
set -u
TRYB="${1:-razem}"
PAKIET="${2:-pl.danaco.too}"
GODZINY="${3:-8}"
ADB="${ADB:-adb}"
command -v "$ADB" > /dev/null 2>&1 || { echo "[POMINIĘTO] brak adb"; exit 0; }
$ADB shell pm list packages 2> /dev/null | grep -q "package:$PAKIET" || { echo "[POMINIĘTO] aplikacja $PAKIET nie jest zainstalowana"; exit 0; }
case "$TRYB" in
  slowo) LIMIT=250 ;;
  tlo) LIMIT=90 ;;
  razem) LIMIT=350 ;;
  *) echo "Użycie: bateria.sh slowo|tlo|razem [pakiet] [godziny]" >&2; exit 2 ;;
esac
$ADB shell dumpsys batterystats --reset > /dev/null
echo "pomiar $TRYB: czekam ${GODZINY} h (ekran zgaszony, bez ładowania)…"
sleep $((GODZINY * 3600))
MAH="$($ADB shell dumpsys batterystats "$PAKIET" | tr -d '\r' | awk -F'[: ]+' '/Estimated power use/ {found=1} found && /Uid/ {for (i=1;i<=NF;i++) if ($i ~ /^[0-9.]+$/) {print $i; exit}}')"
[ -n "$MAH" ] || { echo "nie udało się odczytać zużycia (dumpsys batterystats)"; exit 1; }
NA_DOBE="$(awk -v m="$MAH" -v h="$GODZINY" 'BEGIN {printf "%.1f", m * 24 / h}')"
echo "zużycie $TRYB: ${MAH} mAh w ${GODZINY} h → ${NA_DOBE} mAh/dobę (limit ${LIMIT})"
awk -v n="$NA_DOBE" -v l="$LIMIT" 'BEGIN {exit !(n <= l)}'
