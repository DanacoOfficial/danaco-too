#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/test-update-windows.sh
# Responsibility:   Tests the in-place update of the Windows installers from the previous version.
# Dependencies:     tools/release/lib.sh, tools/release/build-windows.sh, tools/release/build-windows-msi.sh, tools/release/windows-update-check.ps1, danaco-vm
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
#
# Test aktualizacji Windows: dla każdego instalatora wydania (NSIS i MSI) skrypt buduje poprzednią wersję (numer pomniejszony o jeden,
# osobny worktree), w czystej maszynie strefy windows instaluje ją, zapisuje plik w katalogu danych aplikacji, instaluje nad nią
# wydanie bieżące z <RESULT>/<version>/ i sprawdza wersję w rejestrze, pojedynczy wpis programu, zachowanie danych i start aplikacji
# (kontrole wykonuje tools/release/windows-update-check.ps1).
#   tools/release/test-update-windows.sh [nsis|msi]       bez argumentu: oba instalatory
# Zmienne: DANACO_TOO_UPDATE_PREVIOUS_NSIS i DANACO_TOO_UPDATE_PREVIOUS_MSI wskazują gotowe instalatory poprzedniej wersji (pomijają
# budowę), DANACO_TOO_UPDATE_TEST_JOB to nazwa zadania maszyny (domyślnie too-update-windows).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items danaco-vm jq git
JOB="${DANACO_TOO_UPDATE_TEST_JOB:-too-update-windows}"
CURRENT_VERSION="$(version)"
CURRENT_CODE="$(version_code)"
[ "$CURRENT_CODE" -gt 1 ] || error "versionCode $CURRENT_CODE nie ma poprzednika"
PREVIOUS_CODE=$((CURRENT_CODE - 1))
PREVIOUS_VERSION="${CURRENT_VERSION%.*}.$(( ${CURRENT_VERSION##*.} > 0 ? ${CURRENT_VERSION##*.} - 1 : 0 ))"
if [ "$#" -gt 0 ]; then KINDS=("$@"); else KINDS=(nsis msi); fi

WORKING="$(mktemp -d "${TMPDIR:-/tmp}/too-update-win-XXXXXX")"
WORKTREE="$WORKING/tree"
STARTED=0
vm() { danaco-vm --zadanie "$JOB" windows "$@"; }
finish() {
  local code=$?
  [ "$STARTED" = 0 ] || vm stop > /dev/null 2>&1 || true
  git -C "$ROOT" worktree remove --force "$WORKTREE" > /dev/null 2>&1 || true
  rm -rf "$WORKING"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP

# Poprzednia wersja jest budowana w worktree skryptem wydania tego samego rodzaju; wersję ustawia version.sh set we wszystkich składnikach.
prepare_worktree() {
  [ -d "$WORKTREE" ] && return 0
  info "worktree poprzedniej wersji $PREVIOUS_VERSION (versionCode $PREVIOUS_CODE)" >&2
  git -C "$ROOT" worktree add --detach "$WORKTREE" HEAD > /dev/null
  git -C "$ROOT" diff --quiet HEAD -- || git -C "$ROOT" diff HEAD | git -C "$WORKTREE" apply
  bash "$WORKTREE/tools/release/version.sh" set "$PREVIOUS_VERSION" "$PREVIOUS_CODE" > /dev/null
}

previous_installer() { # rodzaj -> ścieżka pliku poprzedniej wersji na stdout
  local kind="$1" given file script
  given="DANACO_TOO_UPDATE_PREVIOUS_${kind^^}"
  if [ -n "${!given:-}" ]; then [ -s "${!given}" ] || error "brak pliku $given: ${!given}"; printf '%s\n' "${!given}"; return; fi
  prepare_worktree
  script="build-windows.sh"; file="Danaco-Too_${PREVIOUS_VERSION}_x64-setup.exe"
  if [ "$kind" = msi ]; then script="build-windows-msi.sh"; file="Danaco-Too_${PREVIOUS_VERSION}_x64_pl-PL.msi"; fi
  info "budowa poprzedniej wersji ($kind): $script" >&2
  # Budowa jest długa i cicha; linia postępu co minutę podtrzymuje zadanie przed nadzorcą (milczenie ponad 300 s kończy zadanie).
  DANACO_TOO_RELEASE_RESULT="$WORKING/result" DANACO_TOO_MSI_JOB="$JOB-build" bash "$WORKTREE/tools/release/$script" > "$WORKING/build-$kind.log" 2>&1 &
  local pid=$!
  while kill -0 "$pid" 2> /dev/null; do sleep 30; info "budowa poprzedniej wersji ($kind) trwa..." >&2; done
  wait "$pid" || { tail -n 20 "$WORKING/build-$kind.log" >&2; error "budowa poprzedniej wersji ($kind) nie powiodła się"; }
  printf '%s\n' "$WORKING/result/$PREVIOUS_VERSION/$file"
}

run_kind() { # rodzaj
  local kind="$1" previous current stage
  case "$kind" in
    nsis) current="$RESULT/$CURRENT_VERSION/Danaco-Too_${CURRENT_VERSION}_x64-setup.exe" ;;
    msi) current="$RESULT/$CURRENT_VERSION/Danaco-Too_${CURRENT_VERSION}_x64_pl-PL.msi" ;;
    *) error "nieznany rodzaj instalatora: $kind (nsis albo msi)" ;;
  esac
  [ -s "$current" ] || error "brak wydania bieżącego ($kind): $current"
  previous="$(previous_installer "$kind")"
  [ -s "$previous" ] || error "brak poprzedniej wersji ($kind): $previous"
  stage="$WORKING/stage-$kind"
  mkdir -p "$stage"
  cp "$previous" "$stage/previous.${current##*.}"
  cp "$current" "$stage/current.${current##*.}"
  cp "$ROOT/tools/release/windows-update-check.ps1" "$stage/"
  info "sesja strefy windows ($JOB): aktualizacja $kind $PREVIOUS_VERSION -> $CURRENT_VERSION"
  vm stop > /dev/null 2>&1 || true
  vm start --czekaj 3600 > /dev/null
  STARTED=1
  vm przeslij "$stage" > /dev/null
  local ext="${current##*.}"
  vm ssh "& C:\\praca\\windows-update-check.ps1 -Kind $kind -Previous C:\\praca\\previous.$ext -Current C:\\praca\\current.$ext -PreviousVersion $PREVIOUS_VERSION -CurrentVersion $CURRENT_VERSION; exit \$LASTEXITCODE" --czas 900 \
    || error "test aktualizacji $kind niezaliczony (opis w wierszu powyżej)"
  vm stop > /dev/null
  STARTED=0
}

for kind in "${KINDS[@]}"; do run_kind "$kind"; done
info "aktualizacja Windows zaliczona: ${KINDS[*]} ($PREVIOUS_VERSION -> $CURRENT_VERSION)"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
