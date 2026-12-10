# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_version.py
# Responsibility:   Implements test_version.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy wersji rdzenia i skrótu git (bez zależności poza stdlib)."""

import json
import os
import re
import tomllib
import unittest
from pathlib import Path
from unittest import mock

from danaco_too import __version__
from danaco_too import version as version_module

PYPROJECT = Path(__file__).resolve().parents[1] / "pyproject.toml"
PRODUCT_VERSION = Path(__file__).resolve().parents[3] / "contracts" / "schemas" / "version.json"


class TestVersion(unittest.TestCase):
    def test_version_matches_pyproject(self) -> None:
        project = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))["project"]
        self.assertEqual(__version__, project["version"])
        # Rdzeń ma numer wydania produktu z contracts/schemas/version.json (tools/release/version.sh set).
        self.assertEqual(version_module.VERSION, json.loads(PRODUCT_VERSION.read_text(encoding="utf-8"))["version"])

    def test_hash_from_environment_variable(self) -> None:
        version_module.hash_git.cache_clear()
        with mock.patch.dict(os.environ, {"DANACO_TOO_SHA": "abc123def456"}):
            self.assertEqual(version_module.hash_git(), "abc123def456")
        version_module.hash_git.cache_clear()

    def test_hash_from_release_directory_name(self) -> None:
        module = Path("/srv/releases/20261205-162352-a095ff7/services/core/src/danaco_too/version.py")
        self.assertEqual(version_module.hash_from_release_directory(module), "a095ff7")
        self.assertIsNone(version_module.hash_from_release_directory(Path("/srv/repository/services/core/src/danaco_too/version.py")))
        self.assertIsNone(version_module.hash_from_release_directory(Path("/srv/releases/20261205-162352-zzz/version.py")))

    def test_git_hash_has_valid_format(self) -> None:
        version_module.hash_git.cache_clear()
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("DANACO_TOO_SHA", None)
            hash_value = version_module.hash_git()
        version_module.hash_git.cache_clear()
        self.assertTrue(hash_value == "unknown" or re.fullmatch(r"[0-9a-f]{7,40}", hash_value), hash_value)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
