# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/extension_adapter.py
# Responsibility:   Runs the browser extension part of the acceptance scenarios through Playwright.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter rozszerzenia przeglądarki dla scenariuszy odbioru.

Adapter uruchamia scenariusz Playwright `apps/extension/tests/e2e/acceptance.spec.mjs` (Chromium z załadowaną kompilacją
testową rozszerzenia i mockiem rdzenia) i zwraca pomiary zapisane przez scenariusz w pliku JSON. Zrzuty ekranu trafiają
do `apps/extension/out/screenshots`.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

EXTENSION_DIRECTORY = Path(__file__).resolve().parents[2] / "apps" / "extension"
SCENARIO_SPEC = "acceptance.spec.mjs"
SCENARIO_TIMEOUT_S = 600  # Limit obejmuje budowę kompilacji testowej rozszerzenia i start Chromium.


class ExtensionError(RuntimeError):
    """Wyjątek zgłasza nieudany przebieg scenariusza Playwright rozszerzenia."""


class ExtensionAdapter:
    """Klasa uruchamia scenariusze rozszerzenia w Playwright i zwraca ich pomiary."""

    name = "rozszerzenie przeglądarki"

    def search_and_mail_scenario(self) -> dict[str, Any]:
        """Metoda uruchamia scenariusz podsumowań wyników i poczty, a następnie zwraca jego pomiary."""
        npx = shutil.which("npx")
        if npx is None:
            raise ExtensionError("brak programu npx w PATH; scenariusz rozszerzenia wymaga Node.js i Playwright")
        with tempfile.TemporaryDirectory(prefix="too-extension-") as directory:
            result_file = Path(directory) / "result.json"
            environment = {**os.environ, "DANACO_TOO_E2E_RESULT": str(result_file)}
            completed = subprocess.run(
                [npx, "playwright", "test", "-c", "tests/e2e/playwright.config.mjs", SCENARIO_SPEC, "--reporter=line"],
                cwd=EXTENSION_DIRECTORY, env=environment, capture_output=True, text=True, timeout=SCENARIO_TIMEOUT_S, check=False,
            )  # fmt: skip
            if not result_file.exists():
                raise ExtensionError(f"scenariusz rozszerzenia nie zapisał wyniku (kod {completed.returncode}): {completed.stdout[-2000:]}{completed.stderr[-1000:]}")
            result = json.loads(result_file.read_text(encoding="utf-8"))
        result["exitCode"] = completed.returncode
        result["log"] = completed.stdout[-2000:] if completed.returncode else ""
        return result

    def close(self) -> None:
        """Metoda nie zwalnia zasobów, bo każdy przebieg Playwright sam zamyka przeglądarkę i mock rdzenia."""


# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
