# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/version.py
# Responsibility:   Implements version.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Wersja rdzenia i skrót commita git (do /api/health)."""

from __future__ import annotations

import subprocess
from functools import lru_cache
from pathlib import Path

from . import __version__
from .config import load_config

VERSION = __version__


@lru_cache(maxsize=1)
def hash_git() -> str:
    """Skrót commita pochodzi najpierw z DANACO_TOO_SHA (ustawiane przy wydaniu), potem z `git rev-parse`, a w ostateczności jest równy "unknown"."""
    configuration = load_config()
    if configuration.sha:
        return configuration.sha
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--short=12", "HEAD"],
            cwd=Path(__file__).resolve().parent,
            capture_output=True,
            text=True,
            timeout=configuration.version_git_timeout_s,
            check=True,
        )
        return result.stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
