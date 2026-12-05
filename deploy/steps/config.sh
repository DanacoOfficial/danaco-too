#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           deploy/steps/config.sh
# Responsibility:   Sets and validates the DANACO_TOO_* variables of the release steps that run on the server.
# Dependencies:     bash
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Jedyny moduł konfiguracji kroków wydania (deploy/steps/): wczytywany przez `source`. Zmienne ustawia danaco-release albo
# operator; wartości domyślne odpowiadają instalacji na danaco-nexus. Opis zmiennych: .env.example.
# shellcheck disable=SC2034

: "${DANACO_TOO_SERVICE_ACCOUNT:=danaco-too-embedding-api}"
: "${DANACO_TOO_SERVER_PYTHON:=/danaco-nexus/danaco-services/runtimes/venv-too/app/bin/python}"
: "${DANACO_TOO_ENV_FILE:=/etc/danaco/secrets/danaco-too/environment.env}"
: "${DANACO_TOO_MIGRATION_ROLE:=too_migrate}"
: "${DANACO_TOO_PG_DATABASE:=too}"

for variable in DANACO_TOO_SERVICE_ACCOUNT DANACO_TOO_SERVER_PYTHON DANACO_TOO_ENV_FILE DANACO_TOO_MIGRATION_ROLE DANACO_TOO_PG_DATABASE; do
  case "${!variable}" in
    *[[:space:]]*)
      printf 'config: %s: wartość nie może zawierać białych znaków\n' "$variable" >&2
      return 2 2> /dev/null || exit 2
      ;;
  esac
done
unset variable

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
