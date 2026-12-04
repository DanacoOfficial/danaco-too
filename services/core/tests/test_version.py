# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy wersji rdzenia i skrótu git (bez zależności poza stdlib)."""

import os
import re
import tomllib
import unittest
from pathlib import Path
from unittest import mock

from danaco_too import __version__
from danaco_too import version as modul_wersji

PYPROJECT = Path(__file__).resolve().parents[1] / "pyproject.toml"


class TestWersja(unittest.TestCase):
    def test_wersja_zgodna_z_pyproject(self) -> None:
        projekt = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))["project"]
        self.assertEqual(__version__, projekt["version"])
        self.assertEqual(modul_wersji.WERSJA, "0.2.0")

    def test_skrot_z_zmiennej_srodowiska(self) -> None:
        modul_wersji.skrot_git.cache_clear()
        with mock.patch.dict(os.environ, {"DANACO_TOO_SHA": "abc123def456"}):
            self.assertEqual(modul_wersji.skrot_git(), "abc123def456")
        modul_wersji.skrot_git.cache_clear()

    def test_skrot_git_ma_poprawny_format(self) -> None:
        modul_wersji.skrot_git.cache_clear()
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("DANACO_TOO_SHA", None)
            skrot = modul_wersji.skrot_git()
        modul_wersji.skrot_git.cache_clear()
        self.assertTrue(skrot == "unknown" or re.fullmatch(r"[0-9a-f]{7,40}", skrot), skrot)


if __name__ == "__main__":
    unittest.main()
