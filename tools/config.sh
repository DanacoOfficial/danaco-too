#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/config.sh
# Responsibility:   Sets, validates and exports the DANACO_TOO_* variables of the shell scripts in tools/, tests/ and .githooks/.
# Dependencies:     bash
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Jedyny moduł konfiguracji skryptów powłoki: wczytywany przez `source`, nie uruchamiany. Wartości domyślne leżą tylko tutaj;
# skrypty czytają zmienne DANACO_TOO_* po wczytaniu modułu. Opis wszystkich zmiennych: .env.example. Zła wartość kończy skrypt kodem 2.
# Zmienne systemowe i interpreter (PATH, HOME, TMPDIR, PYTHON, PYTHONPATH, SUDO_USER) są poza schematem DANACO_TOO_*.
# shellcheck disable=SC2034

CONFIG_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

CONFIG_FAILED=0
config_error() {
  printf 'config: %s\n' "$*" >&2
  CONFIG_FAILED=1
}

# Flagi 0/1.
for name in HOOK_FULL LADDER_ANDROID LADDER_WINDOWS LADDER_EXTENSION LADDER_RELEASE SCANS_REQUIRED E2E_ANDROID E2E_WINDOWS E2E_EXTENSION; do
  variable="DANACO_TOO_$name"
  [ -n "${!variable+x}" ] || printf -v "$variable" '%s' 0
  case "${!variable}" in
    0 | 1) ;;
    *) config_error "$variable: oczekiwano 0 albo 1" ;;
  esac
  export "${variable?}"
done

# Adresy i katalogi z wartością domyślną.
: "${DANACO_TOO_SEMGREP_RULES:=/danaco-nexus/danaco-programs/bezpieczenstwo/semgrep/reguly}"
: "${DANACO_TOO_PGVECTOR:=/danaco-nexus/danaco-services/postgresql/extensions/pgvector}"
: "${DANACO_TOO_SECRETS:=/etc/danaco/secrets/danaco-too}"
: "${DANACO_TOO_KEYSTORE:=$DANACO_TOO_SECRETS/android-keystore/danaco-too-release.jks}"
: "${DANACO_TOO_KEYSTORE_PASSWORD:=$DANACO_TOO_SECRETS/android-keystore/android-keystore.pass}"
: "${DANACO_TOO_KEYSTORE_ALIAS:=danaco-too}"
: "${DANACO_TOO_UPDATE_KEY:=$DANACO_TOO_SECRETS/updater-signing.key}"
: "${DANACO_TOO_UPDATE_PASSWORD:=$DANACO_TOO_SECRETS/updater-signing.pass}"
: "${DANACO_TOO_PUBLIC_KEY:=$DANACO_TOO_SECRETS/updater-signing.pub}"
: "${DANACO_TOO_RSIGN_DEFAULT:=/danaco-nexus/danaco-cache/build/rsign2/bin/rsign}"
: "${DANACO_TOO_RELEASE_RESULT:=$CONFIG_ROOT/artifacts/release}"
: "${DANACO_TOO_RELEASES_DIRECTORY:=/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads}"
: "${DANACO_TOO_RELEASES_ADDRESS:=https://too.danaco-group.pl/releases}"
: "${DANACO_TOO_EXTENSION_ZIP_BUDGET:=512000}"
: "${DANACO_TOO_PYTHON_BASE:=python3}"
: "${DANACO_TOO_PYTHON_VERSION:=3.13}"
: "${DANACO_TOO_ADB:=adb}"
: "${DANACO_TOO_TEST_VENV:=$CONFIG_ROOT/build/test-venv}"
: "${DANACO_TOO_LOOPBACK_ADDRESS:=127.0.0.1}"
: "${DANACO_TOO_ANDROID_SDK:=/danaco-nexus/danaco-programs/code/android/sdk}"
: "${DANACO_TOO_NODE_MODULES:=/danaco-nexus/danaco-programs/code/node/lib/node_modules}"
: "${DANACO_TOO_PLAYWRIGHT_BROWSERS:=/danaco-nexus/danaco-programs/web/playwright}"
: "${DANACO_TOO_STAGING_URL:=}"
: "${DANACO_TOO_ARTIFACTS:=}"
: "${DANACO_TOO_PG_BIN:=$(pg_config --bindir 2> /dev/null)}"

# Klucz podpisu aktualizacji: DANACO_TOO_RSIGN, potem katalog budów nexusa, na końcu rsign z PATH.
if [ -z "${DANACO_TOO_RSIGN:-}" ]; then
  if [ -x "$DANACO_TOO_RSIGN_DEFAULT" ]; then
    DANACO_TOO_RSIGN="$DANACO_TOO_RSIGN_DEFAULT"
  else
    DANACO_TOO_RSIGN="$(command -v rsign 2> /dev/null || printf '%s' "$DANACO_TOO_RSIGN_DEFAULT")"
  fi
fi

case "$DANACO_TOO_EXTENSION_ZIP_BUDGET" in
  '' | *[!0-9]*) config_error "DANACO_TOO_EXTENSION_ZIP_BUDGET: oczekiwano liczby bajtów" ;;
esac

# Android: narzędzia czytają ANDROID_HOME; moduł ustawia je z DANACO_TOO_ANDROID_SDK (nie czyta zmiennej narzędzia).
if [ -n "$DANACO_TOO_ANDROID_SDK" ]; then
  export ANDROID_HOME="$DANACO_TOO_ANDROID_SDK"
fi
# Playwright: E2E klienta webowego czyta moduł z NODE_PATH i przeglądarki z PLAYWRIGHT_BROWSERS_PATH; wartość ustawiona w środowisku wygrywa.
if [ -z "${NODE_PATH:-}" ] && [ -d "$DANACO_TOO_NODE_MODULES" ]; then
  export NODE_PATH="$DANACO_TOO_NODE_MODULES"
fi
if [ -z "${PLAYWRIGHT_BROWSERS_PATH:-}" ] && [ -d "$DANACO_TOO_PLAYWRIGHT_BROWSERS" ]; then
  export PLAYWRIGHT_BROWSERS_PATH="$DANACO_TOO_PLAYWRIGHT_BROWSERS"
fi
export DANACO_TOO_EXTENSION_ZIP_BUDGET DANACO_TOO_ARTIFACTS

unset name variable

# Zła wartość kończy wczytujący skrypt kodem 2 (return z pliku wczytanego przez source, a poza nim exit).
if [ "$CONFIG_FAILED" != 0 ]; then
  unset CONFIG_FAILED
  return 2 2> /dev/null || exit 2
fi
unset CONFIG_FAILED

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
