# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/tools/test_tools_config.py
# Responsibility:   Tests the configuration modules of the tools: tools/config.py, tools/config.sh and deploy/steps/config.sh.
# Dependencies:     tools/config.py, tools/config.sh, deploy/steps/config.sh, .env.example
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy modułów konfiguracji narzędzi: wartości domyślne, zła wartość, zgodność z `.env.example`."""

import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import config

SCHEMA = re.compile(r"DANACO_TOO_[A-Z0-9_]+")
CONFIGURATION_FILES = ("tools/config.py", "tools/config.sh", "deploy/steps/config.sh", "apps/extension/tests/e2e/environment.mjs")


def source_shell(file: str, script: str, **environment: str) -> subprocess.CompletedProcess[str]:
    """Wczytuje moduł powłoki w czystym środowisku i wykonuje `script`; zwraca wynik z kodem wyjścia."""
    base = {"PATH": os.environ["PATH"]}
    return subprocess.run(
        ["bash", "-c", f'. "{ROOT / file}" || exit $?; {script}'], env={**base, **environment}, capture_output=True, text=True, check=False
    )  # fmt: skip


class TestPythonConfig(unittest.TestCase):
    def test_database_defaults_and_values(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(config.database_for_tests(), ("", config.DEFAULT_PG_PORT, config.DEFAULT_PG_USER))
        values = {"DANACO_TOO_TEST_PG_HOST": "/s", "DANACO_TOO_TEST_PG_PORT": "6000", "DANACO_TOO_TEST_PG_USER": "u"}
        with mock.patch.dict(os.environ, values, clear=True):
            self.assertEqual(config.database_for_tests(), ("/s", 6000, "u"))

    def test_bad_port_is_rejected_without_the_value(self) -> None:
        for value in ("abc", "0", "70000"):
            with mock.patch.dict(os.environ, {"DANACO_TOO_TEST_PG_PORT": value}, clear=True):
                with self.assertRaises(config.ConfigurationError) as context:
                    config.database_for_tests()
                self.assertIn("DANACO_TOO_TEST_PG_PORT", str(context.exception))

    def test_flags(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertFalse(config.release_gate())
            self.assertFalse(config.platform_enabled("DANACO_TOO_E2E_ANDROID"))
        with mock.patch.dict(os.environ, {"DANACO_TOO_LADDER_RELEASE": "1", "DANACO_TOO_E2E_ANDROID": "1"}, clear=True):
            self.assertTrue(config.release_gate())
            self.assertTrue(config.platform_enabled("DANACO_TOO_E2E_ANDROID"))
        with mock.patch.dict(os.environ, {"DANACO_TOO_LADDER_RELEASE": "tak"}, clear=True):
            with self.assertRaises(config.ConfigurationError) as context:
                config.release_gate()
            self.assertIn("DANACO_TOO_LADDER_RELEASE", str(context.exception))

    def test_directories(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(config.apps_directory(Path("/a")), Path("/a"))
            self.assertEqual(config.artifact_directories(), [])
        with mock.patch.dict(os.environ, {"DANACO_TOO_APPS": "/b", "DANACO_TOO_ARTIFACTS": "/x:/y::"}, clear=True):
            self.assertEqual(config.apps_directory(Path("/a")), Path("/b"))
            self.assertEqual(config.artifact_directories(), [Path("/x"), Path("/y")])

    def test_system_environment(self) -> None:
        with mock.patch.dict(os.environ, {"PATH": "/p", "DANACO_TOO_PORT": "1"}, clear=True):
            self.assertEqual(config.system_environment(), {"PATH": "/p"})


class TestShellConfig(unittest.TestCase):
    def test_defaults(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s|%s|%s|%s" "$DANACO_TOO_HOOK_FULL" "$DANACO_TOO_ADB" "$DANACO_TOO_PYTHON_VERSION" "$DANACO_TOO_EXTENSION_ZIP_BUDGET"')
        self.assertEqual((result.returncode, result.stdout), (0, "0|adb|3.13|512000"))

    def test_android_sdk_defaults_to_the_installation_on_the_server(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s|%s" "$DANACO_TOO_ANDROID_SDK" "$ANDROID_HOME"')
        self.assertEqual(result.stdout, "/danaco-nexus/danaco-programs/code/android/sdk|/danaco-nexus/danaco-programs/code/android/sdk")

    def test_derived_paths_follow_the_secrets_directory(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s" "$DANACO_TOO_UPDATE_KEY"', DANACO_TOO_SECRETS="/sekrety")
        self.assertEqual(result.stdout, "/sekrety/updater-signing.key")

    def test_values_from_the_environment_win(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s|%s" "$DANACO_TOO_LADDER_ANDROID" "$ANDROID_HOME"', DANACO_TOO_LADDER_ANDROID="1", DANACO_TOO_ANDROID_SDK="/sdk")
        self.assertEqual(result.stdout, "1|/sdk")

    def test_wrong_flag_stops_with_code_2_and_without_the_value(self) -> None:
        result = source_shell("tools/config.sh", "echo dalej", DANACO_TOO_HOOK_FULL="tajne")
        self.assertEqual(result.returncode, 2)
        self.assertIn("DANACO_TOO_HOOK_FULL", result.stderr)
        self.assertNotIn("tajne", result.stderr)
        self.assertNotIn("dalej", result.stdout)

    def test_wrong_budget_stops_with_code_2(self) -> None:
        result = source_shell("tools/config.sh", "echo dalej", DANACO_TOO_EXTENSION_ZIP_BUDGET="duzo")
        self.assertEqual(result.returncode, 2)
        self.assertIn("DANACO_TOO_EXTENSION_ZIP_BUDGET", result.stderr)

    def test_test_environment_defaults_to_the_project_build_directory(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s" "$DANACO_TOO_TEST_VENV"')
        self.assertEqual(result.stdout, str(ROOT / "build" / "test-venv"))
        result = source_shell("tools/config.sh", 'printf "%s" "$DANACO_TOO_TEST_VENV"', DANACO_TOO_TEST_VENV="/inny/venv")
        self.assertEqual(result.stdout, "/inny/venv")

    def test_rsign_from_the_environment(self) -> None:
        result = source_shell("tools/config.sh", 'printf "%s" "$DANACO_TOO_RSIGN"', DANACO_TOO_RSIGN="/inny/rsign")
        self.assertEqual(result.stdout, "/inny/rsign")


class TestStepsConfig(unittest.TestCase):
    def test_defaults(self) -> None:
        result = source_shell("deploy/steps/config.sh", 'printf "%s|%s" "$DANACO_TOO_SERVICE_ACCOUNT" "$DANACO_TOO_MIGRATION_ROLE"')
        self.assertEqual((result.returncode, result.stdout), (0, "danaco-too-embedding-api|too_migrate"))

    def test_value_with_whitespace_is_rejected(self) -> None:
        result = source_shell("deploy/steps/config.sh", "echo dalej", DANACO_TOO_MIGRATION_ROLE="dwa slowa")
        self.assertEqual(result.returncode, 2)
        self.assertIn("DANACO_TOO_MIGRATION_ROLE", result.stderr)


class TestEnvironmentExample(unittest.TestCase):
    def test_every_variable_of_the_configuration_modules_is_documented(self) -> None:
        documented = set(re.findall(r"^(DANACO_TOO_[A-Z0-9_]+)=", (ROOT / ".env.example").read_text(encoding="utf-8"), flags=re.MULTILINE))
        used: set[str] = set()
        for name in CONFIGURATION_FILES:
            used |= set(SCHEMA.findall((ROOT / name).read_text(encoding="utf-8")))
        used -= {"DANACO_TOO_TEST"}
        self.assertEqual(sorted(used - documented), [], "zmienne modułów konfiguracji bez opisu w .env.example")

    def test_scripts_do_not_read_variables_with_inline_defaults(self) -> None:
        pattern = re.compile(r"\$\{(?!DANACO_TOO_|BASH_SOURCE|TMPDIR|PYTHON|PYTHONPATH|SUDO_USER|[0-9@#*?!]|!)[A-Z][A-Z0-9_]*:[-=]")
        offenders = []
        for name in ("tools/ladder.sh", "tools/test-cluster.sh", "tools/setup-venv.sh", "tools/release/lib.sh", "tools/release/publish.sh",
                     "tests/security/scans.sh", "tests/security/api_staging.sh", ".githooks/pre-commit"):  # fmt: skip
            for number, line in enumerate((ROOT / name).read_text(encoding="utf-8").splitlines(), 1):
                if pattern.search(line):
                    offenders.append(f"{name}:{number}")
        self.assertEqual(offenders, [])


class TestNoLeftovers(unittest.TestCase):
    def test_temporary_directory_is_not_touched_by_the_configuration_tests(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.dict(os.environ, {"TMPDIR": directory}):
                config.database_for_tests()
                source_shell("tools/config.sh", "true", TMPDIR=directory)
            self.assertEqual(list(Path(directory).iterdir()), [])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
