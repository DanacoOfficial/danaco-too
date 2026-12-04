# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Adapter wykonawczy (ustalenia „POST /api/kolejka przyjmuje exec.* bez zatwierdzenia i potwierdzenia”, „Wstrzyknięcie opcji ssh przez pole `server`”, „Odwołanie urządzenia nie anuluje zadań `queued`”): walidacja celu SSH, sejf także bez sudo, audyt exec.run bez treści polecenia,
odwołany zleceniodawca nie wykonuje (atrapy sejfu, audytu, puli i uruchamiacza — bez bazy i bez sieci)."""

import asyncio
import hashlib
import shlex
import unittest
from datetime import UTC, datetime
from typing import Any

from danaco_too import executor
from danaco_too.config import wczytaj_konfiguracje
from danaco_too.credentials import OdczytDostepu
from danaco_too.errors import ApiError
from danaco_too.executor import (
    Wykonawca,
    argv_ssh_komputera,
    argv_ssh_serwera,
    obslugi_wykonawcze,
    waliduj_serwer,
)
from danaco_too.privilege_broker import PrivilegeBroker

HASLO = "Tajne-Haslo-12345"
URZADZENIE = "7d9a1a9e-0000-4000-8000-000000000001"
TRESC_POLECENIA = "TAJNA-TRESC-POLECENIA-987"


class FalszywySejf:
    def __init__(self, dostepy: dict[tuple[str, str], dict[str, Any]]) -> None:
        self.dostepy = dostepy  # (rodzaj, nazwa) -> {"scope": …, "payload": …}

    def _wpis(self, rodzaj: str, nazwa: str) -> dict[str, Any]:
        wpis = self.dostepy.get((rodzaj, nazwa))
        if wpis is None:
            raise ApiError("E_NOT_FOUND", "Brak aktywnego dostępu o tej nazwie w sejfie.")
        return wpis

    async def zakres_aktywnego(self, rodzaj: str, nazwa: str) -> dict[str, Any]:
        return dict(self._wpis(rodzaj, nazwa)["scope"])

    async def odczytaj_aktywny(self, rodzaj: str, nazwa: str) -> OdczytDostepu:
        wpis = self._wpis(rodzaj, nazwa)
        return OdczytDostepu("11111111-1111-1111-1111-111111111111", rodzaj, nazwa, wpis["scope"], wpis["payload"])

    async def oznacz_uzycie(self, id_dostepu: str) -> None:
        return None


class FalszywaPula:
    """Tylko zapytanie o odwołanie urządzenia: słownik id → revoked_at (brak klucza = nieznane urządzenie)."""

    def __init__(self, urzadzenia: dict[str, datetime | None]) -> None:
        self.urzadzenia = urzadzenia
        self.zapytania = 0

    async def fetchrow(self, zapytanie: str, identyfikator: Any) -> dict[str, Any] | None:
        self.zapytania += 1
        klucz = str(identyfikator)
        return {"revoked_at": self.urzadzenia[klucz]} if klucz in self.urzadzenia else None


class FalszywyAudyt:
    def __init__(self, pula: FalszywaPula) -> None:
        self.pula = pula
        self.wpisy: list[dict[str, Any]] = []

    async def record(self, actor: str, action: str, level: str, result: str, **kw: Any) -> tuple[int, None]:
        self.wpisy.append({"actor": actor, "action": action, "level": level, "result": result, **kw})
        return len(self.wpisy), None

    def exec_run(self) -> list[dict[str, Any]]:
        return [w for w in self.wpisy if w["action"] == "exec.run"]


class Uruchamiacz:
    def __init__(self, kod: int = 0) -> None:
        self.kod = kod
        self.wywolania: list[dict[str, Any]] = []

    async def __call__(self, argv: list[str], stdin: bytes | None, env: dict[str, str], timeout_s: float):
        self.wywolania.append({"argv": argv, "stdin": stdin, "env": env})
        return self.kod, b"wyjscie", b"", False


def zadanie(payload: dict[str, Any], zleceniodawca: str | None = f"device:{URZADZENIE}", numer: int = 42) -> dict[str, Any]:
    return {"id": numer, "payload": payload, "created_by": zleceniodawca}


class BazaTestuWykonawcy(unittest.TestCase):
    def przygotuj(self, dostepy: dict[tuple[str, str], dict[str, Any]], urzadzenia: dict[str, datetime | None] | None = None,
                  kod: int = 0) -> None:  # fmt: skip
        self.pula = FalszywaPula({URZADZENIE: None} if urzadzenia is None else urzadzenia)
        self.audyt = FalszywyAudyt(self.pula)
        self.uruchamiacz = Uruchamiacz(kod)
        broker = PrivilegeBroker(FalszywySejf(dostepy), self.audyt, self.uruchamiacz)  # type: ignore[arg-type]
        self.wykonawca = Wykonawca(broker, wczytaj_konfiguracje({}))
        self.obslugi = obslugi_wykonawcze(self.wykonawca)

    def wykonaj(self, rodzaj: str, z: dict[str, Any]) -> None:
        asyncio.run(self.obslugi[rodzaj](z))  # type: ignore[arg-type]

    def kod_bledu(self, rodzaj: str, z: dict[str, Any]) -> str:
        with self.assertRaises(ApiError) as kontekst:
            self.wykonaj(rodzaj, z)
        return kontekst.exception.code


SERWER_SUDO = {("server_sudo", "danaco-nexus"): {"scope": {"server": "danaco-nexus"}, "payload": {"password": HASLO}}}
SERWER_Z_CELEM = {("server_sudo", "nexus"): {"scope": {"server": "nexus", "sshTarget": "10.0.0.5"}, "payload": {"password": HASLO}}}
KOMPUTER = {("computer_tunnel", "biuro"): {"scope": {"host": "h.example", "user": "admin", "port": 2222, "auth": "key"},
                                           "payload": {"privateKey": "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n"}}}  # fmt: skip


class TestWalidacjaCelu(BazaTestuWykonawcy):
    def test_wzorzec_serwera_odrzuca_opcje_i_znaki_specjalne(self) -> None:
        for zly in ("-oProxyCommand=x", "-p", "", " nexus", "a b", "a;b", "a$(id)", "a/b", "x" * 101, "ż", "a\nb", "@host", 5, None):
            with self.subTest(serwer=zly), self.assertRaises(ApiError) as kontekst:
                waliduj_serwer(zly)
            self.assertEqual(kontekst.exception.code, "E_BAD_REQUEST")
        for dobry in ("danaco-nexus", "srv.example.org", "a", "Srv-1", "x" * 100):
            self.assertEqual(waliduj_serwer(dobry), dobry)

    def test_cel_jak_opcja_ssh_jest_odrzucony_przed_uruchomieniem_z_sudo_i_bez(self) -> None:
        self.przygotuj({("server_sudo", "-oProxyCommand=x"): {"scope": {}, "payload": {"password": HASLO}}})
        for sudo in (False, True):
            with self.subTest(sudo=sudo):
                z = zadanie({"server": "-oProxyCommand=x", "command": ["id"], "sudo": sudo})
                self.assertEqual(self.kod_bledu("exec.server", z), "E_BAD_REQUEST")
        self.assertEqual(self.uruchamiacz.wywolania, [])
        self.assertTrue(all(w["result"] == "denied:E_BAD_REQUEST" for w in self.audyt.exec_run()), self.audyt.exec_run())

    def test_argv_ma_myslnik_myslnik_przed_celem_i_wylaczone_proxy(self) -> None:
        self.przygotuj(SERWER_Z_CELEM)
        self.wykonaj("exec.server", zadanie({"server": "nexus", "command": ["uptime", "-p"], "sudo": False}))
        argv = self.uruchamiacz.wywolania[0]["argv"]
        self.assertEqual(argv[-3:], ["--", "10.0.0.5", "uptime -p"])  # cel z zakresu sejfu, polecenie jako jeden argument
        self.assertIn("ProxyCommand=none", argv)
        self.assertIn("PermitLocalCommand=no", argv)
        self.assertEqual(argv.count("--"), 1)
        # to samo przy sudo; hasło tylko na stdin
        self.przygotuj(SERWER_Z_CELEM)
        self.wykonaj("exec.server", zadanie({"server": "nexus", "command": ["id"], "sudo": True}))
        wywolanie = self.uruchamiacz.wywolania[0]
        self.assertEqual(wywolanie["argv"][-3:-1], ["--", "10.0.0.5"])
        self.assertEqual(wywolanie["argv"][-1], shlex.join(["sudo", "-S", "-p", "", "id"]))
        self.assertEqual(wywolanie["stdin"], (HASLO + "\n").encode())
        self.assertNotIn(HASLO, " ".join(wywolanie["argv"]))

    def test_komputer_ma_myslnik_myslnik_przed_celem(self) -> None:
        self.przygotuj(KOMPUTER)
        self.wykonaj("exec.computer", zadanie({"computer": "biuro", "command": ["uptime"]}))
        argv = self.uruchamiacz.wywolania[0]["argv"]
        self.assertEqual(argv[-4:], ["2222", "--", "admin@h.example", "uptime"])
        self.assertIn("ProxyCommand=none", argv)

    def test_stale_argv_zawieraja_opcje_bezpieczenstwa(self) -> None:
        for argv in (argv_ssh_serwera("ssh", "nexus", ["id"]), argv_ssh_komputera("ssh", {"user": "a", "host": "h", "auth": "password"}, ["id"])[0]):
            self.assertEqual([argv[i + 1] for i, a in enumerate(argv) if a == "-o" and argv[i + 1].startswith(("ProxyCommand", "PermitLocalCommand"))],
                             ["ProxyCommand=none", "PermitLocalCommand=no"])  # fmt: skip
        self.assertEqual(executor.OPCJE_SSH.count("-o"), len(executor.OPCJE_SSH) // 2)


class TestSejfBezSudo(BazaTestuWykonawcy):
    def test_brak_wpisu_server_sudo_daje_blad_bez_uruchomienia_takze_bez_sudo(self) -> None:
        self.przygotuj({})
        for sudo in (False, True):
            with self.subTest(sudo=sudo):
                z = zadanie({"server": "nieznany", "command": ["id"], "sudo": sudo})
                self.assertEqual(self.kod_bledu("exec.server", z), "E_NOT_FOUND")
        self.assertEqual(self.uruchamiacz.wywolania, [])
        wyniki = [w["result"] for w in self.audyt.exec_run()]
        self.assertEqual(wyniki, ["start", "error:E_NOT_FOUND", "start", "error:E_NOT_FOUND"])

    def test_bez_sudo_z_wpisem_w_sejfie_wykonuje_polecenie_bez_hasla(self) -> None:
        self.przygotuj(SERWER_SUDO)
        self.wykonaj("exec.server", zadanie({"server": "danaco-nexus", "command": ["uptime"]}))
        wywolanie = self.uruchamiacz.wywolania[0]
        self.assertIsNone(wywolanie["stdin"])
        self.assertEqual(wywolanie["argv"][-3:], ["--", "danaco-nexus", "uptime"])


class TestAudytWykonania(BazaTestuWykonawcy):
    def test_start_i_koniec_bez_tresci_polecenia(self) -> None:
        self.przygotuj(SERWER_SUDO)
        polecenie = ["echo", TRESC_POLECENIA]
        self.wykonaj("exec.server", zadanie({"server": "danaco-nexus", "command": polecenie, "sudo": True}, numer=77))
        wpisy = self.audyt.exec_run()
        self.assertEqual([w["result"] for w in wpisy], ["start", "ok"])
        skrot = hashlib.sha256(shlex.join(polecenie).encode()).hexdigest()
        for wpis in wpisy:
            self.assertEqual((wpis["actor"], wpis["level"], wpis["plane"]), (f"device:{URZADZENIE}", "critical", "system"))
            self.assertEqual(wpis["params"]["command_sha256"], skrot)
            self.assertEqual(
                {k: wpis["params"][k] for k in ("job", "server", "sudo")}, {"job": 77, "server": "danaco-nexus", "sudo": True}
            )
            self.assertNotIn(TRESC_POLECENIA, str(wpis))
            self.assertNotIn(HASLO, str(wpis))
        self.assertNotIn("exit", wpisy[0]["params"])
        self.assertEqual(wpisy[1]["params"]["exit"], 0)

    def test_komputer_i_niezerowy_kod_wyjscia(self) -> None:
        self.przygotuj(KOMPUTER, kod=3)
        z = zadanie({"computer": "biuro", "command": ["false"]}, zleceniodawca="system:planista")
        with self.assertRaises(RuntimeError):
            self.wykonaj("exec.computer", z)
        wpisy = self.audyt.exec_run()
        self.assertEqual([w["result"] for w in wpisy], ["start", "error:exit"])
        self.assertEqual((wpisy[1]["actor"], wpisy[1]["params"]["computer"], wpisy[1]["params"]["exit"]), ("system:planista", "biuro", 3))
        self.assertNotIn("sudo", wpisy[1]["params"])
        self.assertEqual(self.pula.zapytania, 0, "zleceniodawca systemowy nie podlega sprawdzeniu odwołania urządzenia")

    def test_zly_ladunek_jest_odrzucony_z_audytem_denied(self) -> None:
        self.przygotuj(SERWER_SUDO)
        for command in (None, [], "ls -la", [1], ["x"] * 51, [""]):
            with self.subTest(command=command):
                self.assertEqual(self.kod_bledu("exec.server", zadanie({"server": "danaco-nexus", "command": command})), "E_BAD_REQUEST")
        self.assertEqual(self.uruchamiacz.wywolania, [])
        self.assertEqual({w["result"] for w in self.audyt.exec_run()}, {"denied:E_BAD_REQUEST"})


class TestOdwolanyZleceniodawca(BazaTestuWykonawcy):
    def test_odwolane_urzadzenie_nie_wykonuje_polecen(self) -> None:
        self.przygotuj({**SERWER_SUDO, **KOMPUTER}, urzadzenia={URZADZENIE: datetime(2026, 10, 1, tzinfo=UTC)})
        przypadki = (("exec.server", {"server": "danaco-nexus", "command": [TRESC_POLECENIA]}),
                     ("exec.server", {"server": "danaco-nexus", "command": ["id"], "sudo": True}),
                     ("exec.computer", {"computer": "biuro", "command": ["id"]}))  # fmt: skip
        for rodzaj, ladunek in przypadki:
            with self.subTest(rodzaj=rodzaj, ladunek=ladunek):
                self.assertEqual(self.kod_bledu(rodzaj, zadanie(ladunek)), "E_DEVICE_REVOKED")
        self.assertEqual(self.uruchamiacz.wywolania, [], "odwołane urządzenie wykonało polecenie")
        wpisy = self.audyt.exec_run()
        self.assertEqual({w["result"] for w in wpisy}, {"denied:E_DEVICE_REVOKED"})
        self.assertEqual(len(wpisy), len(przypadki))
        self.assertNotIn(TRESC_POLECENIA, str(self.audyt.wpisy))
        self.assertEqual([w for w in self.audyt.wpisy if w["action"] == "credential.use"], [], "sejf nie powinien wydać poświadczenia")

    def test_aktywne_nieznane_i_zepsute_urzadzenie(self) -> None:
        self.przygotuj(SERWER_SUDO, urzadzenia={URZADZENIE: None})
        self.wykonaj("exec.server", zadanie({"server": "danaco-nexus", "command": ["id"]}))
        self.assertEqual(len(self.uruchamiacz.wywolania), 1)
        for zleceniodawca in ("device:7d9a1a9e-0000-4000-8000-0000000000ff", "device:nie-uuid"):
            with self.subTest(zleceniodawca=zleceniodawca):
                z = zadanie({"server": "danaco-nexus", "command": ["id"]}, zleceniodawca=zleceniodawca)
                self.assertEqual(self.kod_bledu("exec.server", z), "E_UNAUTHORIZED")
        self.assertEqual(len(self.uruchamiacz.wywolania), 1)

    def test_zadanie_bez_zleceniodawcy_jest_systemowe(self) -> None:
        self.przygotuj(SERWER_SUDO)
        self.wykonaj("exec.server", zadanie({"server": "danaco-nexus", "command": ["id"]}, zleceniodawca=None))
        self.assertEqual(self.audyt.exec_run()[0]["actor"], "system")


if __name__ == "__main__":
    unittest.main()
