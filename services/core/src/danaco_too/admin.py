# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/admin.py
# Responsibility:   Implements admin.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konsola administracyjna (lokalna, przez gniazdo bazy): python -m danaco_too.admin <polecenie>.

  pair [--by NAZWA]     tworzy kod rejestracji nowego urządzenia (10 znaków, 10 minut) i wypisuje go raz
  devices               lista urządzeń (bez kluczy)
  revoke <id>           odwołuje urządzenie (anuluje oczekujące i zaplanowane zadania oraz kody; strumienie
                        zamyka powiadomieniem too_revoke)
  audit-verify          sprawdza łańcuch skrótów dziennika audytowego (kod 0 = poprawny)
  init-credentials-key [--file ŚCIEŻKA]
                        tworzy klucz magazynu poświadczeń „Dostępy” (0640 root:danaco-too; uruchom jako root; nie nadpisuje istniejącego)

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

from .audit import AuditLog
from .config import DEFAULTS, load_config
from .credential_store import new_key_b64
from .db import create_pool as _create_pool
from .db import iso
from .devices import DeviceService
from .errors import ApiError
from .hub import EventHub
from .policy import action_level


async def _execute(args: list[str]) -> int:
    configuration = load_config()
    pool = await _create_pool(configuration)
    try:
        audit = AuditLog(pool)
        devices = DeviceService(pool, configuration, EventHub())
        command = args[0] if args else ""
        who = f"admin:{getpass.getuser()}"
        if command == "pair":
            if "--by" in args:
                who = f"admin:{args[args.index('--by') + 1]}"
            code, expires = await devices.create_pairing_code(who)
            await audit.record(who, "device.pair_start", "change", "ok", plane="system")
            print(f"Kod rejestracji: {code}  (ważny do {iso(expires)}, jednorazowy)")
        elif command == "devices":
            for w in await devices.list():
                state = "odwołane" if w["revoked_at"] else "aktywne"
                print(f"{w['id']}  {w['type']:8} {w['level']:8} {state:9} {w['name']}")
        elif command == "revoke" and len(args) == 2:
            await devices.revoke(args[1], who)
            await audit.record(who, "device.revoke", action_level("device.revoke"), "ok", plane="system", params={"deviceId": args[1]})
            print(f"Odwołano urządzenie {args[1]}")
        elif command == "audit-verify":
            invalid = await audit.verify()
            if invalid is not None:
                print(f"BŁĄD łańcucha dziennika audytowego od wpisu {invalid}", file=sys.stderr)
                return 1
            print("Łańcuch dziennika audytowego poprawny")
        else:
            print(__doc__, file=sys.stderr)
            return 2
    finally:
        await pool.close()
    return 0


def init_access_key(path: str, owner: str = DEFAULTS.credentials_key_owner, group: str = DEFAULTS.credentials_key_group) -> int:
    """Tworzy klucz magazynu poświadczeń dostępów (256 bitów, Base64) z prawami 0640 root:danaco-too; istniejącego nigdy nie nadpisuje."""
    file = Path(path)
    if file.exists():
        print(f"Klucz sejfu już istnieje ({path}); nie nadpisuję (utrata klucza = utrata zapisanych dostępów).")
        return 0
    file.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)
    try:
        os.write(descriptor, (new_key_b64() + "\n").encode("ascii"))
    finally:
        os.close(descriptor)
    try:
        shutil.chown(file, user=owner, group=group)
        os.chmod(file, 0o640)
    except (PermissionError, LookupError) as error:
        os.unlink(file)  # Plik bez właściwego Danaco Official nie może zostać.
        print(f"admin: nie można ustawić właściciela {owner}:{group} ({type(error).__name__}); uruchom jako root.", file=sys.stderr)
        return 1
    print(f"Utworzono klucz sejfu dostępów: {path} (0640 {owner}:{group}). Wartość nie jest wypisywana.")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args[:1] == ["init-credentials-key"]:
        configuration = load_config()
        path = args[args.index("--file") + 1] if "--file" in args else configuration.credentials_key_file
        return init_access_key(path, configuration.credentials_key_owner, configuration.credentials_key_group)
    try:
        return asyncio.run(_execute(args))
    except (ApiError, OSError, asyncpg.PostgresError) as error:
        print(f"admin: {type(error).__name__}: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
