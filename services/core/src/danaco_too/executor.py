"""Adapter wykonawczy: zadania na serwerach i komputerze z poświadczeniami z sejfu (przez PrivilegeBroker).

Zadania kolejki (worker):
  exec.server    {"server": "<nazwa>", "command": ["arg", …], "sudo": true|false}   — hasło `server_sudo` przez stdin sudo -S
  exec.computer  {"computer": "<nazwa>", "command": ["arg", …]}                    — tunel SSH `computer_tunnel` (klucz albo hasło)
Polecenie jest listą argumentów (bez interpretacji powłoki po stronie rdzenia); kod wyjścia ≠ 0 = błąd zadania (ponowienie).
Odwołany albo brakujący dostęp = błąd zadania bez ponowień po stronie sejfu (ApiError). Wyjście procesu nie trafia do dziennika.
"""

from __future__ import annotations

import logging
import shlex
from typing import Any

import asyncpg

from .config import Config
from .errors import ApiError
from .privilege_broker import PrivilegeBroker, WynikProcesu

dziennik = logging.getLogger("danaco_too.executor")
ACTOR_WYKONAWCY = "system:executor"
LIMIT_ARGUMENTOW = 50
LIMIT_ARGUMENTU = 2000
OPCJE_SSH = ["-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=accept-new", "-o", "LogLevel=ERROR"]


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
    argv += ["-p", str(zakres.get("port", 22)), cel, "--", *( [shlex.join(polecenie)] if polecenie else [] )]
    return argv, env


def argv_ssh_serwera(program: str, cel_ssh: str, polecenie: list[str]) -> list[str]:
    return [program, "-o", "BatchMode=yes", *OPCJE_SSH, cel_ssh, "--", shlex.join(polecenie)]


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
        polecenie = _lista_polecenia(polecenie)
        program = self.konfiguracja.ssh_program
        if not sudo:
            kod, wyjscie, bledy, czas = await self.broker.uruchamiacz(
                argv_ssh_serwera(program, serwer, polecenie), None, _srodowisko_bazowe(), timeout_s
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


def obslugi_wykonawcze(wykonawca: Wykonawca) -> dict[str, Any]:
    async def exec_server(zadanie: asyncpg.Record) -> None:
        dane = zadanie["payload"] or {}
        serwer = dane.get("server")
        if not isinstance(serwer, str) or not serwer:
            raise ApiError("E_BAD_REQUEST", "Pole server jest wymagane.")
        wynik = await wykonawca.na_serwerze(serwer, dane.get("command"), sudo=bool(dane.get("sudo", False)))  # type: ignore[arg-type]
        dziennik.info("zadanie exec.server", extra={"job": zadanie["id"], "server": serwer, "exit": wynik.kod})
        if wynik.kod != 0:
            raise RuntimeError(f"exit {wynik.kod}")

    async def exec_computer(zadanie: asyncpg.Record) -> None:
        dane = zadanie["payload"] or {}
        komputer = dane.get("computer")
        if not isinstance(komputer, str) or not komputer:
            raise ApiError("E_BAD_REQUEST", "Pole computer jest wymagane.")
        wynik = await wykonawca.na_komputerze(komputer, dane.get("command"))  # type: ignore[arg-type]
        dziennik.info("zadanie exec.computer", extra={"job": zadanie["id"], "computer": komputer, "exit": wynik.kod})
        if wynik.kod != 0:
            raise RuntimeError(f"exit {wynik.kod}")

    return {"exec.server": exec_server, "exec.computer": exec_computer}
