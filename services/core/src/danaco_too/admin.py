"""Konsola administracyjna (lokalna, przez gniazdo bazy): python -m danaco_too.admin <polecenie>.

  pair [--by NAZWA]     tworzy kod rejestracji nowego urządzenia (10 znaków, 10 minut) i wypisuje go raz
  devices               lista urządzeń (bez kluczy)
  revoke <id>           odwołuje urządzenie (anuluje oczekujące zatwierdzenia i kody, rozłącza strumienie)
  audit-verify          sprawdza łańcuch skrótów dziennika audytowego (kod 0 = poprawny)

Kod rejestracji zatwierdza Danaco Official w sesji: tworzy go tym poleceniem i przepisuje na urządzenie. Każde
polecenie zostawia wpis w dzienniku audytowym (aktor admin:<nazwa>).
"""

from __future__ import annotations

import asyncio
import getpass
import sys

import asyncpg

from .audit import AuditLog
from .config import wczytaj_konfiguracje
from .db import iso
from .db import utworz_pule as _utworz_pule
from .devices import DeviceService
from .errors import ApiError
from .hub import EventHub


async def _wykonaj(argumenty: list[str]) -> int:
    konfiguracja = wczytaj_konfiguracje()
    pula = await _utworz_pule(konfiguracja)
    try:
        audyt = AuditLog(pula)
        urzadzenia = DeviceService(pula, konfiguracja, EventHub())
        polecenie = argumenty[0] if argumenty else ""
        kto = f"admin:{getpass.getuser()}"
        if polecenie == "pair":
            if "--by" in argumenty:
                kto = f"admin:{argumenty[argumenty.index('--by') + 1]}"
            kod, wygasa = await urzadzenia.create_pairing_code(kto)
            await audyt.record(kto, "device.pair_start", "change", "ok", plane="system")
            print(f"Kod rejestracji: {kod}  (ważny do {iso(wygasa)}, jednorazowy)")
        elif polecenie == "devices":
            for w in await urzadzenia.list():
                stan = "odwołane" if w["revoked_at"] else "aktywne"
                print(f"{w['id']}  {w['type']:8} {w['level']:8} {stan:9} {w['name']}")
        elif polecenie == "revoke" and len(argumenty) == 2:
            await urzadzenia.revoke(argumenty[1], kto)
            await audyt.record(kto, "device.revoke", "critical", "ok", plane="system", params={"deviceId": argumenty[1]})
            print(f"Odwołano urządzenie {argumenty[1]}")
        elif polecenie == "audit-verify":
            zly = await audyt.verify()
            if zly is not None:
                print(f"BŁĄD łańcucha dziennika audytowego od wpisu {zly}", file=sys.stderr)
                return 1
            print("Łańcuch dziennika audytowego poprawny")
        else:
            print(__doc__, file=sys.stderr)
            return 2
    finally:
        await pula.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    try:
        return asyncio.run(_wykonaj(sys.argv[1:] if argv is None else argv))
    except (ApiError, OSError, asyncpg.PostgresError) as blad:
        print(f"admin: {type(blad).__name__}: {blad}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
