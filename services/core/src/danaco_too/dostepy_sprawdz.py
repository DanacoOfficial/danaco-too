# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Sprawdzanie dostępów („Sprawdź” w Ustawienia → Dostępy): próba użycia przez PrivilegeBroker, wynik bez wartości.

  mail_app_password  logowanie JMAP (sesja z Basic Auth)                       → mode jmap
  computer_tunnel    `ssh … true` do komputera                                  → mode ssh
  server_sudo        `ssh serwer sudo -n true`; gdy sudo wymaga hasła —
                     `sudo -S -p '' true` z hasłem z sejfu na stdin             → mode sudo_nopasswd | sudo_password
  session_password   odczyt i odszyfrowanie wartości (bez zdalnej próby)        → mode stored
Porażka: ok=false, mode=failed, reason ∈ auth_failed | unreachable | ssh_failed | sudo_failed | timeout.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import httpx

from .config import Config
from .db import iso
from .errors import ApiError
from .executor import argv_ssh_komputera, argv_ssh_serwera
from .integrations.jmap import JmapClient, JmapError
from .privilege_broker import PrivilegeBroker

KOD_SSH_BLAD = 255
KOD_PRZEKROCZENIE = 124


class Sprawdzacz:
    def __init__(self, broker: PrivilegeBroker, konfiguracja: Config, jmap_url: str, *,
                 jmap_transport: httpx.AsyncBaseTransport | None = None) -> None:  # fmt: skip
        self.broker = broker
        self.konfiguracja = konfiguracja
        self.jmap_url = jmap_url
        self.jmap_transport = jmap_transport

    async def sprawdz(self, id_dostepu: str, actor: str) -> dict[str, Any]:
        opis = await self.broker.sejf.opis(id_dostepu)
        if opis["state"] == "revoked":
            raise ApiError("E_CREDENTIAL_REVOKED")
        rodzaj, nazwa = opis["kind"], opis["name"]
        procedura = getattr(self, f"_{rodzaj}", None)
        if procedura is None:
            raise ApiError("E_BAD_REQUEST", "Tego rodzaju dostępu nie można jeszcze sprawdzić.")
        wynik = await procedura(nazwa, actor)
        return {"id": id_dostepu, "ok": wynik[0], "mode": wynik[1] if wynik[0] else "failed",
                **({} if wynik[0] else {"reason": wynik[1]}), "checkedAt": iso(datetime.now(UTC))}  # fmt: skip

    async def _mail_app_password(self, nazwa: str, actor: str) -> tuple[bool, str]:
        cred = await self.broker.wydaj("mail_app_password", nazwa, cel="credential.check", actor=actor)
        klient = JmapClient(self.jmap_url, nazwa, cred.payload.get("user") or nazwa, cred.payload["password"],
                            transport=self.jmap_transport, timeout_s=self.konfiguracja.credential_check_timeout_s)  # fmt: skip
        try:
            await klient.sprawdz_logowanie()
        except JmapError as blad:
            return False, str(blad) if str(blad) in {"auth_failed", "unreachable", "timeout"} else "unreachable"
        finally:
            await klient.zamknij()
        return True, "jmap"

    async def _computer_tunnel(self, nazwa: str, actor: str) -> tuple[bool, str]:
        program = self.konfiguracja.ssh_program
        wynik = await self.broker.wykonaj(
            "computer_tunnel", nazwa, lambda zakres: argv_ssh_komputera(program, zakres, ["true"]),
            cel="credential.check", actor=actor, timeout_s=self.konfiguracja.credential_check_timeout_s,
        )  # fmt: skip
        if wynik.przekroczono_czas:
            return False, "timeout"
        return (True, "ssh") if wynik.kod == 0 else (False, "ssh_failed")

    async def _server_sudo(self, nazwa: str, actor: str) -> tuple[bool, str]:
        program, limit = self.konfiguracja.ssh_program, self.konfiguracja.credential_check_timeout_s

        def bez_hasla(zakres: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return argv_ssh_serwera(program, zakres.get("sshTarget") or nazwa, ["sudo", "-n", "true"]), {}

        def z_haslem(zakres: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return argv_ssh_serwera(program, zakres.get("sshTarget") or nazwa, ["sudo", "-S", "-p", "", "true"]), {}

        pierwszy = await self.broker.wykonaj("server_sudo", nazwa, bez_hasla, cel="credential.check", actor=actor, timeout_s=limit)
        if pierwszy.przekroczono_czas:
            return False, "timeout"
        if pierwszy.kod == 0:
            return True, "sudo_nopasswd"
        if pierwszy.kod == KOD_SSH_BLAD:
            return False, "ssh_failed"
        drugi = await self.broker.wykonaj("server_sudo", nazwa, z_haslem, cel="credential.check", actor=actor,
                                          stdin_pole="password", timeout_s=limit)  # fmt: skip
        if drugi.przekroczono_czas:
            return False, "timeout"
        if drugi.kod == KOD_SSH_BLAD:
            return False, "ssh_failed"
        return (True, "sudo_password") if drugi.kod == 0 else (False, "sudo_failed")

    async def _session_password(self, nazwa: str, actor: str) -> tuple[bool, str]:
        await self.broker.wydaj("session_password", nazwa, cel="credential.check", actor=actor)
        return True, "stored"
