# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wersja rdzenia i skrót commita git (do /api/zdrowie)."""

from __future__ import annotations

import os
import subprocess
from functools import lru_cache
from pathlib import Path

from . import __version__

WERSJA = __version__


@lru_cache(maxsize=1)
def skrot_git() -> str:
    """Skrót commita: DANACO_TOO_SHA (ustawiane przy wydaniu) → `git rev-parse` → "unknown"."""
    ze_srodowiska = os.environ.get("DANACO_TOO_SHA")
    if ze_srodowiska:
        return ze_srodowiska
    try:
        wynik = subprocess.run(
            ["git", "rev-parse", "--short=12", "HEAD"],
            cwd=Path(__file__).resolve().parent,
            capture_output=True,
            text=True,
            timeout=3,
            check=True,
        )
        return wynik.stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"
