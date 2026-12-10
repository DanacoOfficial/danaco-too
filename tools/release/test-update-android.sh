#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/test-update-android.sh
# Responsibility:   Tests the in-place update of the Android release from the previous version.
# Dependencies:     tools/release/lib.sh, tools/release/build-android.sh, danaco-vm
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
#
# Test aktualizacji Androida: poprzednia wersja (budowana z tego samego drzewa z numerem wersji pomniejszonym o jeden w osobnym
# worktree, podpisana kluczem wydania) jest instalowana w emulatorze strefy android, uruchamiana i oznaczana plikiem w katalogu
# danych; następnie wydanie bieżące (artefakt z <RESULT>/<version>/) jest instalowane nad nią (adb install -r), co wymaga tego
# samego certyfikatu i wyższego versionCode. Test zalicza się, gdy wersja aplikacji wzrosła, plik w katalogu danych przetrwał,
# aplikacja uruchamia się po aktualizacji, a logcat nie zawiera awarii pakietu.
#   tools/release/test-update-android.sh [poprzedni_plik.apk]
# Bez argumentu skrypt buduje poprzednią wersję. Zmienne: DANACO_TOO_UPDATE_TEST_JOB (nazwa zadania maszyny, domyślnie too-update-android).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items danaco-vm jq git apksigner
PACKAGE="pl.danaco.too"
JOB="${DANACO_TOO_UPDATE_TEST_JOB:-too-update-android}"
CURRENT_VERSION="$(version)"
CURRENT_CODE="$(version_code)"
CURRENT_APK="$RESULT/$CURRENT_VERSION/danaco-too-$CURRENT_VERSION.apk"
[ -s "$CURRENT_APK" ] || error "brak wydania bieżącego: $CURRENT_APK (najpierw tools/release/build-android.sh)"
[ "$CURRENT_CODE" -gt 1 ] || error "versionCode $CURRENT_CODE nie ma poprzednika"

WORKING="$(mktemp -d "${TMPDIR:-/tmp}/too-update-XXXXXX")"
WORKTREE="$WORKING/tree"
vm() { danaco-vm --zadanie "$JOB" android "$@"; }
finish() {
  local code=$?
  vm stop > /dev/null 2>&1 || true
  git -C "$ROOT" worktree remove --force "$WORKTREE" > /dev/null 2>&1 || true
  rm -rf "$WORKING"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP

mkdir -p "$WORKING/apk"
if [ -n "${1:-}" ]; then
  [ -s "$1" ] || error "brak pliku poprzedniej wersji: $1"
  cp "$1" "$WORKING/apk/previous.apk"
else
  PREVIOUS_CODE=$((CURRENT_CODE - 1))
  PREVIOUS_VERSION="${CURRENT_VERSION%.*}.$(( ${CURRENT_VERSION##*.} > 0 ? ${CURRENT_VERSION##*.} - 1 : 0 ))"
  info "budowa poprzedniej wersji $PREVIOUS_VERSION (versionCode $PREVIOUS_CODE) w worktree"
  git -C "$ROOT" worktree add --detach "$WORKTREE" HEAD > /dev/null
  git -C "$ROOT" diff --quiet HEAD -- || git -C "$ROOT" diff HEAD | git -C "$WORKTREE" apply
  jq --arg v "$PREVIOUS_VERSION" --argjson c "$PREVIOUS_CODE" '.version=$v | .codeVersion=$c' \
    "$WORKTREE/contracts/schemas/version.json" > "$WORKING/version.json"
  cp "$WORKING/version.json" "$WORKTREE/contracts/schemas/version.json"
  # Budowa jest cicha przez kilka minut, a nadzorca zadań kończy zadanie bez wyjścia; linia postępu co minutę podtrzymuje zadanie.
  DANACO_TOO_RELEASE_RESULT="$WORKING/result" bash "$WORKTREE/tools/release/build-android.sh" > "$WORKING/build.log" 2>&1 &
  BUILD_PID=$!
  while kill -0 "$BUILD_PID" 2> /dev/null; do sleep 20; info "budowa trwa..."; done
  wait "$BUILD_PID" || { tail -n 20 "$WORKING/build.log"; error "budowa poprzedniej wersji nie powiodła się"; }
  cp "$WORKING/result/$PREVIOUS_VERSION/danaco-too-$PREVIOUS_VERSION.apk" "$WORKING/apk/previous.apk"
fi
cp "$CURRENT_APK" "$WORKING/apk/current.apk"

# Ten sam certyfikat jest warunkiem aktualizacji w miejscu; sprawdzenie przed uruchomieniem maszyny skraca diagnozę.
fingerprint() { apksigner verify --print-certs "$1" | sed -n 's/.*certificate SHA-256 digest: //p' | head -n1; }
[ -n "$(fingerprint "$WORKING/apk/previous.apk")" ] || error "poprzednia wersja nie jest podpisana"
[ "$(fingerprint "$WORKING/apk/previous.apk")" = "$(fingerprint "$WORKING/apk/current.apk")" ] || error "certyfikaty wersji poprzedniej i bieżącej różnią się"

vm stop > /dev/null 2>&1 || true
info "start emulatora (zadanie $JOB)"
vm start > "$WORKING/start.json"
vm przeslij "$WORKING/apk" > /dev/null
vm instaluj previous.apk > /dev/null
vm uruchom "$PACKAGE" > /dev/null
package_value() { vm shell "dumpsys package $PACKAGE" | sed -n "s/.*$1=\([^ ]*\).*/\1/p" | head -n1 | tr -d '\r'; }
BEFORE_NAME="$(package_value versionName)"
BEFORE_CODE="$(package_value versionCode)"
info "zainstalowano poprzednią wersję: $BEFORE_NAME (versionCode $BEFORE_CODE)"

vm shell "d=/data/data/$PACKAGE; mkdir -p \$d/files && echo update-marker > \$d/files/update-marker && chown -R \$(stat -c %u \$d):\$(stat -c %g \$d) \$d/files" > /dev/null
vm shell "am force-stop $PACKAGE" > /dev/null

info "aktualizacja w miejscu (adb install -r) do $CURRENT_VERSION"
vm instaluj current.apk > /dev/null
AFTER_NAME="$(package_value versionName)"
AFTER_CODE="$(package_value versionCode)"
[ "$AFTER_NAME" = "$CURRENT_VERSION" ] || error "po aktualizacji versionName=$AFTER_NAME, oczekiwano $CURRENT_VERSION"
[ "$AFTER_CODE" = "$CURRENT_CODE" ] || error "po aktualizacji versionCode=$AFTER_CODE, oczekiwano $CURRENT_CODE"
[ "$AFTER_CODE" -gt "$BEFORE_CODE" ] || error "versionCode nie wzrósł ($BEFORE_CODE → $AFTER_CODE)"
[ "$(vm shell "cat /data/data/$PACKAGE/files/update-marker 2>/dev/null" | tr -d '\r')" = "update-marker" ] \
  || error "dane aplikacji nie przetrwały aktualizacji (brak update-marker)"

vm uruchom "$PACKAGE" > /dev/null
if vm logcat "$PACKAGE" 2>&1 | grep -qE 'FATAL EXCEPTION|AndroidRuntime.*'"$PACKAGE"; then
  error "awaria aplikacji po aktualizacji (logcat)"
fi
[ -n "$(vm shell "pidof $PACKAGE" | tr -d '\r')" ] || error "aplikacja nie działa po aktualizacji"
info "aktualizacja zaliczona: $BEFORE_NAME ($BEFORE_CODE) → $AFTER_NAME ($AFTER_CODE), dane zachowane, aplikacja startuje"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
