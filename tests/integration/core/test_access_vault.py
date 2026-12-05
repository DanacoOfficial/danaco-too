# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Moduł „Dostępy” na prawdziwej bazie: API (lista, dodanie z potwierdzeniem, odwołanie, sprawdzenie), szyfrowanie w bazie,
audyt bez wartości, broker, adapter poczty z sejfu, adapter wykonawczy — z atrapami JMAP i SSH."""

import base64
import tempfile
import unittest
import uuid
from pathlib import Path
from typing import Any

import httpx
from danaco_too import access_vault
from danaco_too.executor import Wykonawca
from danaco_too.integrations.wiring import zbuduj_integracje
from helpers import Srodowisko, wymagaj_bazy

HASLO_SUDO = "sudo-Haslo-Testowe-9876"
HASLO_POCZTY = "poczta-Haslo-Aplikacji-5555"
HASLO_SSH = "ssh-Haslo-Testowe-4242"


class AtrapaProcesow:
    """Zastępuje uruchamianie procesów: zapisuje wywołania i odpowiada wg reguł (bez prawdziwego ssh)."""

    def __init__(self) -> None:
        self.wywolania: list[dict[str, Any]] = []
        self.odpowiedzi: list[tuple[int, bytes, bytes, bool]] = []

    async def __call__(self, argv, stdin, env, timeout_s):
        self.wywolania.append({"argv": list(argv), "stdin": stdin, "env": dict(env)})
        return self.odpowiedzi.pop(0) if self.odpowiedzi else (0, b"", b"", False)


def atrapa_jmap(haslo: str, uzytkownik: str = "dnaharnowicz", widziane: list[str] | None = None) -> httpx.MockTransport:
    def obsluga(zadanie: httpx.Request) -> httpx.Response:
        naglowek = zadanie.headers.get("authorization", "")
        if widziane is not None:
            widziane.append(naglowek)
        if naglowek != "Basic " + base64.b64encode(f"{uzytkownik}:{haslo}".encode()).decode():
            return httpx.Response(401, json={"type": "unauthorized"})
        return httpx.Response(200, json={"primaryAccounts": {"urn:ietf:params:jmap:mail": "a1"}, "apiUrl": "http://x/api"})

    return httpx.MockTransport(obsluga)


@wymagaj_bazy
class TestDostepyApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.katalog = tempfile.TemporaryDirectory()
        cls.plik_klucza = Path(cls.katalog.name) / "access_vault.key"
        cls.plik_klucza.write_text(access_vault.nowy_klucz_b64() + "\n", encoding="ascii")
        cls.s = Srodowisko(credentials_key_file=str(cls.plik_klucza)).start(model_mode="off")
        cls.u = cls.s.urzadzenie("android")
        cls.atrapa = AtrapaProcesow()
        cls.s.uslugi.broker.uruchamiacz = cls.atrapa

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls.katalog.cleanup()

    def setUp(self) -> None:
        self.s.baza.sql("DELETE FROM credentials")
        self.atrapa.wywolania.clear()
        self.atrapa.odpowiedzi.clear()
        self.s.uslugi.sprawdzacz.jmap_transport = None

    # --- narzędzia ---------------------------------------------------------------------------------------------

    def dodaj(self, rodzaj: str, nazwa: str, secret: dict[str, Any], u=None, potwierdz: bool = True, **nadpisania: Any):
        u = u or self.u
        cialo: dict[str, Any] = {"kind": rodzaj, "name": nazwa, "secret": secret, **nadpisania}
        if potwierdz:
            cialo["confirmation"] = u.klucz.potwierdzenie(u.id, "access.add", cialo)
        return u.post("/api/credentials", cialo)

    def dodaj_sudo(self, nazwa: str = "danaco-nexus", haslo: str = HASLO_SUDO) -> dict[str, Any]:
        odpowiedz = self.dodaj("server_sudo", nazwa, {"password": haslo})
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        return odpowiedz.json()

    def wpisy_audytu(self) -> list[dict[str, Any]]:
        return self.s.baza.sql(
            "SELECT action, level, result, params_redacted::text AS p FROM audit_log"
            " WHERE action LIKE 'access.%' OR action = 'credential.use' ORDER BY id"
        )

    # --- lista i dodanie ---------------------------------------------------------------------------------------

    def test_pusta_lista_to_200(self) -> None:
        odpowiedz = self.u.get("/api/credentials")
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()), (200, {"items": []}))

    def test_dodanie_bez_potwierdzenia_jest_odrzucone(self) -> None:
        odpowiedz = self.dodaj("server_sudo", "danaco-nexus", {"password": HASLO_SUDO}, potwierdz=False)
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM credentials", wartosc=True), 0)
        self.assertIn("error:E_CONFIRMATION_REQUIRED", [w["result"] for w in self.wpisy_audytu()])
        self.assertNotIn(HASLO_SUDO, odpowiedz.text)

    def test_potwierdzenie_z_innego_ciala_jest_odrzucone(self) -> None:
        cialo = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": HASLO_SUDO}}
        cialo["confirmation"] = self.u.klucz.potwierdzenie(self.u.id, "access.add", {**cialo, "name": "inny"})
        odpowiedz = self.u.post("/api/credentials", cialo)
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))

    def test_dodanie_z_potwierdzeniem_zapisuje_zaszyfrowane_i_nie_zwraca_wartosci(self) -> None:
        odpowiedz = self.dodaj("server_sudo", "danaco-nexus", {"password": HASLO_SUDO})
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        opis = odpowiedz.json()
        self.assertEqual((opis["kind"], opis["name"], opis["state"], opis["scope"]), ("server_sudo", "danaco-nexus", "active", {"server": "danaco-nexus"}))
        self.assertNotIn(HASLO_SUDO, odpowiedz.text)
        wiersz = self.s.baza.sql("SELECT encrypted_payload, scope::text AS scope FROM credentials WHERE id = $1", uuid.UUID(opis["id"]), jeden=True)
        self.assertNotIn(HASLO_SUDO.encode(), bytes(wiersz["encrypted_payload"]))
        self.assertNotIn(HASLO_SUDO, wiersz["scope"])
        lista = self.u.get("/api/credentials")
        self.assertNotIn(HASLO_SUDO, lista.text)
        self.assertEqual([x["id"] for x in lista.json()["items"]], [opis["id"]])

    def test_audyt_ma_krytyczne_dodanie_bez_wartosci(self) -> None:
        opis = self.dodaj_sudo()
        # dziennik audytu jest tylko do dopisywania i wspólny dla testów klasy — wybieramy wpis tego dodania po id dostępu
        dodanie = [w for w in self.wpisy_audytu() if w["action"] == "access.add" and opis["id"] in (w["p"] or "")]
        self.assertEqual([(w["level"], w["result"]) for w in dodanie], [("critical", "ok")])
        self.assertIn('"confirmMethod": "biometric"', dodanie[0]["p"])
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM audit_log WHERE params_redacted::text LIKE '%' || $1 || '%'", HASLO_SUDO, wartosc=True), 0)

    def test_duplikat_aktywnego_dostepu_to_konflikt(self) -> None:
        self.dodaj_sudo()
        odpowiedz = self.dodaj("server_sudo", "danaco-nexus", {"password": "inne-haslo-1"})
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (409, "E_CONFLICT"))

    def test_zle_dane_nie_ujawniaja_wartosci(self) -> None:
        odpowiedz = self.dodaj("computer_tunnel", "komputer", {"host": "-oProxyCommand=" + HASLO_SSH, "user": "admin", "password": HASLO_SSH})
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (400, "E_BAD_REQUEST"))
        self.assertNotIn(HASLO_SSH, odpowiedz.text)
        nieznany = self.dodaj("sejf_czegos", "x", {"password": HASLO_SSH})
        self.assertEqual(nieznany.status_code, 400)

    def test_przegladarka_nie_ma_dostepu_do_modulu(self) -> None:
        przegladarka = self.s.urzadzenie("browser")
        self.assertEqual(przegladarka.get("/api/credentials").status_code, 403)
        self.assertEqual(self.dodaj("server_sudo", "x", {"password": HASLO_SUDO}, u=przegladarka).status_code, 403)
        self.assertEqual(przegladarka.delete(f"/api/credentials/{uuid.uuid4()}").status_code, 403)

    # --- odwołanie ---------------------------------------------------------------------------------------------

    def test_odwolanie_jest_natychmiastowe_i_nieodwracalne(self) -> None:
        opis = self.dodaj_sudo()
        odpowiedz = self.u.delete(f"/api/credentials/{opis['id']}")
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["state"]), (200, "revoked"))
        wiersz = self.s.baza.sql("SELECT revoked_at, encrypted_payload FROM credentials WHERE id = $1", uuid.UUID(opis["id"]), jeden=True)
        self.assertIsNotNone(wiersz["revoked_at"])
        self.assertEqual(bytes(wiersz["encrypted_payload"]), b"")
        sprawdzenie = self.u.post(f"/api/credentials/{opis['id']}/verify")
        self.assertEqual((sprawdzenie.status_code, sprawdzenie.json()["code"]), (409, "E_CREDENTIAL_REVOKED"))
        self.assertEqual(self._kod_wydania(), "E_CREDENTIAL_REVOKED")
        ponowne = self.u.delete(f"/api/credentials/{opis['id']}")  # idempotentne
        self.assertEqual((ponowne.status_code, ponowne.json()["state"]), (200, "revoked"))
        self.assertEqual(self.u.delete(f"/api/credentials/{uuid.uuid4()}").status_code, 404)
        self.assertEqual(self.u.delete("/api/credentials/nie-uuid").status_code, 404)

    def _kod_wydania(self) -> str:
        async def praca() -> str:
            try:
                await self.s.uslugi.broker.wydaj("server_sudo", "danaco-nexus", cel="exec.server", actor="system:test")
            except Exception as blad:  # noqa: BLE001
                return getattr(blad, "code", type(blad).__name__)
            return "wydano"

        return self.s.w_petli(praca)

    def test_po_odwolaniu_mozna_dodac_te_sama_nazwe_ponownie(self) -> None:
        opis = self.dodaj_sudo()
        self.u.delete(f"/api/credentials/{opis['id']}")
        self.dodaj_sudo(haslo="nowe-haslo-sudo-2")
        stany = sorted(x["state"] for x in self.u.get("/api/credentials").json()["items"])
        self.assertEqual(stany, ["active", "revoked"])

    # --- sprawdzanie -------------------------------------------------------------------------------------------

    def test_sprawdzenie_sudo_przez_ssh_z_haslem_z_sejfu(self) -> None:
        opis = self.dodaj_sudo()
        self.atrapa.odpowiedzi += [(1, b"", b"sudo: a password is required", False), (0, b"", b"", False)]
        odpowiedz = self.u.post(f"/api/credentials/{opis['id']}/verify")
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        self.assertEqual((odpowiedz.json()["ok"], odpowiedz.json()["mode"]), (True, "sudo_password"))
        pierwsze, drugie = self.atrapa.wywolania
        self.assertEqual(pierwsze["argv"][-3:], ["--", "danaco-nexus", "sudo -n true"])  # `--` przed celem
        self.assertEqual(pierwsze["argv"][0], "ssh")
        self.assertIsNone(pierwsze["stdin"])
        self.assertEqual(drugie["stdin"], (HASLO_SUDO + "\n").encode())
        self.assertNotIn(HASLO_SUDO, " ".join(drugie["argv"]) + "".join(drugie["env"].values()))
        self.assertIsNotNone(self.s.baza.sql("SELECT last_used_at FROM credentials WHERE id = $1", uuid.UUID(opis["id"]), jeden=True)["last_used_at"])
        self.assertEqual(self.u.get("/api/credentials").json()["items"][0]["lastUsedAt"][-1], "Z")

    def test_sprawdzenie_sudo_bez_hasla_i_bledy(self) -> None:
        opis = self.dodaj_sudo()
        self.atrapa.odpowiedzi += [(0, b"", b"", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{opis['id']}/verify").json()["mode"], "sudo_nopasswd")
        self.atrapa.odpowiedzi += [(255, b"", b"ssh: connect refused", False)]
        wynik = self.u.post(f"/api/credentials/{opis['id']}/verify").json()
        self.assertEqual((wynik["ok"], wynik["reason"], wynik["mode"]), (False, "ssh_failed", "failed"))
        self.atrapa.odpowiedzi += [(1, b"", b"", False), (1, b"", b"Sorry, try again.", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{opis['id']}/verify").json()["reason"], "sudo_failed")
        self.atrapa.odpowiedzi += [(124, b"", b"", True)]
        self.assertEqual(self.u.post(f"/api/credentials/{opis['id']}/verify").json()["reason"], "timeout")

    def test_sprawdzenie_tunelu_z_kluczem_przez_plik_tymczasowy(self) -> None:
        naglowek = "-----BEGIN " + "OPENSSH PRIVATE" + " KEY-----"  # złożone, by nie wyglądało jak prawdziwy klucz
        klucz = f"{naglowek}\nAAAAtestowyklucz1234567890\n-----END OPENSSH PRIVATE KEY-----\n"
        odpowiedz = self.dodaj("computer_tunnel", "komputer", {"host": "komputer.example.net", "user": "admin", "privateKey": klucz})
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        self.assertEqual(odpowiedz.json()["scope"], {"host": "komputer.example.net", "user": "admin", "port": 22, "auth": "key"})
        self.assertNotIn("AAAAtestowyklucz", odpowiedz.text)
        id_ = odpowiedz.json()["id"]
        self.assertEqual(self.u.post(f"/api/credentials/{id_}/verify").json()["mode"], "ssh")
        argv = self.atrapa.wywolania[0]["argv"]
        self.assertIn("admin@komputer.example.net", argv)
        self.assertNotIn("PRIVATE KEY", " ".join(argv))
        self.atrapa.odpowiedzi += [(255, b"", b"", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{id_}/verify").json()["reason"], "ssh_failed")

    def test_sprawdzenie_poczty_jmap_dobre_i_zle_haslo(self) -> None:
        opis = self.dodaj("mail_app_password", "dnaharnowicz", {"password": HASLO_POCZTY}).json()
        self.s.uslugi.sprawdzacz.jmap_transport = atrapa_jmap(HASLO_POCZTY)
        dobre = self.u.post(f"/api/credentials/{opis['id']}/verify").json()
        self.assertEqual((dobre["ok"], dobre["mode"]), (True, "jmap"))
        self.s.uslugi.sprawdzacz.jmap_transport = atrapa_jmap("inne-haslo-poczty")
        zle = self.u.post(f"/api/credentials/{opis['id']}/verify").json()
        self.assertEqual((zle["ok"], zle["reason"]), (False, "auth_failed"))
        self.assertNotIn(HASLO_POCZTY, str(zle))

    def test_sprawdzenie_hasla_sesji_i_audyt_sprawdzen(self) -> None:
        opis = self.dodaj("session_password", "danaco-too", {"password": "sesja-Haslo-77777"}).json()
        self.assertEqual(self.u.post(f"/api/credentials/{opis['id']}/verify").json()["mode"], "stored")
        akcje = [(w["action"], w["result"]) for w in self.wpisy_audytu()]
        self.assertIn(("access.check", "ok"), akcje)
        self.assertIn(("credential.use", "ok"), akcje)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM audit_log WHERE params_redacted::text LIKE '%sesja-Haslo%'", wartosc=True), 0)

    def test_sprawdzenie_nieznanego_dostepu(self) -> None:
        self.assertEqual(self.u.post(f"/api/credentials/{uuid.uuid4()}/verify").status_code, 404)

    # --- adapter poczty z sejfu --------------------------------------------------------------------------------

    def test_adapter_poczty_bierze_haslo_z_sejfu_zapas_to_mail_env(self) -> None:
        from dataclasses import replace

        from danaco_too.integrations.settings import wczytaj_ustawienia

        zapas = wczytaj_ustawienia({})
        zapas = replace(zapas, mailboxes=tuple(replace(m, password="z-mail-env") for m in zapas.mailboxes))

        def integracje_z(haslo_atrapy: str):
            return zbuduj_integracje(
                self.s.uslugi.pool, self.s.uslugi.queue, self.s.uslugi.audit, self.s.uslugi.config, ustawienia=zapas,
                broker=self.s.uslugi.broker, jmap_transport=atrapa_jmap(haslo_atrapy),
            )  # fmt: skip

        # nic w sejfie: zapas z ustawień (mail.env) — logowanie działa tylko z hasłem z mail.env
        self.s.w_petli(klient_i_proba_z(integracje_z("z-mail-env")))
        # hasło w sejfie ma pierwszeństwo: serwer akceptuje wyłącznie hasło z sejfu
        self.dodaj("mail_app_password", "dnaharnowicz", {"password": HASLO_POCZTY})
        self.s.w_petli(klient_i_proba_z(integracje_z(HASLO_POCZTY)))

    def test_odwolany_dostep_poczty_nie_wraca_do_mail_env(self) -> None:
        opis = self.dodaj("mail_app_password", "dnaharnowicz", {"password": HASLO_POCZTY}).json()
        self.u.delete(f"/api/credentials/{opis['id']}")
        integracje = zbuduj_integracje(
            self.s.uslugi.pool, self.s.uslugi.queue, self.s.uslugi.audit, self.s.uslugi.config, broker=self.s.uslugi.broker,
            jmap_transport=atrapa_jmap("cokolwiek"),
        )

        async def probuj() -> str:
            try:
                await integracje.mail.fabryka_jmap("dnaharnowicz")
            except Exception as blad:  # noqa: BLE001
                return getattr(blad, "code", type(blad).__name__)
            return "brak błędu"

        self.assertEqual(self.s.w_petli(probuj), "E_CREDENTIAL_REVOKED")

    # --- adapter wykonawczy ------------------------------------------------------------------------------------

    def test_wykonawca_sudo_na_serwerze_przez_broker(self) -> None:
        self.dodaj_sudo()
        wykonawca = Wykonawca(self.s.uslugi.broker, self.s.uslugi.config)

        async def praca():
            return await wykonawca.na_serwerze("danaco-nexus", ["systemctl", "is-active", "danaco-too"], sudo=True)

        wynik = self.s.w_petli(praca)
        self.assertEqual(wynik.kod, 0)
        wywolanie = self.atrapa.wywolania[0]
        self.assertEqual(wywolanie["argv"][-3:], ["--", "danaco-nexus", "sudo -S -p '' systemctl is-active danaco-too"])
        self.assertEqual(wywolanie["stdin"], (HASLO_SUDO + "\n").encode())

    def test_wykonawca_bez_sudo_wymaga_wpisu_w_sejfie_i_poprawnej_nazwy_serwera(self) -> None:
        wykonawca = Wykonawca(self.s.uslugi.broker, self.s.uslugi.config)

        def kod_bledu(serwer: str, sudo: bool) -> str:
            async def praca() -> str:
                try:
                    await wykonawca.na_serwerze(serwer, ["true"], sudo=sudo)
                except Exception as blad:  # noqa: BLE001
                    return getattr(blad, "code", type(blad).__name__)
                return "brak błędu"

            return self.s.w_petli(praca)

        self.assertEqual(kod_bledu("danaco-nexus", False), "E_NOT_FOUND")  # brak wpisu server_sudo także bez sudo
        self.assertEqual(kod_bledu("-oProxyCommand=x", False), "E_BAD_REQUEST")
        self.assertEqual(kod_bledu("-oProxyCommand=x", True), "E_BAD_REQUEST")
        self.assertEqual(self.atrapa.wywolania, [])
        opis = self.dodaj_sudo()
        self.assertEqual(kod_bledu("danaco-nexus", False), "brak błędu")
        self.assertEqual(self.atrapa.wywolania[0]["argv"][-3:], ["--", "danaco-nexus", "true"])
        self.assertIsNone(self.atrapa.wywolania[0]["stdin"])
        self.assertEqual(self.s.w_petli(lambda: self.s.uslugi.sejf.zakres_aktywnego("server_sudo", "danaco-nexus")), {"server": "danaco-nexus"})
        self.u.delete(f"/api/credentials/{opis['id']}")
        self.assertEqual(kod_bledu("danaco-nexus", False), "E_CREDENTIAL_REVOKED")

    def test_wykonawca_bez_dostepu_i_na_komputerze(self) -> None:
        wykonawca = Wykonawca(self.s.uslugi.broker, self.s.uslugi.config)

        async def brak():
            try:
                await wykonawca.na_komputerze("nieistniejacy", ["true"])
            except Exception as blad:  # noqa: BLE001
                return getattr(blad, "code", "?")

        self.assertEqual(self.s.w_petli(brak), "E_NOT_FOUND")
        self.dodaj("computer_tunnel", "komputer", {"host": "h.example", "user": "admin", "password": HASLO_SSH, "port": 2200})

        async def jest():
            return await wykonawca.na_komputerze("komputer", ["uptime"])

        self.assertEqual(self.s.w_petli(jest).kod, 0)
        wywolanie = self.atrapa.wywolania[-1]
        self.assertEqual(wywolanie["env"]["SSH_ASKPASS_REQUIRE"], "force")
        self.assertIn("2200", wywolanie["argv"])
        self.assertNotIn(HASLO_SSH, " ".join(wywolanie["argv"]) + "".join(wywolanie["env"].values()))


def klient_i_proba_z(integracje):
    async def praca() -> None:
        klient = await integracje.mail.fabryka_jmap("dnaharnowicz")
        await klient.sprawdz_logowanie()  # 401 → JmapError, gdyby użyto hasła z mail.env zamiast z sejfu
        await klient.zamknij()

    return praca


@wymagaj_bazy
class TestSejfBezKlucza(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(credentials_key_file="/nieistniejacy/katalog/access_vault.key").start(model_mode="off")
        cls.u = cls.s.urzadzenie("android")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_lista_dziala_a_dodanie_zwraca_503_bez_zapisu(self) -> None:
        self.assertEqual(self.u.get("/api/credentials").status_code, 200)
        cialo = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": HASLO_SUDO}}
        cialo["confirmation"] = self.u.klucz.potwierdzenie(self.u.id, "access.add", cialo)
        odpowiedz = self.u.post("/api/credentials", cialo)
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (503, "E_CREDENTIAL_KEY_UNAVAILABLE"))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM credentials", wartosc=True), 0)
        self.assertNotIn(HASLO_SUDO, odpowiedz.text)


if __name__ == "__main__":
    unittest.main()
