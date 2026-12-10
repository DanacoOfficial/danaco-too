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

import re
import subprocess
from functools import lru_cache
from pathlib import Path

from . import __version__
from .config import load_config

VERSION = __version__

# Katalog wydania danaco-release ma nazwę <RRRRMMDD-GGMMSS>-<commit>, na przykład 20261205-162352-a095ff7.
RELEASE_DIRECTORY = re.compile(r"^\d{8}-\d{6}-([0-9a-f]{7,40})$")


def hash_from_release_directory(path: Path) -> str | None:
    """Funkcja zwraca skrót commita z nazwy najbliższego katalogu wydania nad `path` albo None, gdy kod nie leży w katalogu wydania."""
    for directory in path.parents:
        match = RELEASE_DIRECTORY.match(directory.name)
        if match:
            return match.group(1)
    return None


@lru_cache(maxsize=1)
def hash_git() -> str:
    """Skrót commita pochodzi z DANACO_TOO_SHA, potem z nazwy katalogu wydania danaco-release, potem z `git rev-parse`, a w ostateczności jest równy "unknown"."""
    configuration = load_config()
    if configuration.sha:
        return configuration.sha
    from_release = hash_from_release_directory(Path(__file__).resolve())
    if from_release:
        return from_release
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
