# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Adapter wykonawczy: zadania na serwerach i komputerze z poświadczeniami z sejfu (przez PrivilegeBroker).

Zadania kolejki (worker):
  exec.server    {"server": "<nazwa>", "command": ["arg", …], "sudo": true|false}   — hasło `server_sudo` przez stdin sudo -S
  exec.computer  {"computer": "<nazwa>", "command": ["arg", …]}                    — tunel SSH `computer_tunnel` (klucz albo hasło)
Polecenie jest listą argumentów (bez interpretacji powłoki po stronie rdzenia); kod wyjścia ≠ 0 = błąd zadania (ponowienie).
Odwołany albo brakujący dostęp = błąd zadania bez ponowień po stronie sejfu (ApiError). Wyjście procesu nie trafia do dziennika.

Zabezpieczenia: nazwa serwera musi pasować do `WZORZEC_SERWERA` i mieć aktywny wpis `server_sudo` w sejfie (także bez sudo);
cel SSH jest poprzedzony `--`, a `ProxyCommand` i `LocalCommand` są wyłączone; zleceniodawca będący odwołanym urządzeniem
nie wykonuje niczego. Każde wykonanie zostawia w audycie wpisy `exec.run` (start i koniec) ze skrótem SHA-256 polecenia,
bez jego treści.
"""

from __future__ import annotations

import hashlib
import logging
import re
import shlex
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import asyncpg

from .config import Config
from .errors import ApiError
from .policy import poziom_dzialania
from .privilege_broker import PrivilegeBroker, WynikProcesu

dziennik = logging.getLogger("danaco_too.executor")
ACTOR_WYKONAWCY = "system:executor"
LIMIT_ARGUMENTOW = 50
LIMIT_ARGUMENTU = 2000
OPCJE_SSH = ["-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=accept-new", "-o", "LogLevel=ERROR",
             "-o", "ProxyCommand=none", "-o", "PermitLocalCommand=no"]  # fmt: skip
WZORZEC_SERWERA = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")


def argv_ssh_komputera(program: str, zakres: dict[str, Any], polecenie: list[str]) -> tuple[list[str], dict[str, str]]:
    """Argumenty `ssh` do komputera wg zakresu dostępu; klucz/hasło tylko jako znaczniki plików brokera."""
    cel = f"{zakres['user']}@{zakres['host']}"
    if zakres.get("auth") == "key":
        argv = [program, "-i", "{klucz_plik}", "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", *OPCJE_SSH]
        env: dict[str, str] = {}
    else:
        argv = [program, "-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no",
                "-o", "NumberOfPasswordPrompts=1", *OPCJE_SSH]  # fmt: skip
        env = {"SSH_ASKPASS": "{askpass}", "SSH_ASKPASS_REQUIRE": "force"}
    argv += ["-p", str(zakres.get("port", 22)), "--", cel, *([shlex.join(polecenie)] if polecenie else [])]
    return argv, env


def argv_ssh_serwera(program: str, cel_ssh: str, polecenie: list[str]) -> list[str]:
    return [program, "-o", "BatchMode=yes", *OPCJE_SSH, "--", cel_ssh, shlex.join(polecenie)]


def waliduj_serwer(serwer: Any) -> str:
    """Nazwa serwera z zadania: tylko znaki nazwy hosta, bez początkowego `-` (opcje ssh) i bez znaków specjalnych."""
    if not isinstance(serwer, str) or not WZORZEC_SERWERA.match(serwer):
        raise ApiError("E_BAD_REQUEST", "Pole server ma nieprawidłową nazwę serwera.")
    return serwer


def _lista_polecenia(wartosc: Any) -> list[str]:
    if (
        not isinstance(wartosc, list) or not 1 <= len(wartosc) <= LIMIT_ARGUMENTOW
        or not all(isinstance(a, str) and 0 < len(a) <= LIMIT_ARGUMENTU and "\x00" not in a for a in wartosc)
    ):
        raise ApiError("E_BAD_REQUEST", "Pole command musi być niepustą listą tekstów (do 50 argumentów).")
    return list(wartosc)


class Wykonawca:
    def __init__(self, broker: PrivilegeBroker, konfiguracja: Config) -> None:
        self.broker = broker
        self.konfiguracja = konfiguracja

    async def na_serwerze(self, serwer: str, polecenie: list[str], *, sudo: bool = False, timeout_s: float = 120.0,
                          actor: str = ACTOR_WYKONAWCY) -> WynikProcesu:  # fmt: skip
        """Polecenie na serwerze przez SSH; z `sudo` — `sudo -S -p ''` z hasłem z sejfu na stdin (hasło nie trafia do argv)."""
        serwer = waliduj_serwer(serwer)
        polecenie = _lista_polecenia(polecenie)
        program = self.konfiguracja.ssh_program
        if not sudo:
            # także bez sudo cel musi być serwerem znanym sejfowi (aktywny wpis server_sudo); cel SSH bierzemy z jego zakresu
            zakres = await self.broker.zakres_dostepu("server_sudo", serwer)
            kod, wyjscie, bledy, czas = await self.broker.uruchamiacz(
                argv_ssh_serwera(program, zakres.get("sshTarget") or serwer, polecenie), None, _srodowisko_bazowe(), timeout_s
            )
            return WynikProcesu(kod, wyjscie.decode("utf-8", "replace")[:4000], bledy.decode("utf-8", "replace")[:4000], czas)

        def argumenty(zakres: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return argv_ssh_serwera(program, zakres.get("sshTarget") or serwer, ["sudo", "-S", "-p", "", *polecenie]), {}

        return await self.broker.wykonaj("server_sudo", serwer, argumenty, cel="exec.server", actor=actor,
                                         stdin_pole="password", timeout_s=timeout_s)  # fmt: skip

    async def na_komputerze(self, komputer: str, polecenie: list[str], *, timeout_s: float = 120.0,
                            actor: str = ACTOR_WYKONAWCY) -> WynikProcesu:  # fmt: skip
        polecenie = _lista_polecenia(polecenie)
        program = self.konfiguracja.ssh_program

        def argumenty(zakres: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return argv_ssh_komputera(program, zakres, polecenie)

        return await self.broker.wykonaj("computer_tunnel", komputer, argumenty, cel="exec.computer", actor=actor,
                                         timeout_s=timeout_s)  # fmt: skip

    async def odblokuj_sesje(self, sesja: str, argv: list[str], *, timeout_s: float = 60.0, actor: str = ACTOR_WYKONAWCY) -> WynikProcesu:
        """Podaje hasło `session_password` na stdin wskazanego procesu odblokowującego sesję Code CLI."""
        return await self.broker.wykonaj("session_password", sesja, argv, cel="session.unlock", actor=actor,
                                         stdin_pole="password", timeout_s=timeout_s)  # fmt: skip


def _srodowisko_bazowe() -> dict[str, str]:
    import os

    return {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LANG": "C.UTF-8"}


def skrot_polecenia(polecenie: list[str]) -> str:
    """SHA-256 (hex) polecenia w postaci, w jakiej trafia do powłoki zdalnej; do audytu zamiast treści."""
    return hashlib.sha256(shlex.join(polecenie).encode("utf-8")).hexdigest()


async def _sprawdz_zleceniodawce(wykonawca: Wykonawca, zleceniodawca: str) -> None:
    """Zadanie założone przez urządzenie (`device:<id>`) nie wykona się, jeśli urządzenie zostało odwołane."""
    if not zleceniodawca.startswith("device:"):
        return
    try:
        identyfikator = uuid.UUID(zleceniodawca.removeprefix("device:"))
    except ValueError as blad:
        raise ApiError("E_UNAUTHORIZED") from blad
    odwolane = await wykonawca.broker.audyt.pula.fetchrow("SELECT revoked_at FROM devices WHERE id = $1", identyfikator)
    if odwolane is None:
        raise ApiError("E_UNAUTHORIZED")
    if odwolane["revoked_at"] is not None:
        raise ApiError("E_DEVICE_REVOKED")


async def _wykonaj_z_audytem(
    wykonawca: Wykonawca, zadanie: asyncpg.Record, cel: dict[str, Any], surowe_polecenie: Any,
    uruchom: Callable[[list[str]], Awaitable[WynikProcesu]], waliduj_cel: Callable[[], object] | None = None,
) -> None:  # fmt: skip
    """Wspólna ścieżka exec.*: kontrola zleceniodawcy, audyt `exec.run` (start i koniec), uruchomienie, kod wyjścia."""
    audyt = wykonawca.broker.audyt
    zleceniodawca = str(zadanie["created_by"] or "system")
    poziom = poziom_dzialania("exec.run")
    parametry: dict[str, Any] = {"job": zadanie["id"], **cel}

    async def zapisz(wynik_audytu: str, **dodatkowe: Any) -> None:
        await audyt.record(zleceniodawca, "exec.run", poziom, wynik_audytu, plane="system", params={**parametry, **dodatkowe})

    try:
        if waliduj_cel is not None:
            waliduj_cel()
        polecenie = _lista_polecenia(surowe_polecenie)
        await _sprawdz_zleceniodawce(wykonawca, zleceniodawca)
    except ApiError as blad:
        await zapisz(f"denied:{blad.code}")
        raise
    parametry["command_sha256"] = skrot_polecenia(polecenie)
    await zapisz("start")
    try:
        wynik = await uruchom(polecenie)
    except ApiError as blad:
        await zapisz(f"error:{blad.code}")
        raise
    except Exception:
        await zapisz("error:exception")
        raise
    await zapisz("ok" if wynik.kod == 0 else "error:exit", exit=wynik.kod)
    dziennik.info("zadanie exec.run", extra={"job": zadanie["id"], "exit": wynik.kod})
    if wynik.kod != 0:
        raise RuntimeError(f"exit {wynik.kod}")


def obslugi_wykonawcze(wykonawca: Wykonawca) -> dict[str, Any]:
    async def exec_server(zadanie: asyncpg.Record) -> None:
        dane = zadanie["payload"] or {}
        serwer = dane.get("server")
        if not isinstance(serwer, str) or not serwer:
            raise ApiError("E_BAD_REQUEST", "Pole server jest wymagane.")
        sudo = bool(dane.get("sudo", False))

        async def uruchom(polecenie: list[str]) -> WynikProcesu:
            return await wykonawca.na_serwerze(serwer, polecenie, sudo=sudo)

        await _wykonaj_z_audytem(wykonawca, zadanie, {"server": serwer[:100], "sudo": sudo}, dane.get("command"), uruchom,
                                 lambda: waliduj_serwer(serwer))  # fmt: skip

    async def exec_computer(zadanie: asyncpg.Record) -> None:
        dane = zadanie["payload"] or {}
        komputer = dane.get("computer")
        if not isinstance(komputer, str) or not komputer:
            raise ApiError("E_BAD_REQUEST", "Pole computer jest wymagane.")

        async def uruchom(polecenie: list[str]) -> WynikProcesu:
            return await wykonawca.na_komputerze(komputer, polecenie)

        await _wykonaj_z_audytem(wykonawca, zadanie, {"computer": komputer[:100]}, dane.get("command"), uruchom)

    return {"exec.server": exec_server, "exec.computer": exec_computer}
