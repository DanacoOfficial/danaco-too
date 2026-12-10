# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/conftest.py
# Responsibility:   Implements conftest.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja testów E2E: dostęp do programu integracyjnego rdzenia i do atrap."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT / "tests" / "integration" / "core", ROOT / "tests" / "e2e", ROOT / "tools"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from config import platform_enabled
from platforms import ANDROID, EXTENSION, WINDOWS

# Włączona platforma dostaje adapter klienta; bez niego `require()` kończy scenariusz porażką, a nie pominięciem.
if platform_enabled(ANDROID.variable):
    from android_adapter import AndroidAdapter

    ANDROID.adapter = AndroidAdapter()

if platform_enabled(WINDOWS.variable):
    from windows_adapter import WindowsAdapter

    WINDOWS.adapter = WindowsAdapter()

if platform_enabled(EXTENSION.variable):
    from extension_adapter import ExtensionAdapter

    EXTENSION.adapter = ExtensionAdapter()


def pytest_sessionfinish(session, exitstatus) -> None:
    """Hak zamyka sesje maszyn po wszystkich testach, bo strefa maszyn trzyma gniazdo do jawnego zatrzymania."""
    for platform in (ANDROID, WINDOWS, EXTENSION):
        if platform.adapter is not None:
            platform.adapter.close()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
