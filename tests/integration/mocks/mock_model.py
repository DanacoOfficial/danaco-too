#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Atrapa modelu: proces wypisujący strumień JSON zdarzeń (jeden obiekt na wiersz) jak klient Code CLI
w trybie strumienia — bez żadnego wywołania modelu. Scenariusze pochodzą z pliku JSON.

Użycie:
    python mock_model.py --scenario scenariusze/domyslne.json --name powitanie [--delay-ms 0]
    echo "pytanie" | python mock_model.py --name powitanie     # standardowe wejście jest czytane i ignorowane

Format pliku scenariuszy:
    {"scenariusze": {"nazwa": {"opis": "...", "zdarzenia": [ {...}, {...} ]}}}
Zdarzenie może mieć pole "_opoznienie_ms" (usuwane przed wypisaniem) — pauza przed zdarzeniem.
Lista narzędzi w zdarzeniu inicjalizacji jest pusta (decyzja „Ścieżka dostępu do modelu”: model nie ma narzędzi).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

DOMYSLNY_PLIK = Path(__file__).resolve().parent / "scenariusze" / "domyslne.json"


def wczytaj_scenariusz(plik: Path, nazwa: str) -> list[dict]:
    dane = json.loads(plik.read_text(encoding="utf-8"))
    scenariusze = dane["scenariusze"]
    if nazwa not in scenariusze:
        raise SystemExit(f"mock-model: brak scenariusza „{nazwa}” (dostępne: {', '.join(scenariusze)})")
    return scenariusze[nazwa]["zdarzenia"]


def wypisz_zdarzenia(zdarzenia: list[dict], opoznienie_ms: int, wyjscie=None) -> int:
    wyjscie = wyjscie or sys.stdout
    for zdarzenie in zdarzenia:
        zdarzenie = dict(zdarzenie)
        pauza = zdarzenie.pop("_opoznienie_ms", opoznienie_ms)
        if pauza:
            time.sleep(pauza / 1000)
        wyjscie.write(json.dumps(zdarzenie, ensure_ascii=False) + "\n")
        wyjscie.flush()
    return len(zdarzenia)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Atrapa procesu Code CLI (strumień JSON)")
    parser.add_argument("--scenario", type=Path, default=DOMYSLNY_PLIK, help="plik scenariuszy JSON")
    parser.add_argument("--name", default="powitanie", help="nazwa scenariusza")
    parser.add_argument("--delay-ms", type=int, default=0, help="domyślna pauza między zdarzeniami")
    argumenty = parser.parse_args(argv)

    if not sys.stdin.isatty():
        sys.stdin.read()  # wejście (prompt) jest ignorowane — atrapa nie interpretuje treści

    zdarzenia = wczytaj_scenariusz(argumenty.scenario, argumenty.name)
    wypisz_zdarzenia(zdarzenia, argumenty.delay_ms)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
