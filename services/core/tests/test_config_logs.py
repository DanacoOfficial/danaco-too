# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_config_logs.py
# Responsibility:   Implements test_config_logs.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy konfiguracji i dziennika JSON (stdlib)."""

import json
import logging
import tempfile
import unittest
from pathlib import Path

from danaco_too.config import load_config, load_env_file
from danaco_too.logs import JsonFormatter


class TestConfiguration(unittest.TestCase):
    def test_values_default(self) -> None:
        configuration = load_config({})
        self.assertEqual(configuration.host, "127.0.0.1")
        self.assertEqual(configuration.port, 18481)
        self.assertEqual(configuration.vector_dim, 1024)
        self.assertEqual(configuration.default_autonomy, 1)
        self.assertFalse(configuration.db_configured)
        self.assertEqual(configuration.pg_connection(), {})
        self.assertEqual(configuration.model_mode, "off")
        self.assertEqual(configuration.agents_mode, "off")

    def test_environment_variables_override(self) -> None:
        configuration = load_config({"DANACO_TOO_PORT": "19000", "DANACO_TOO_HOST": "::1"})
        self.assertEqual((configuration.host, configuration.port), ("::1", 19000))

    def test_file_versus_environment_variables(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "konfiguracja.json"
            file.write_text(json.dumps({"port": 19100, "log_level": "debug"}), encoding="utf-8")
            configuration = load_config({"DANACO_TOO_CONFIG": str(file)})
            self.assertEqual((configuration.port, configuration.log_level), (19100, "DEBUG"))
            overridden = load_config(
                {"DANACO_TOO_CONFIG": str(file), "DANACO_TOO_PORT": "19200"}
            )
            self.assertEqual(overridden.port, 19200)

    def test_environment_env_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "environment.env"
            file.write_text(
                "# komentarz\nDANACO_TOO_PG_HOST=/run/socket\nDANACO_TOO_PG_PORT=\"5440\"\n"
                "DANACO_TOO_VECTOR_DIM=768\nDANACO_TOO_DEFAULT_AUTONOMY=2\n"
                "DANACO_TOO_MODEL_COMMAND=[\"/usr/bin/prog\", \"--x\"]\nNIE_NASZA=1\n",
                encoding="utf-8",
            )
            self.assertEqual(load_env_file(file)["DANACO_TOO_PG_PORT"], "5440")
            configuration = load_config({"DANACO_TOO_ENV_FILE": str(file)})
            self.assertEqual(configuration.pg_connection()["host"], "/run/socket")
            self.assertEqual(configuration.pg_connection()["port"], 5440)
            self.assertEqual((configuration.vector_dim, configuration.default_autonomy), (768, 2))
            self.assertEqual(configuration.model_command, ["/usr/bin/prog", "--x"])
            # zmienna środowiska wygrywa z plikiem
            overridden = load_config({"DANACO_TOO_ENV_FILE": str(file), "DANACO_TOO_VECTOR_DIM": "512"})
            self.assertEqual(overridden.vector_dim, 512)

    def test_invalid_values_are_rejected(self) -> None:
        for variables in (
            {"DANACO_TOO_DEFAULT_AUTONOMY": "4"},
            {"DANACO_TOO_VECTOR_DIM": "4000"},
            {"DANACO_TOO_EMBEDDER": "gpt"},
            {"DANACO_TOO_MODEL_MODE": "api"},
            {"DANACO_TOO_NONCE_TTL_S": "100", "DANACO_TOO_SIGNATURE_WINDOW_S": "120"},
        ):
            with self.subTest(variables=variables), self.assertRaises(ValueError):
                load_config(variables)

    def test_db_password_does_not_leak_to_repr(self) -> None:
        configuration = load_config({"DANACO_TOO_PG_HOST": "/x", "DANACO_TOO_PG_PASSWORD": "SECRET-PASSWORD"})
        self.assertNotIn("SECRET-PASSWORD", repr(configuration))
        self.assertEqual(configuration.pg_connection()["password"], "SECRET-PASSWORD")


class TestLog(unittest.TestCase):
    def test_line_is_json_without_message_content(self) -> None:
        record = logging.LogRecord("test", logging.INFO, __file__, 1, "zdarzenie %s", ("x",), None)
        record.session = "s-1"
        record.text = "TAJNA TRESC WIADOMOSCI"
        record.payload = {"text": "SECRET"}
        line = JsonFormatter().format(record)
        data = json.loads(line)
        self.assertEqual(data["msg"], "zdarzenie x")
        self.assertEqual(data["session"], "s-1")
        self.assertNotIn("SECRET", line)
        self.assertNotIn("text", data)
        self.assertNotIn("payload", data)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
