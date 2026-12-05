#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/performance/devices/battery.sh
# Responsibility:   Implements battery.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# P06–P08: bateria — słowo aktywujące ≤ 250 mAh/dobę, usługa w tle ≤ 90 mAh/dobę, łącznie ≤ 350 mAh/dobę.
#   tests/performance/devices/battery.sh word|background|total [package] [hours]
# Procedura (telefon, bez ładowania): `dumpsys batterystats --reset`, odczekać N godzin (domyślnie 8, ekran zgaszony),
# `dumpsys batterystats <pakiet>` → „Estimated power use (mAh)”, przeliczenie na dobę × 24/N. Emulator: tylko wybudzenia i czas CPU (trend).
# Pomiar odbiorczy wykonuje się na telefonie Danaco Official.
set -u
. "$(dirname "${BASH_SOURCE[0]}")/../../../tools/config.sh" || exit 2
MODE="${1:-total}"
PACKAGE="${2:-pl.danaco.too}"
HOURS="${3:-8}"
ADB="$DANACO_TOO_ADB"
command -v "$ADB" > /dev/null 2>&1 || { echo "[POMINIĘTO] brak adb"; exit 0; }
$ADB shell pm list packages 2> /dev/null | grep -q "package:$PACKAGE" || { echo "[POMINIĘTO] aplikacja $PACKAGE nie jest zainstalowana"; exit 0; }
case "$MODE" in
  word) LIMIT=250 ;;
  background) LIMIT=90 ;;
  total) LIMIT=350 ;;
  *) echo "Użycie: battery.sh word|background|total [package] [hours]" >&2; exit 2 ;;
esac
$ADB shell dumpsys batterystats --reset > /dev/null
echo "pomiar $MODE: czekam ${HOURS} h (ekran zgaszony, bez ładowania)…"
sleep $((HOURS * 3600))
MILLIAMP_HOURS="$($ADB shell dumpsys batterystats "$PACKAGE" | tr -d '\r' | awk -F'[: ]+' '/Estimated power use/ {found=1} found && /Uid/ {for (i=1;i<=NF;i++) if ($i ~ /^[0-9.]+$/) {print $i; exit}}')"
[ -n "$MILLIAMP_HOURS" ] || { echo "nie udało się odczytać zużycia (dumpsys batterystats)"; exit 1; }
PER_DAY="$(awk -v m="$MILLIAMP_HOURS" -v h="$HOURS" 'BEGIN {printf "%.1f", m * 24 / h}')"
echo "zużycie $MODE: ${MILLIAMP_HOURS} mAh w ${HOURS} h → ${PER_DAY} mAh/dobę (limit ${LIMIT})"
awk -v n="$PER_DAY" -v l="$LIMIT" 'BEGIN {exit !(n <= l)}'

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
