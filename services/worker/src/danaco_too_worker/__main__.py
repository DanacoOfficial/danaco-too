# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Punkt wejścia: python -m danaco_too_worker. Kontrakt jednostki systemd w README.md tego katalogu."""

from __future__ import annotations

import asyncio
import sys

import asyncpg
from danaco_too.config import wczytaj_konfiguracje
from danaco_too.db import init_polaczenia
from danaco_too.dziennik import skonfiguruj_dziennik

from .demon import AwariaDemona, podlacz_sygnaly, uruchom


async def _glowna() -> int:
    konfiguracja = wczytaj_konfiguracje()
    skonfiguruj_dziennik(konfiguracja.log_level)
    argumenty = konfiguracja.pg_polaczenie()
    if not argumenty:
        print("worker: baza danych nie jest skonfigurowana (pg_host albo pg_dsn)", file=sys.stderr)
        return 1
    pula = await asyncpg.create_pool(min_size=1, max_size=4, init=init_polaczenia, **argumenty)
    zatrzymaj = asyncio.Event()
    podlacz_sygnaly(zatrzymaj)
    try:
        await uruchom(pula, konfiguracja, zatrzymaj)
    except AwariaDemona as blad:
        # kod ≠ 0: systemd (Restart=on-failure) uruchomi usługę ponownie; w komunikacie tylko nazwy zadań i klasy błędów
        print(f"worker: awaria zadania roboczego ({blad})", file=sys.stderr)
        return 1
    finally:
        try:
            await asyncio.wait_for(pula.close(), timeout=15)
        except TimeoutError:
            pula.terminate()
    return 0


def main() -> int:
    return asyncio.run(_glowna())


if __name__ == "__main__":
    raise SystemExit(main())
