#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/mocks/mock_model.py
# Responsibility:   Implements mock_model.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Atrapa modelu: proces wypisujący strumień JSON zdarzeń (jeden obiekt na wiersz) jak klient Code CLI
w trybie strumienia — bez żadnego wywołania modelu. Scenariusze pochodzą z pliku JSON.

Użycie:
    python mock_model.py --scenario scenarios/defaults.json --name welcome [--delay-ms 0]
    echo "question" | python mock_model.py --name welcome     # standardowe wejście jest czytane i ignorowane

Format pliku scenariuszy:
    {"scenarios": {"name": {"description": "...", "events": [ {...}, {...} ]}}}
Zdarzenie może mieć pole "_delay_ms" (usuwane przed wypisaniem) — pauza przed zdarzeniem.
Lista narzędzi w zdarzeniu inicjalizacji jest pusta (decyzja „Ścieżka dostępu do modelu”: model nie ma narzędzi).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

DEFAULT_FILE = Path(__file__).resolve().parent / "scenarios" / "defaults.json"


def load_scenario(file: Path, name: str) -> list[dict]:
    data = json.loads(file.read_text(encoding="utf-8"))
    scenarios = data["scenarios"]
    if name not in scenarios:
        raise SystemExit(f"mock-model: brak scenariusza „{name}” (dostępne: {', '.join(scenarios)})")
    return scenarios[name]["events"]


def print_events(events: list[dict], delay_ms: int, output=None) -> int:
    output = output or sys.stdout
    for event in events:
        event = dict(event)
        pause = event.pop("_delay_ms", delay_ms)
        if pause:
            time.sleep(pause / 1000)
        output.write(json.dumps(event, ensure_ascii=False) + "\n")
        output.flush()
    return len(events)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Atrapa procesu Code CLI (strumień JSON)")
    parser.add_argument("--scenario", type=Path, default=DEFAULT_FILE, help="plik scenariuszy JSON")
    parser.add_argument("--name", default="welcome", help="nazwa scenariusza")
    parser.add_argument("--delay-ms", type=int, default=0, help="domyślna pauza między zdarzeniami")
    args = parser.parse_args(argv)

    if not sys.stdin.isatty():
        sys.stdin.read()  # wejście (prompt) jest ignorowane — atrapa nie interpretuje treści

    events = load_scenario(args.scenario, args.name)
    print_events(events, args.delay_ms)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
