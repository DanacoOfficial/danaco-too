# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Broker uprawnień: jedyna droga od sejfu („Dostępy”) do procesu wykonującego zadanie.

Zasady:
- poświadczenie wydawane jest tylko na zadeklarowany cel dozwolony dla rodzaju (np. `server_sudo` → `exec.server`);
- sekret trafia do procesu przez stdin albo plik tymczasowy 0600 w katalogu 0700, nadpisywany zerami i kasowany po
  użyciu (także po błędzie i przekroczeniu czasu); nigdy przez argv ani zmienne środowiska;
- każde wydanie to wpis audytu `credential.use` (rodzaj, nazwa, cel — bez wartości) i `last_used_at` w sejfie;
- wyjście procesu jest czyszczone z wartości sekretów, zanim wróci do wywołującego.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import shutil
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .access_vault import OdczytDostepu, Sejf
from .audit import AuditLog
from .errors import ApiError
from .redact import MASKA

dziennik = logging.getLogger("danaco_too.privilege_broker")

CELE_DOZWOLONE: dict[str, frozenset[str]] = {
    "mail_app_password": frozenset({"mail.jmap", "credential.check"}),
    "computer_tunnel": frozenset({"exec.computer", "credential.check"}),
    "server_sudo": frozenset({"exec.server", "credential.check"}),
    "session_password": frozenset({"session.unlock", "credential.check"}),
}
ZNACZNIKI_PLIKOW = ("{klucz_plik}", "{haslo_plik}", "{askpass}")
LIMIT_WYJSCIA = 4000
MIN_DLUGOSC_SEKRETU_DO_MASKI = 4


@dataclass(frozen=True)
class Poswiadczenie:
    """Wydane poświadczenie; repr nie pokazuje wartości."""

    id: str
    kind: str
    name: str
    scope: dict[str, Any]
    payload: dict[str, Any] = field(repr=False)


@dataclass(frozen=True)
class WynikProcesu:
    kod: int
    stdout: str = ""
    stderr: str = ""
    przekroczono_czas: bool = False


# (argv, stdin, env, timeout_s) -> (kod, stdout, stderr, przekroczono_czas)
Uruchamiacz = Callable[[list[str], bytes | None, dict[str, str], float], Awaitable[tuple[int, bytes, bytes, bool]]]
ArgvZZakresu = Callable[[dict[str, Any]], tuple[list[str], dict[str, str]]]


async def uruchom_proces(argv: list[str], stdin: bytes | None, env: dict[str, str], timeout_s: float) -> tuple[int, bytes, bytes, bool]:
    proces = await asyncio.create_subprocess_exec(
        *argv, stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=env, start_new_session=True,
    )  # fmt: skip
    try:
        wyjscie, bledy = await asyncio.wait_for(proces.communicate(stdin), timeout=timeout_s)
    except TimeoutError:
        with contextlib.suppress(ProcessLookupError):
            proces.kill()
        with contextlib.suppress(Exception):
            await proces.communicate()
        return 124, b"", b"", True
    return int(proces.returncode or 0), wyjscie, bledy, False


def _katalog_tymczasowy() -> str:
    baza = os.environ.get("TMPDIR") or "/tmp"
    if not Path(baza).is_dir():
        baza = "/tmp"
    katalog = tempfile.mkdtemp(prefix="too-dostep-", dir=baza)
    os.chmod(katalog, 0o700)
    return katalog


def _zapisz_plik_0600(sciezka: str, tresc: bytes, tryb: int = 0o600) -> None:
    deskryptor = os.open(sciezka, os.O_WRONLY | os.O_CREAT | os.O_EXCL, tryb)
    try:
        os.write(deskryptor, tresc)
    finally:
        os.close(deskryptor)


def _usun_bezpiecznie(katalog: str) -> None:
    """Nadpisuje zerami i kasuje pliki tymczasowe z sekretem, potem katalog (to kasowanie aplikacji, nie operatora)."""
    for nazwa in os.listdir(katalog) if os.path.isdir(katalog) else []:
        sciezka = os.path.join(katalog, nazwa)
        with contextlib.suppress(OSError):
            rozmiar = os.path.getsize(sciezka)
            with open(sciezka, "r+b") as plik:
                plik.write(b"\x00" * rozmiar)
                plik.flush()
                os.fsync(plik.fileno())
        with contextlib.suppress(OSError):
            os.unlink(sciezka)
    with contextlib.suppress(OSError):
        os.rmdir(katalog)
    shutil.rmtree(katalog, ignore_errors=True)


def wartosci_sekretne(payload: dict[str, Any]) -> list[str]:
    """Teksty do wymazania z wyjścia: pola tekstowe payloadu (poza opisem hosta/użytkownika) i wiersze klucza."""
    wynik: list[str] = []
    for pole in ("password", "privateKey"):
        wartosc = payload.get(pole)
        if isinstance(wartosc, str):
            wynik.append(wartosc.strip())
            if pole == "privateKey":
                wynik.extend(w.strip() for w in wartosc.splitlines() if len(w.strip()) >= MIN_DLUGOSC_SEKRETU_DO_MASKI)
    return sorted({w for w in wynik if len(w) >= MIN_DLUGOSC_SEKRETU_DO_MASKI}, key=len, reverse=True)


def oczysc_wyjscie(dane: bytes, sekrety: list[str]) -> str:
    tekst = dane.decode("utf-8", errors="replace")
    for sekret in sekrety:
        tekst = tekst.replace(sekret, MASKA)
    return tekst[:LIMIT_WYJSCIA]


class PrivilegeBroker:
    def __init__(self, sejf: Sejf, audyt: AuditLog, uruchamiacz: Uruchamiacz | None = None) -> None:
        self.sejf = sejf
        self.audyt = audyt
        self.uruchamiacz: Uruchamiacz = uruchamiacz or uruchom_proces

    async def zakres_dostepu(self, rodzaj: str, nazwa: str) -> dict[str, Any]:
        """Jawny zakres aktywnego dostępu (bez wartości sekretnych): potwierdza, że dostęp istnieje i nie jest odwołany."""
        return await self.sejf.zakres_aktywnego(rodzaj, nazwa)

    async def wydaj(self, rodzaj: str, nazwa: str, *, cel: str, actor: str) -> Poswiadczenie:
        """Poświadczenie dla procesu wykonującego zadanie (np. adapter poczty, sprawdzenie dostępu)."""
        parametry = {"kind": rodzaj, "name": nazwa, "purpose": cel}
        if cel not in CELE_DOZWOLONE.get(rodzaj, frozenset()):
            await self.audyt.record(actor, "credential.use", "change", "denied:purpose", plane="system", params=parametry)
            raise ApiError("E_FORBIDDEN", "Ten cel użycia nie jest dozwolony dla tego rodzaju dostępu.")
        try:
            odczyt: OdczytDostepu = await self.sejf.odczytaj_aktywny(rodzaj, nazwa)
        except ApiError as blad:
            await self.audyt.record(actor, "credential.use", "change", f"error:{blad.code}", plane="system", params=parametry)
            raise
        await self.sejf.oznacz_uzycie(odczyt.id)
        await self.audyt.record(
            actor, "credential.use", "change", "ok", plane="system", params={**parametry, "credentialId": odczyt.id}
        )  # fmt: skip
        return Poswiadczenie(odczyt.id, odczyt.kind, odczyt.name, odczyt.scope, odczyt.payload)

    async def wykonaj(
        self, rodzaj: str, nazwa: str, argv: list[str] | ArgvZZakresu, *, cel: str, actor: str,
        stdin_pole: str | None = None, timeout_s: float = 30.0, env: dict[str, str] | None = None,
    ) -> WynikProcesu:  # fmt: skip
        """Uruchamia proces z poświadczeniem.

        `argv` to lista albo funkcja (zakres dostępu) → (argv, env) — wtedy argumenty zależą od jawnego zakresu dostępu.
        Znaczniki w argv i wartościach env: `{klucz_plik}` (klucz SSH, 0600), `{haslo_plik}` (hasło, 0600) i `{askpass}`
        (skrypt SSH_ASKPASS 0700 czytający hasło z pliku obok). `stdin_pole` = pole payloadu podane na stdin (+ nowy wiersz).
        """
        poswiadczenie = await self.wydaj(rodzaj, nazwa, cel=cel, actor=actor)
        if callable(argv):
            argv, env_zakresu = argv(poswiadczenie.scope)
            env = {**(env or {}), **env_zakresu}
        payload = poswiadczenie.payload
        sekrety = wartosci_sekretne(payload)
        katalog: str | None = None
        try:
            podstawienia: dict[str, str] = {}
            uzyte = [z for z in ZNACZNIKI_PLIKOW if any(z in element for element in [*argv, *(env or {}).values()])]
            if uzyte:
                katalog = _katalog_tymczasowy()
                if "{klucz_plik}" in uzyte:
                    sciezka = os.path.join(katalog, "klucz")
                    _zapisz_plik_0600(sciezka, str(payload["privateKey"]).encode())
                    podstawienia["{klucz_plik}"] = sciezka
                if "{haslo_plik}" in uzyte or "{askpass}" in uzyte:
                    sciezka = os.path.join(katalog, "haslo")
                    _zapisz_plik_0600(sciezka, str(payload["password"]).encode())
                    podstawienia["{haslo_plik}"] = sciezka
                if "{askpass}" in uzyte:
                    skrypt = os.path.join(katalog, "askpass.sh")
                    _zapisz_plik_0600(skrypt, b'#!/bin/sh\nexec cat "$(dirname "$0")/haslo"\n', 0o700)
                    podstawienia["{askpass}"] = skrypt

            def podstaw(tekst: str) -> str:
                for znacznik, wartosc in podstawienia.items():
                    tekst = tekst.replace(znacznik, wartosc)
                return tekst

            srodowisko = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LANG": "C.UTF-8", **{k: podstaw(v) for k, v in (env or {}).items()}}
            stdin = (str(payload[stdin_pole]) + "\n").encode() if stdin_pole else None
            kod, wyjscie, bledy, czas = await self.uruchamiacz([podstaw(a) for a in argv], stdin, srodowisko, timeout_s)
            return WynikProcesu(kod, oczysc_wyjscie(wyjscie, sekrety), oczysc_wyjscie(bledy, sekrety), czas)
        finally:
            if katalog is not None:
                _usun_bezpiecznie(katalog)
