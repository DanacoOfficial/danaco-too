# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy jednostkowe modułu „Dostępy”: szyfrowanie, rodzaje, potwierdzenie krytyczne, broker (bez bazy, z atrapami)."""

import asyncio
import os
import stat
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

from danaco_too import auth, credentials, policy
from danaco_too.access_vault import OdczytDostepu, Szyfrator
from danaco_too.errors import ApiError
from danaco_too.executor import argv_ssh_komputera, argv_ssh_serwera
from danaco_too.models import Device
from danaco_too.privilege_broker import PrivilegeBroker, oczysc_wyjscie, wartosci_sekretne
from danaco_too.redact import zredaguj

HASLO = "Tajne-Haslo-12345"
NAGLOWEK_KLUCZA = "-----BEGIN " + "OPENSSH PRIVATE" + " KEY-----"  # złożone, by nie wyglądało jak prawdziwy klucz
KLUCZ_SSH = f"{NAGLOWEK_KLUCZA}\nAAAAB3NzaC1yc2EAAAADAQABAAABAQ\n-----END OPENSSH PRIVATE KEY-----\n"


def kod_bledu(funkcja, *argumenty) -> str:
    with unittest.TestCase().assertRaises(ApiError) as kontekst:
        funkcja(*argumenty)
    return kontekst.exception.code


class TestSzyfrowanie(unittest.TestCase):
    def test_zaszyfrowana_wartosc_nie_zawiera_jawnego_tekstu_i_wraca(self) -> None:
        s = Szyfrator(os.urandom(32))
        blob = s.zaszyfruj({"password": HASLO}, b"aad")
        self.assertNotIn(HASLO.encode(), blob)
        self.assertEqual(s.odszyfruj(blob, b"aad"), {"password": HASLO})
        self.assertNotEqual(blob, s.zaszyfruj({"password": HASLO}, b"aad"))  # losowy nonce

    def test_aad_wiaze_wartosc_z_wierszem(self) -> None:
        s = Szyfrator(os.urandom(32))
        blob = s.zaszyfruj({"password": HASLO}, credentials.dane_aad("id1", "server_sudo", "a"))
        self.assertEqual(kod_bledu(s.odszyfruj, blob, credentials.dane_aad("id2", "server_sudo", "a")), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_zly_klucz_i_uszkodzony_blob(self) -> None:
        blob = Szyfrator(os.urandom(32)).zaszyfruj({"password": HASLO}, b"x")
        self.assertEqual(kod_bledu(Szyfrator(os.urandom(32)).odszyfruj, blob, b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")
        self.assertEqual(kod_bledu(Szyfrator(os.urandom(32)).odszyfruj, b"\x01abc", b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")
        self.assertEqual(kod_bledu(Szyfrator(os.urandom(32)).odszyfruj, b"", b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_wczytanie_klucza_z_pliku(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            plik = Path(katalog) / "credentials.key"
            plik.write_text(credentials.nowy_klucz_b64() + "\n", encoding="ascii")
            self.assertEqual(len(credentials.wczytaj_klucz(plik)), 32)
            plik.write_text("to-nie-jest-klucz\n", encoding="ascii")
            self.assertEqual(kod_bledu(credentials.wczytaj_klucz, plik), "E_CREDENTIAL_KEY_UNAVAILABLE")
            self.assertEqual(kod_bledu(credentials.wczytaj_klucz, Path(katalog) / "brak"), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_blad_klucza_nie_zawiera_zawartosci_pliku(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            plik = Path(katalog) / "k"
            plik.write_text("SEKRETNA-ZAWARTOSC-PLIKU\n", encoding="ascii")
            with self.assertRaises(ApiError) as kontekst:
                credentials.wczytaj_klucz(plik)
            self.assertNotIn("SEKRETNA", kontekst.exception.message)
            self.assertNotIn("SEKRETNA", repr(kontekst.exception.__cause__))


class TestRodzaje(unittest.TestCase):
    def test_wszystkie_rodzaje_ze_zlecenia(self) -> None:
        self.assertEqual(set(credentials.RODZAJE), {"mail_app_password", "computer_tunnel", "server_sudo", "session_password"})

    def test_poczta_zakres_to_skrzynka(self) -> None:
        payload, zakres = credentials.RODZAJE["mail_app_password"].waliduj("dnaharnowicz-com", {"password": HASLO})
        self.assertEqual((zakres, payload["user"]), ({"mailbox": "dnaharnowicz-com"}, "dnaharnowicz-com"))

    def test_tunel_klucz_albo_haslo_dokladnie_jedno(self) -> None:
        waliduj = credentials.RODZAJE["computer_tunnel"].waliduj
        podstawa = {"host": "komputer.example.net", "user": "admin"}
        _, zakres = waliduj("komputer", {**podstawa, "privateKey": KLUCZ_SSH})
        self.assertEqual((zakres["auth"], zakres["port"]), ("key", 22))
        self.assertEqual(waliduj("komputer", {**podstawa, "password": HASLO, "port": 2222})[1]["auth"], "password")
        self.assertEqual(kod_bledu(waliduj, "komputer", podstawa), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu(waliduj, "komputer", {**podstawa, "password": HASLO, "privateKey": KLUCZ_SSH}), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu(waliduj, "komputer", {**podstawa, "privateKey": "nie klucz"}), "E_BAD_REQUEST")

    def test_tunel_odrzuca_wstrzykniecie_opcji_ssh(self) -> None:
        waliduj = credentials.RODZAJE["computer_tunnel"].waliduj
        for host in ("-oProxyCommand=x", "a b", "host;rm"):
            with self.subTest(host=host):
                self.assertEqual(kod_bledu(waliduj, "k", {"host": host, "user": "admin", "password": HASLO}), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu(waliduj, "k", {"host": "h.example", "user": "-x", "password": HASLO}), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu(waliduj, "k", {"host": "h.example", "user": "a", "password": HASLO, "port": 70000}), "E_BAD_REQUEST")

    def test_sudo_serwer_z_nazwy_i_cel_ssh(self) -> None:
        waliduj = credentials.RODZAJE["server_sudo"].waliduj
        self.assertEqual(waliduj("danaco-nexus", {"password": HASLO})[1], {"server": "danaco-nexus"})
        self.assertEqual(waliduj("danaco-nexus", {"password": HASLO, "sshTarget": "nexus.lan"})[1],
                         {"server": "danaco-nexus", "sshTarget": "nexus.lan"})  # fmt: skip
        self.assertEqual(kod_bledu(waliduj, "danaco-nexus", {"password": HASLO, "server": "inny"}), "E_BAD_REQUEST")

    def test_nieznane_pola_i_puste_hasla_sa_odrzucane_bez_wartosci_w_komunikacie(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            credentials.RODZAJE["session_password"].waliduj("sesja", {"password": HASLO, "inne": HASLO})
        self.assertIn("secret.inne", kontekst.exception.message)
        self.assertNotIn(HASLO, kontekst.exception.message)
        self.assertEqual(kod_bledu(credentials.RODZAJE["session_password"].waliduj, "s", {"password": ""}), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu(credentials.RODZAJE["session_password"].waliduj, "s", "tekst"), "E_BAD_REQUEST")

    def test_opis_dostepu_nie_ma_wartosci(self) -> None:
        wiersz = {"id": "x", "kind": "server_sudo", "name": "n", "scope": {"server": "n"}, "revoked_at": None,
                  "created_at": None, "last_used_at": None, "encrypted_payload": b"SEKRET"}  # fmt: skip
        opis = credentials.opis_dostepu(wiersz)
        self.assertNotIn("encrypted_payload", opis)
        self.assertEqual((opis["state"], opis["scope"]), ("active", {"server": "n"}))


def urzadzenie(klucz: auth.KluczUrzadzenia, poziom: str = "full") -> Device:
    return Device(id="dev-1", type="android", name="n", level=poziom, role="none", public_key=klucz.publiczny_b64)


class TestPotwierdzenieKrytyczne(unittest.TestCase):
    def setUp(self) -> None:
        self.klucz = auth.KluczUrzadzenia()
        self.device = urzadzenie(self.klucz)
        self.cialo: dict[str, Any] = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": HASLO}}

    def podpisane(self, **zmiany: Any) -> dict[str, Any]:
        return {**self.cialo, "confirmation": self.klucz.potwierdzenie(self.device.id, "access.add", self.cialo, **zmiany)}

    def test_dzialania_modulu_maja_poziomy_z_planu(self) -> None:
        self.assertEqual(policy.poziom_dzialania("access.add"), "critical")
        for akcja in ("access.list", "access.revoke", "access.check"):
            self.assertIn(policy.poziom_dzialania(akcja), ("read", "change"))
        for akcja in ("access.list", "access.add", "access.revoke", "access.check"):
            with self.subTest(akcja=akcja), self.assertRaises(ApiError):
                policy.autoryzuj(urzadzenie(self.klucz, "browser"), akcja)

    def test_poprawne_potwierdzenie_zwraca_metode(self) -> None:
        self.assertEqual(policy.wymagaj_potwierdzenia(self.device, "access.add", self.podpisane()), "biometric")
        self.assertEqual(policy.wymagaj_potwierdzenia(self.device, "access.add", self.podpisane(metoda="device_password")),
                         "device_password")  # fmt: skip

    def test_brak_potwierdzenia_albo_zla_metoda(self) -> None:
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", self.cialo), "E_CONFIRMATION_REQUIRED")
        zla = self.podpisane()
        zla["confirmation"]["method"] = "sms"
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", zla), "E_CONFIRMATION_REQUIRED")
        zla["confirmation"] = "tak"
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", zla), "E_CONFIRMATION_REQUIRED")

    def test_potwierdzenie_nie_dziala_dla_innej_tresci_ani_innego_dzialania(self) -> None:
        ciało = self.podpisane()
        ciało["secret"] = {"password": "inne"}
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", ciało), "E_CONFIRMATION_REQUIRED")
        self.assertEqual(kod_bledu(auth.sprawdz_potwierdzenie, self.klucz.publiczny_b64, self.device.id, "access.revoke",
                                   self.podpisane(), 120), "E_CONFIRMATION_REQUIRED")  # fmt: skip
        self.assertEqual(kod_bledu(auth.sprawdz_potwierdzenie, self.klucz.publiczny_b64, "inne-urzadzenie", "access.add",
                                   self.podpisane(), 120), "E_CONFIRMATION_REQUIRED")  # fmt: skip

    def test_nieaktualne_i_cudze_potwierdzenie(self) -> None:
        stare = self.podpisane(czas=int(time.time()) - 3600)
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", stare), "E_CONFIRMATION_REQUIRED")
        cudze = {**self.cialo, "confirmation": auth.KluczUrzadzenia().potwierdzenie(self.device.id, "access.add", self.cialo)}
        self.assertEqual(kod_bledu(policy.wymagaj_potwierdzenia, self.device, "access.add", cudze), "E_CONFIRMATION_REQUIRED")

    def test_dzialanie_niekrytyczne_nie_wymaga_potwierdzenia(self) -> None:
        self.assertEqual(policy.wymagaj_potwierdzenia(self.device, "access.list", {}), "none")

    def test_skrot_ciala_pomija_pole_confirmation_i_kolejnosc_kluczy(self) -> None:
        a = auth.skrot_ciala_potwierdzenia({"b": 1, "a": {"y": 2, "x": "ż"}})
        b = auth.skrot_ciala_potwierdzenia({"a": {"x": "ż", "y": 2}, "b": 1, "confirmation": {"signature": "x"}})
        self.assertEqual(a, b)


class TestRedakcja(unittest.TestCase):
    def test_sekrety_i_potwierdzenie_nigdy_nie_trafiaja_do_audytu(self) -> None:
        wynik = zredaguj({"secret": {"password": HASLO}, "privateKey": KLUCZ_SSH, "passphrase": "x", "confirmation": {"signature": "s"},
                          "kind": "server_sudo", "password": HASLO})  # fmt: skip
        self.assertNotIn(HASLO, str(wynik))
        self.assertNotIn("PRIVATE KEY", str(wynik))
        self.assertEqual(wynik["kind"], "server_sudo")


class FalszywySejf:
    """Atrapa sejfu (bez bazy): zwraca odszyfrowany dostęp albo błąd, liczy oznaczenia użycia."""

    def __init__(self, dostepy_: dict[tuple[str, str], OdczytDostepu | str]) -> None:
        self.dostepy = dostepy_
        self.uzycia: list[str] = []

    async def odczytaj_aktywny(self, rodzaj: str, nazwa: str) -> OdczytDostepu:
        wartosc = self.dostepy.get((rodzaj, nazwa))
        if wartosc is None:
            raise ApiError("E_NOT_FOUND")
        if isinstance(wartosc, str):
            raise ApiError(wartosc)
        return wartosc

    async def oznacz_uzycie(self, id_dostepu: str) -> None:
        self.uzycia.append(id_dostepu)


class FalszywyAudyt:
    def __init__(self) -> None:
        self.wpisy: list[dict[str, Any]] = []

    async def record(self, actor: str, action: str, level: str, result: str, **kw: Any) -> tuple[int, None]:
        self.wpisy.append({"actor": actor, "action": action, "level": level, "result": result, **kw})
        return len(self.wpisy), None


def odczyt(rodzaj: str, nazwa: str, payload: dict[str, Any], scope: dict[str, Any] | None = None) -> OdczytDostepu:
    return OdczytDostepu("11111111-1111-1111-1111-111111111111", rodzaj, nazwa, scope or {}, payload)


class TestBroker(unittest.TestCase):
    def broker(self, dostepy_: dict, uruchamiacz) -> tuple[PrivilegeBroker, FalszywySejf, FalszywyAudyt]:
        sejf, audyt = FalszywySejf(dostepy_), FalszywyAudyt()
        return PrivilegeBroker(sejf, audyt, uruchamiacz), sejf, audyt  # type: ignore[arg-type]

    def test_wydanie_rejestruje_uzycie_i_audyt_bez_wartosci(self) -> None:
        broker, sejf, audyt = self.broker({("server_sudo", "s"): odczyt("server_sudo", "s", {"password": HASLO})}, None)
        cred = asyncio.run(broker.wydaj("server_sudo", "s", cel="exec.server", actor="system:test"))
        self.assertEqual(cred.payload["password"], HASLO)
        self.assertEqual(sejf.uzycia, ["11111111-1111-1111-1111-111111111111"])
        self.assertEqual((audyt.wpisy[0]["action"], audyt.wpisy[0]["result"]), ("credential.use", "ok"))
        self.assertNotIn(HASLO, str(audyt.wpisy))
        self.assertNotIn(HASLO, repr(cred))

    def test_cel_spoza_listy_jest_odrzucony_i_audytowany(self) -> None:
        broker, sejf, audyt = self.broker({("server_sudo", "s"): odczyt("server_sudo", "s", {"password": HASLO})}, None)
        with self.assertRaises(ApiError) as kontekst:
            asyncio.run(broker.wydaj("server_sudo", "s", cel="mail.jmap", actor="system:test"))
        self.assertEqual(kontekst.exception.code, "E_FORBIDDEN")
        self.assertEqual((sejf.uzycia, audyt.wpisy[0]["result"]), ([], "denied:purpose"))

    def test_brak_i_odwolany_dostep(self) -> None:
        broker, _, audyt = self.broker({("session_password", "x"): "E_CREDENTIAL_REVOKED"}, None)
        for nazwa, kod in (("x", "E_CREDENTIAL_REVOKED"), ("brak", "E_NOT_FOUND")):
            with self.subTest(nazwa=nazwa), self.assertRaises(ApiError) as kontekst:
                asyncio.run(broker.wydaj("session_password", nazwa, cel="session.unlock", actor="a"))
            self.assertEqual(kontekst.exception.code, kod)
        self.assertEqual([w["result"] for w in audyt.wpisy], ["error:E_CREDENTIAL_REVOKED", "error:E_NOT_FOUND"])

    def test_sekret_na_stdin_a_nie_w_argv_ani_env(self) -> None:
        wywolania: list[dict[str, Any]] = []

        async def uruchamiacz(argv, stdin, env, timeout_s):
            wywolania.append({"argv": argv, "stdin": stdin, "env": env})
            return 0, b"ok\n", b"", False

        broker, _, _ = self.broker({("server_sudo", "s"): odczyt("server_sudo", "s", {"password": HASLO})}, uruchamiacz)
        wynik = asyncio.run(broker.wykonaj("server_sudo", "s", ["ssh", "s", "sudo", "-S", "true"], cel="exec.server", actor="a",
                                           stdin_pole="password"))  # fmt: skip
        self.assertEqual(wynik.kod, 0)
        self.assertEqual(wywolania[0]["stdin"], (HASLO + "\n").encode())
        self.assertNotIn(HASLO, " ".join(wywolania[0]["argv"]))
        self.assertNotIn(HASLO, "".join(wywolania[0]["env"].values()))

    def test_klucz_ssh_w_pliku_0600_kasowanym_po_uzyciu(self) -> None:
        stan: dict[str, Any] = {}

        async def uruchamiacz(argv, stdin, env, timeout_s):
            sciezka = argv[argv.index("-i") + 1]
            stan["sciezka"] = sciezka
            stan["tryb"] = stat.S_IMODE(os.stat(sciezka).st_mode)
            stan["katalog_tryb"] = stat.S_IMODE(os.stat(os.path.dirname(sciezka)).st_mode)
            stan["tresc"] = Path(sciezka).read_text()
            stan["argv"], stan["env"] = argv, env
            return 255, b"", b"Permission denied: " + KLUCZ_SSH.encode(), False

        scope = {"host": "h.example", "user": "admin", "port": 22, "auth": "key"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): odczyt("computer_tunnel", "k", {"privateKey": KLUCZ_SSH}, scope)},
                                   uruchamiacz)  # fmt: skip
        wynik = asyncio.run(broker.wykonaj("computer_tunnel", "k", lambda z: argv_ssh_komputera("ssh", z, ["true"]),
                                           cel="credential.check", actor="a"))  # fmt: skip
        self.assertEqual((stan["tryb"], stan["katalog_tryb"], stan["tresc"]), (0o600, 0o700, KLUCZ_SSH))
        self.assertFalse(os.path.exists(stan["sciezka"]))
        self.assertFalse(os.path.exists(os.path.dirname(stan["sciezka"])))
        self.assertNotIn("PRIVATE KEY", " ".join(stan["argv"]))
        self.assertNotIn("AAAAB3NzaC1yc2EAAAADAQABAAABAQ", wynik.stderr)  # wyjście oczyszczone
        self.assertIn("[ukryto]", wynik.stderr)

    def test_haslo_ssh_przez_askpass_w_pliku_a_nie_w_env(self) -> None:
        stan: dict[str, Any] = {}

        async def uruchamiacz(argv, stdin, env, timeout_s):
            askpass = env["SSH_ASKPASS"]
            stan["askpass_tryb"] = stat.S_IMODE(os.stat(askpass).st_mode)
            stan["haslo_tryb"] = stat.S_IMODE(os.stat(os.path.join(os.path.dirname(askpass), "haslo")).st_mode)
            stan["haslo"] = Path(os.path.dirname(askpass), "haslo").read_text()
            stan["env"], stan["sciezka"] = env, askpass
            return 0, b"", b"", False

        scope = {"host": "h.example", "user": "admin", "port": 2222, "auth": "password"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): odczyt("computer_tunnel", "k", {"password": HASLO}, scope)}, uruchamiacz)
        asyncio.run(broker.wykonaj("computer_tunnel", "k", lambda z: argv_ssh_komputera("ssh", z, ["true"]),
                                   cel="exec.computer", actor="a"))  # fmt: skip
        self.assertEqual((stan["askpass_tryb"], stan["haslo_tryb"], stan["haslo"]), (0o700, 0o600, HASLO))
        self.assertNotIn(HASLO, "".join(stan["env"].values()))
        self.assertEqual(stan["env"]["SSH_ASKPASS_REQUIRE"], "force")
        self.assertFalse(os.path.exists(stan["sciezka"]))

    def test_plik_tymczasowy_jest_kasowany_takze_po_bledzie_procesu(self) -> None:
        sciezki: list[str] = []

        async def uruchamiacz(argv, stdin, env, timeout_s):
            sciezki.append(argv[argv.index("-i") + 1])
            raise RuntimeError("awaria uruchomienia")

        scope = {"host": "h.example", "user": "admin", "port": 22, "auth": "key"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): odczyt("computer_tunnel", "k", {"privateKey": KLUCZ_SSH}, scope)},
                                   uruchamiacz)  # fmt: skip
        with self.assertRaises(RuntimeError):
            asyncio.run(broker.wykonaj("computer_tunnel", "k", lambda z: argv_ssh_komputera("ssh", z, ["true"]),
                                       cel="exec.computer", actor="a"))  # fmt: skip
        self.assertFalse(os.path.exists(sciezki[0]))

    def test_oczyszczanie_wyjscia(self) -> None:
        sekrety = wartosci_sekretne({"password": HASLO})
        self.assertEqual(oczysc_wyjscie(f"blad {HASLO} koniec".encode(), sekrety), "blad [ukryto] koniec")
        self.assertEqual(len(oczysc_wyjscie(b"x" * 10_000, [])), 4000)

    def test_argv_ssh_serwera_nie_interpretuje_polecenia_przez_opcje(self) -> None:
        argv = argv_ssh_serwera("ssh", "danaco-nexus", ["sudo", "-n", "true"])
        self.assertEqual(argv[-3:], ["--", "danaco-nexus", "sudo -n true"])  # `--` przed celem: cel nie bywa opcją ssh
        self.assertIn("BatchMode=yes", argv)
        self.assertEqual(argv.count("--"), 1)

    def test_argv_ssh_komputera_ma_myslnik_myslnik_przed_celem_i_wylaczone_proxy(self) -> None:
        for uwierzytelnienie in ("key", "password"):
            with self.subTest(auth=uwierzytelnienie):
                scope = {"host": "h.example", "user": "admin", "port": 2222, "auth": uwierzytelnienie}
                argv, _ = argv_ssh_komputera("ssh", scope, ["uptime", "-p"])
                self.assertEqual(argv[argv.index("-p") + 1 :], ["2222", "--", "admin@h.example", "uptime -p"])
                self.assertIn("ProxyCommand=none", argv)
                self.assertIn("PermitLocalCommand=no", argv)


if __name__ == "__main__":
    unittest.main()
