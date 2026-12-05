# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Konsola administracyjna (lokalna, przez gniazdo bazy): python -m danaco_too.admin <polecenie>.

  pair [--by NAZWA]     tworzy kod rejestracji nowego urządzenia (10 znaków, 10 minut) i wypisuje go raz
  devices               lista urządzeń (bez kluczy)
  revoke <id>           odwołuje urządzenie (anuluje oczekujące i zaplanowane zadania oraz kody; strumienie
                        zamyka powiadomieniem too_revoke)
  audit-verify          sprawdza łańcuch skrótów dziennika audytowego (kod 0 = poprawny)
  init-credentials-key [--file ŚCIEŻKA]
                        tworzy klucz sejfu „Dostępy” (0640 root:danaco-too; uruchom jako root; nie nadpisuje istniejącego)

Kod rejestracji zatwierdza Danaco Official w sesji: tworzy go tym poleceniem i przepisuje na urządzenie. Każde
polecenie zostawia wpis w dzienniku audytowym (aktor admin:<nazwa>).
"""

from __future__ import annotations

import asyncio
import getpass
import os
import shutil
import sys
from pathlib import Path

import asyncpg

from .access_vault import nowy_klucz_b64
from .audit import AuditLog
from .config import wczytaj_konfiguracje
from .db import iso
from .db import utworz_pule as _utworz_pule
from .devices import DeviceService
from .errors import ApiError
from .hub import EventHub
from .policy import poziom_dzialania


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
            await audyt.record(kto, "device.revoke", poziom_dzialania("device.revoke"), "ok", plane="system", params={"deviceId": argumenty[1]})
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


def inicjuj_klucz_dostepow(sciezka: str) -> int:
    """Tworzy klucz sejfu dostępów (256 bitów, Base64) z prawami 0640 root:danaco-too; istniejącego nigdy nie nadpisuje."""
    plik = Path(sciezka)
    if plik.exists():
        print(f"Klucz sejfu już istnieje ({sciezka}); nie nadpisuję (utrata klucza = utrata zapisanych dostępów).")
        return 0
    plik.parent.mkdir(parents=True, exist_ok=True)
    deskryptor = os.open(plik, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)
    try:
        os.write(deskryptor, (nowy_klucz_b64() + "\n").encode("ascii"))
    finally:
        os.close(deskryptor)
    try:
        shutil.chown(plik, user="root", group="danaco-too")
        os.chmod(plik, 0o640)
    except (PermissionError, LookupError) as blad:
        os.unlink(plik)  # plik bez właściwego właściciela nie może zostać
        print(f"admin: nie można ustawić właściciela root:danaco-too ({type(blad).__name__}); uruchom jako root.", file=sys.stderr)
        return 1
    print(f"Utworzono klucz sejfu dostępów: {sciezka} (0640 root:danaco-too). Wartość nie jest wypisywana.")
    return 0


def main(argv: list[str] | None = None) -> int:
    argumenty = sys.argv[1:] if argv is None else argv
    if argumenty[:1] == ["init-credentials-key"]:
        sciezka = argumenty[argumenty.index("--file") + 1] if "--file" in argumenty else wczytaj_konfiguracje().credentials_key_file
        return inicjuj_klucz_dostepow(sciezka)
    try:
        return asyncio.run(_wykonaj(argumenty))
    except (ApiError, OSError, asyncpg.PostgresError) as blad:
        print(f"admin: {type(blad).__name__}: {blad}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
