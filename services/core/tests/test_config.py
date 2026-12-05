# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_config.py
# Responsibility:   Tests the configuration module of the core and the worker: options, validation, required options, .env.example.
# Dependencies:     services/core/src/danaco_too/config.py
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy modułu konfiguracji: lista opcji, walidacja wartości, opcje wymagane, zgodność z `.env.example`."""

import dataclasses
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from danaco_too import config
from danaco_too.config import Config, ConfigError, load_config

REPOSITORY = Path(__file__).resolve().parents[3]
DERIVED = {"mailbox_users", "mailbox_passwords", "unknown_variables"}
SCHEMA = re.compile(r"^DANACO_TOO_[A-Z0-9_]+$")


def example_variables() -> set[str]:
    text = (REPOSITORY / ".env.example").read_text(encoding="utf-8")
    return set(re.findall(r"^([A-Z][A-Z0-9_]*)=", text, flags=re.MULTILINE))


class TestOptions(unittest.TestCase):
    def test_every_field_has_exactly_one_option(self) -> None:
        fields = {f.name for f in dataclasses.fields(Config)} - DERIVED
        names = [option.name for option in config.OPTIONS]
        self.assertEqual(sorted(names), sorted(set(names)), "opcja zapisana dwa razy")
        self.assertEqual(set(names), fields)

    def test_variable_names_follow_the_schema(self) -> None:
        for option in config.OPTIONS:
            self.assertRegex(option.variable, SCHEMA, option.name)
            expected = "DANACO_TOO_CONFIG" if option.name == "config" else "DANACO_TOO_" + option.name.upper()
            self.assertEqual(option.variable, expected)
            self.assertTrue(option.description, option.name)

    def test_env_example_documents_every_option(self) -> None:
        documented = example_variables()
        missing = {option.variable for option in config.OPTIONS} - documented
        self.assertEqual(missing, set(), ".env.example nie opisuje opcji")
        for name in documented:
            self.assertRegex(name, SCHEMA, "zmienna spoza schematu DANACO_TOO_<NAZWA> w .env.example")

    def test_process_environment_reads_every_option(self) -> None:
        everything = {option.variable: "x" for option in config.OPTIONS}
        with mock.patch.dict(os.environ, everything, clear=True):
            self.assertEqual(set(config.process_environment()), set(everything))

    def test_process_environment_reads_mailbox_family(self) -> None:
        family = {"DANACO_TOO_MAIL_USER_A_B": "u", "DANACO_TOO_MAIL_PASSWORD_A_B": "p"}
        with mock.patch.dict(os.environ, family, clear=True):
            self.assertEqual(config.process_environment(), family)

    def test_secrets_are_hidden_in_repr(self) -> None:
        loaded = load_config({"DANACO_TOO_PG_PASSWORD": "tajne-1", "DANACO_TOO_CALDAV_PASSWORD": "tajne-2", "DANACO_TOO_MAIL_PASSWORD": "tajne-3",
                              "DANACO_TOO_PG_DSN": "postgresql://u:tajne-4@h/d", "DANACO_TOO_MAIL_PASSWORD_X": "tajne-5"})  # fmt: skip
        for secret in ("tajne-1", "tajne-2", "tajne-3", "tajne-4", "tajne-5"):
            self.assertNotIn(secret, repr(loaded))
        self.assertEqual(loaded.pg_connection(), {"dsn": "postgresql://u:tajne-4@h/d"})


class TestDefaultsAndSources(unittest.TestCase):
    def test_empty_environment_gives_defaults(self) -> None:
        loaded = load_config({})
        self.assertEqual(dataclasses.replace(loaded, migrations_dir=config.DEFAULTS.migrations_dir), config.DEFAULTS)
        self.assertFalse(loaded.db_configured)
        self.assertEqual(loaded.working_hours, [9, 17])

    def test_values_are_converted_by_the_field_type(self) -> None:
        loaded = load_config({"DANACO_TOO_PORT": "19000", "DANACO_TOO_WS_PING_TIMEOUT_S": "7.5", "DANACO_TOO_MODEL_ROTATION": "nie",
                              "DANACO_TOO_MODEL_COMMAND": '["a", "b"]', "DANACO_TOO_WORKING_HOURS": "[8, 16]", "DANACO_TOO_LOG_LEVEL": "debug"})  # fmt: skip
        self.assertEqual((loaded.port, loaded.ws_ping_timeout_s, loaded.model_rotation), (19000, 7.5, False))
        self.assertEqual((loaded.model_command, loaded.working_hours, loaded.log_level), (["a", "b"], [8, 16], "DEBUG"))

    def test_variables_outside_the_prefix_are_ignored(self) -> None:
        self.assertEqual(load_config({"PORT": "1", "PATH": "/x"}).port, config.DEFAULTS.port)

    def test_order_json_then_env_file_then_environment(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            document = Path(directory) / "config.json"
            document.write_text(json.dumps({"port": 1111, "host": "h-json", "log_level": "WARNING"}), encoding="utf-8")
            file = Path(directory) / "environment.env"
            file.write_text('# komentarz\nDANACO_TOO_PORT=2222\nDANACO_TOO_HOST="h-plik"\n', encoding="utf-8")
            loaded = load_config({"DANACO_TOO_CONFIG": str(document), "DANACO_TOO_ENV_FILE": str(file), "DANACO_TOO_PORT": "3333"})
        self.assertEqual((loaded.port, loaded.host, loaded.log_level), (3333, "h-plik", "WARNING"))

    def test_unknown_variables_are_reported_not_fatal(self) -> None:
        loaded = load_config({"DANACO_TOO_PROT": "1", "DANACO_TOO_MAIL_USER_X": "u"})
        self.assertEqual(loaded.unknown_variables, ("DANACO_TOO_PROT",))

    def test_mailbox_family(self) -> None:
        loaded = load_config({"DANACO_TOO_MAIL_PASSWORD": "wspolne", "DANACO_TOO_MAIL_PASSWORD_DNAHARNOWICZ_COM": "osobne",
                              "DANACO_TOO_MAIL_USER_DNAHARNOWICZ_NAH": "nah@example.com"})  # fmt: skip
        self.assertEqual(config.mailbox_password(loaded, "dnaharnowicz"), "wspolne")
        self.assertEqual(config.mailbox_password(loaded, "dnaharnowicz-com"), "osobne")
        self.assertEqual(config.mailbox_user(loaded, "dnaharnowicz-nah"), "nah@example.com")
        self.assertEqual(config.mailbox_user(loaded, "dnaharnowicz"), "dnaharnowicz")

    def test_system_environment_returns_only_present_system_variables(self) -> None:
        with mock.patch.dict(os.environ, {"PATH": "/a", "HOME": "/h", "DANACO_TOO_PORT": "1"}, clear=True):
            self.assertEqual(config.system_environment(), {"PATH": "/a", "HOME": "/h"})
            self.assertEqual(config.system_environment(("HOME", "USER")), {"HOME": "/h"})


class TestValidation(unittest.TestCase):
    def fails(self, variable: str, value: str) -> str:
        with self.assertRaises(ConfigError, msg=f"{variable}={value}") as context:
            load_config({variable: value})
        message = str(context.exception)
        self.assertIn(variable, message)
        self.assertNotIn(value, message.replace(variable, ""), "komunikat nie może zawierać wartości")
        return message

    def test_wrong_types(self) -> None:
        self.fails("DANACO_TOO_PORT", "osiemnascie")
        self.fails("DANACO_TOO_PORT", "18481.5")
        self.fails("DANACO_TOO_WS_PING_TIMEOUT_S", "szybko")
        self.fails("DANACO_TOO_MODEL_ROTATION", "może")
        self.fails("DANACO_TOO_MODEL_COMMAND", "nie-json")
        self.fails("DANACO_TOO_MODEL_COMMAND", "[1, 2]")
        self.fails("DANACO_TOO_WORKING_HOURS", '["a", "b"]')

    def test_out_of_range(self) -> None:
        for variable, value in (
            ("DANACO_TOO_PORT", "0"), ("DANACO_TOO_PORT", "70000"), ("DANACO_TOO_PG_PORT", "-1"), ("DANACO_TOO_LOG_LEVEL", "glosno"),
            ("DANACO_TOO_DEFAULT_AUTONOMY", "4"), ("DANACO_TOO_VECTOR_DIM", "4"), ("DANACO_TOO_EMBEDDER", "remote"),
            ("DANACO_TOO_MODEL_MODE", "api"), ("DANACO_TOO_SPEECH_MODE", "azure"), ("DANACO_TOO_AGENTS_MODE", "on"),
            ("DANACO_TOO_MODEL_ROTATION_MAX_ATTEMPTS", "11"), ("DANACO_TOO_MODEL_ACCOUNTS_THRESHOLD", "1.5"),
            ("DANACO_TOO_MIN_CONFIDENCE", "-0.1"), ("DANACO_TOO_WORKER_POLL_S", "-1"), ("DANACO_TOO_EXECUTOR_TIMEOUT_S", "-5"),
            ("DANACO_TOO_WORKING_HOURS", "[17, 9]"), ("DANACO_TOO_WORKING_HOURS", "[9]"), ("DANACO_TOO_WORKING_HOURS", "[9, 25]"),
        ):  # fmt: skip
            with self.subTest(variable=variable, value=value):
                self.fails(variable, value)

    def test_dependent_values(self) -> None:
        with self.assertRaises(ConfigError):
            load_config({"DANACO_TOO_SIGNATURE_WINDOW_S": "200", "DANACO_TOO_NONCE_TTL_S": "300"})
        with self.assertRaises(ConfigError) as context:
            load_config({"DANACO_TOO_EMBEDDER": "http"})
        self.assertIn("DANACO_TOO_EMBEDDING_URL", str(context.exception))
        self.assertEqual(load_config({"DANACO_TOO_EMBEDDER": "http", "DANACO_TOO_EMBEDDING_URL": "http://e"}).embedder, "http")

    def test_secret_value_is_never_in_the_message(self) -> None:
        with self.assertRaises(ConfigError) as context:
            load_config({"DANACO_TOO_PG_PASSWORD": "bardzo-tajne", "DANACO_TOO_PORT": "x"})
        self.assertNotIn("bardzo-tajne", str(context.exception))

    def test_sources_with_errors(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            missing = str(Path(directory) / "brak.env")
            with self.assertRaises(ConfigError) as context:
                load_config({"DANACO_TOO_ENV_FILE": missing})
            self.assertIn("DANACO_TOO_ENV_FILE", str(context.exception))
            document = Path(directory) / "c.json"
            document.write_text('{"portt": 1}', encoding="utf-8")
            with self.assertRaises(ConfigError) as context:
                load_config({"DANACO_TOO_CONFIG": str(document)})
            self.assertIn("portt", str(context.exception))
            document.write_text("[1]", encoding="utf-8")
            with self.assertRaises(ConfigError):
                load_config({"DANACO_TOO_CONFIG": str(document)})
            document.write_text("{", encoding="utf-8")
            with self.assertRaises(ConfigError):
                load_config({"DANACO_TOO_CONFIG": str(document)})


class TestRequiredOptions(unittest.TestCase):
    def test_worker_requires_database(self) -> None:
        with self.assertRaises(ConfigError) as context:
            load_config({}, component="worker")
        message = str(context.exception)
        self.assertIn("DANACO_TOO_PG_HOST", message)
        self.assertIn("DANACO_TOO_PG_DSN", message)
        self.assertEqual(load_config({"DANACO_TOO_PG_HOST": "/run/pg"}, component="worker").pg_host, "/run/pg")
        self.assertTrue(load_config({"DANACO_TOO_PG_DSN": "postgresql://h/d"}, component="worker").db_configured)

    def test_core_has_no_required_option(self) -> None:
        self.assertFalse(load_config({}, component="core").db_configured)

    def test_unknown_component(self) -> None:
        with self.assertRaises(ConfigError):
            load_config({}, component="inny")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
