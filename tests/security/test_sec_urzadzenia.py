# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Odwołanie urządzenia, działania krytyczne, kod rejestracji i limit prób, integralność i powtórzenia oraz podszycie urządzenia, odwołany klucz i limit szybkości."""

import base64
import json
import time
import unittest
import uuid

from danaco_too import auth
from pomocnik import Srodowisko, Urzadzenie, wymagaj_bazy
from starlette.websockets import WebSocketDisconnect
from znane_bledy import znany_blad

LIMIT_ZAMKNIECIA_WS_S = 5.0


def _kody_ok(odpowiedz) -> bool:
    return odpowiedz.status_code in (401, 403)


@wymagaj_bazy
class TestSec03OdwolanieUrzadzenia(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_odwolanie_zamyka_ws_w_5_s_i_odcina_dostep(self) -> None:
        panel, telefon = self.s.urzadzenie("windows"), self.s.urzadzenie("android")
        stary_klucz = telefon.klucz
        with telefon.otworz_ws() as (ws, _):
            start = time.monotonic()
            self.assertEqual(panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj").status_code, 200)
            with self.assertRaises(WebSocketDisconnect) as kontekst:
                for _ in range(50):
                    ws.receive_json()
            czas_s = time.monotonic() - start
            self.assertEqual(kontekst.exception.code, 4403)
            self.assertLessEqual(czas_s, LIMIT_ZAMKNIECIA_WS_S, f"zamknięcie WS po {czas_s:.2f} s")
        self.assertEqual(kontekst.exception.code, 4403)
        self.assertLessEqual(czas_s, LIMIT_ZAMKNIECIA_WS_S, f"zamknięcie WS po {czas_s:.2f} s")
        # kolejne żądania: 403 E_DEVICE_REVOKED, także na trasach tylko do odczytu i na SSE
        for sciezka in ("/api/urzadzenia", "/api/stan", "/api/rozmowy", "/api/zdarzenia?tryb=odczyt"):
            with self.subTest(sciezka=sciezka):
                odpowiedz = telefon.get(sciezka)
                self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_DEVICE_REVOKED"))
        # klucz nieważny: nowe połączenie WS jest odrzucone, a poprawny podpis starym kluczem nic nie daje
        with self.assertRaises(WebSocketDisconnect), self.s.klient.websocket_connect("/ws") as ws:
            wyzwanie = ws.receive_json()
            ws.send_json(telefon.odpowiedz_na_wyzwanie(wyzwanie))
            for _ in range(5):
                ws.receive_json()
        # odwołanego urządzenia nie da się „odwołać odwołania”: ponowna rejestracja tym samym kluczem wymaga nowego kodu,
        # a stary identyfikator pozostaje odwołany (nowe urządzenie dostaje nowy deviceId)
        bez_kodu = Urzadzenie(self.s, "android", "ten-sam-klucz")
        bez_kodu.klucz = stary_klucz
        self.assertEqual(bez_kodu.zarejestruj("ZLYKOD0000").status_code, 403)
        self.assertEqual(telefon.get("/api/stan").json()["code"], "E_DEVICE_REVOKED")

    def test_odwolane_urzadzenie_nie_wystawi_kodu_ani_nie_zatwierdzi_zadan(self) -> None:
        panel, telefon = self.s.urzadzenie("windows"), self.s.urzadzenie("android")
        zadanie = panel.post("/api/kolejka", {"kind": "test.zadanie", "requiresApproval": True}).json()["id"]
        self.assertEqual(panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj").status_code, 200)
        for metoda, sciezka in (("POST", "/api/urzadzenia/parowanie"), ("POST", f"/api/kolejka/{zadanie}/zatwierdz"),
                                ("POST", "/api/rozmowy")):  # fmt: skip
            with self.subTest(sciezka=sciezka):
                self.assertEqual(telefon.zadanie(metoda, sciezka, {}).status_code, 403)
        self.assertEqual(self.s.baza.sql("SELECT state FROM jobs WHERE id = $1", zadanie, jeden=True)["state"], "pending_approval")

    def test_odwolanie_jest_idempotentne_i_audytowane(self) -> None:
        panel, telefon = self.s.urzadzenie("windows"), self.s.urzadzenie("android")
        pierwsze = panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj")
        drugie = panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj")
        self.assertEqual((pierwsze.status_code, drugie.status_code), (200, 200))
        self.assertEqual(pierwsze.json()["revokedAt"], drugie.json()["revokedAt"], "ponowne odwołanie zmienia znacznik czasu")
        wpisy = self.s.baza.sql("SELECT count(*) FROM audit_log WHERE action = 'device.revoke' AND level = 'change'", wartosc=True)
        self.assertGreaterEqual(wpisy, 2)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM audit_log WHERE action = 'device.revoke' AND level = 'critical'", wartosc=True), 0)

    def test_odwolanie_anuluje_zadania_queued_i_zatwierdzone_przez_odwolane_urzadzenie(self) -> None:
        panel, telefon = self.s.urzadzenie("windows"), self.s.urzadzenie("android")
        zaplanowane = telefon.post("/api/kolejka", {"kind": "test.zadanie", "delaySeconds": 3600}).json()
        self.assertEqual(zaplanowane["state"], "queued")
        oczekujace = telefon.post("/api/kolejka", {"kind": "test.zadanie", "requiresApproval": True}).json()["id"]
        cudze = panel.post("/api/kolejka", {"kind": "test.zadanie", "requiresApproval": True, "delaySeconds": 3600}).json()["id"]
        zatwierdzone_przez_telefon = telefon.post(f"/api/kolejka/{cudze}/zatwierdz")
        self.assertEqual(zatwierdzone_przez_telefon.json()["state"], "queued")
        wlasne_panelu = panel.post("/api/kolejka", {"kind": "test.zadanie", "delaySeconds": 3600}).json()["id"]
        self.assertEqual(panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj").status_code, 200)
        stany = {w["id"]: w["state"] for w in self.s.baza.sql("SELECT id, state FROM jobs")}
        for numer in (zaplanowane["id"], oczekujace, cudze):
            self.assertEqual(stany[numer], "rejected", numer)
        self.assertEqual(stany[wlasne_panelu], "queued", "zadanie innego urządzenia nie może zostać anulowane")
        anulowane = self.s.baza.sql("SELECT decided_by, finished_at FROM jobs WHERE id = $1", zaplanowane["id"], jeden=True)
        self.assertIsNotNone(anulowane["finished_at"])
        self.assertTrue(anulowane["decided_by"].startswith("device:"))

    def test_odwolanie_anuluje_otwarte_szkice_poczty_powiazane_z_zadaniami(self) -> None:
        panel, telefon = self.s.urzadzenie("windows"), self.s.urzadzenie("android")
        wiadomosc = self.s.baza.sql(
            "INSERT INTO mail_messages (account, jmap_id, received_at, label, category, confidence)"
            " VALUES ('test', 'jmap-1', now(), 'info', 'info', 0.9) RETURNING id", jeden=True,
        )["id"]  # fmt: skip
        zadanie = self.s.baza.sql(
            "INSERT INTO jobs (kind, state, created_by, run_at) VALUES ('mail.send', 'queued', $1, now() + interval '1 hour') RETURNING id",
            f"device:{telefon.id}", jeden=True,
        )["id"]  # fmt: skip
        szkic = self.s.baza.sql(
            "INSERT INTO mail_drafts (message_id, account, to_addr, subject, body, category, level, state, job_id)"
            " VALUES ($1, 'test', 'a@example.org', 'Re: x', 'treść', 'info', 2, 'scheduled', $2) RETURNING id",
            wiadomosc, zadanie, jeden=True,
        )["id"]  # fmt: skip
        self.assertEqual(panel.post(f"/api/urzadzenia/{telefon.id}/odwolaj").status_code, 200)
        self.assertEqual(self.s.baza.sql("SELECT state FROM jobs WHERE id = $1", zadanie, jeden=True)["state"], "rejected")
        self.assertEqual(self.s.baza.sql("SELECT state FROM mail_drafts WHERE id = $1", szkic, jeden=True)["state"], "cancelled")


@wymagaj_bazy
class TestSec01ZadaniaSystemoweNieZPoziomuApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_rodzaje_systemowe_sa_odrzucone_z_audytem_a_odswiezenia_dozwolone(self) -> None:
        przed = self.s.baza.sql("SELECT count(*) FROM jobs", wartosc=True)
        zastrzezone = ("exec.server", "exec.computer", "mail.send", "calendar.propose", "sms.send", "phone.dial",
                       "integrations.cleanup", "memory.review", "retention.run", "agents.start", "credential.check",
                       " EXEC.server")  # fmt: skip
        for rodzaj in zastrzezone:
            with self.subTest(rodzaj=rodzaj):
                odpowiedz = self.u.post("/api/kolejka", {"kind": rodzaj, "payload": {"server": "x", "command": ["id"]}})
                self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_FORBIDDEN"), odpowiedz.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM jobs", wartosc=True), przed, "odrzucone zadanie trafiło do kolejki")
        wpis = self.s.baza.sql(
            "SELECT result, params_redacted FROM audit_log WHERE action = 'queue.enqueue' AND result = 'error:E_FORBIDDEN' ORDER BY id DESC LIMIT 1",
            jeden=True,
        )  # fmt: skip
        self.assertEqual(wpis["params_redacted"], {"kind": " EXEC.server"})
        self.assertNotIn("command", json.dumps(wpis["params_redacted"]))
        for rodzaj in ("mail.sync", "calendar.sync"):
            with self.subTest(rodzaj=rodzaj):
                self.assertEqual(self.u.post("/api/kolejka", {"kind": rodzaj}).status_code, 201)

    def test_inne_rodzaje_bez_obslugi_nadal_przechodza(self) -> None:
        for rodzaj in ("wysylka", "x", "powiadom", "test.zadanie"):
            with self.subTest(rodzaj=rodzaj):
                self.assertEqual(self.u.post("/api/kolejka", {"kind": rodzaj}).status_code, 201)


@wymagaj_bazy
class TestSec03UsunieciaTwardeWymagajaPotwierdzenia(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_twarde_usuniecie_bez_potwierdzenia_jest_odrzucone_a_z_poprawnym_przechodzi(self) -> None:
        wpis = self.u.post("/api/pamiec", {"kind": "long_term", "text": "wpis do usunięcia"}).json()["id"]
        bez = self.u.delete(f"/api/pamiec/{wpis}?twarde=1")
        self.assertEqual((bez.status_code, bez.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"), bez.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(wpis), wartosc=True), 1)
        z_potwierdzeniem = self.u.usun_twardo(wpis)
        self.assertEqual(z_potwierdzeniem.status_code, 200, z_potwierdzeniem.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(wpis), wartosc=True), 0)

    def test_potwierdzenie_nie_przenosi_sie_na_inny_wpis_ani_zwykle_usuniecie(self) -> None:
        a = self.u.post("/api/pamiec", {"kind": "long_term", "text": "wpis a"}).json()["id"]
        b = self.u.post("/api/pamiec", {"kind": "long_term", "text": "wpis b"}).json()["id"]
        cudze = {"confirmation": self.u.potwierdzenie("memory.delete_hard", {"id": a, "twarde": True})}
        odpowiedz = self.u.delete(f"/api/pamiec/{b}?twarde=1", dane=cudze)
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(b), wartosc=True), 1)


@wymagaj_bazy
class TestSec05DzialaniaKrytyczne(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.pelne = cls.s.urzadzenie("windows")
        cls.przegladarka = cls.s.urzadzenie("browser")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_przegladarka_nie_wykona_dzialan_krytycznych_ani_zmian_wymagajacych_full(self) -> None:
        cel = self.s.urzadzenie("android")
        zapisana = self.pelne.post("/api/pamiec", {"kind": "long_term", "text": "fakt"}).json()["id"]
        proby = [
            ("POST", f"/api/urzadzenia/{cel.id}/odwolaj", {}),
            ("DELETE", f"/api/pamiec/{zapisana}?twarde=1", None),
            ("POST", "/api/urzadzenia/parowanie", {}),
            ("POST", "/api/kolejka", {"kind": "test.zadanie"}),
            ("PUT", "/api/autonomia/scheduling", {"level": 2}),
            ("POST", "/api/agenci", {"agentType": "rozpoznanie", "task": "x"}),
        ]
        for metoda, sciezka, dane in proby:
            with self.subTest(sciezka=sciezka):
                self.assertEqual(self.przegladarka.zadanie(metoda, sciezka, dane).status_code, 403)
        self.assertIsNone(self.s.baza.sql("SELECT revoked_at FROM devices WHERE id = $1", cel.id, jeden=True)["revoked_at"])
        self.assertIsNotNone(self.pelne.get("/api/pamiec/szukaj?q=fakt").json())
        odmowy = self.s.baza.sql("SELECT action, result FROM audit_log WHERE result LIKE '%E_FORBIDDEN'")
        self.assertGreaterEqual(len(odmowy), len(proby), odmowy)

    def test_samo_polecenie_glosowe_tekstowe_nie_omija_poswiadczenia_poziom_3(self) -> None:
        """Poziom 3 autonomii to działanie krytyczne: do czasu klientów z biometrią każde żądanie jest odrzucane (403)."""
        odpowiedz = self.pelne.put("/api/autonomia/personal_family", {"level": 3})
        self.assertEqual(odpowiedz.status_code, 403)
        zdarzenie = self.s.baza.sql("SELECT result FROM audit_log WHERE action = 'autonomy.update' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertTrue(zdarzenie["result"].startswith("error:"), zdarzenie)


@wymagaj_bazy
class TestSec06KodRejestracji(unittest.TestCase):
    def setUp(self) -> None:
        self.s = Srodowisko(pairing_failures_per_10min=10).start()

    def tearDown(self) -> None:
        self.s.stop()

    def _nowy(self, nazwa: str = "t") -> Urzadzenie:
        return Urzadzenie(self.s, "android", nazwa)

    def test_kod_jednorazowy_przeterminowany_i_cudzy(self) -> None:
        kod = self.s.nowy_kod()
        self.assertEqual(self._nowy("a").zarejestruj(kod).status_code, 201)
        ponowne = self._nowy("b").zarejestruj(kod)
        self.assertEqual((ponowne.status_code, ponowne.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))
        stary = self.s.nowy_kod(wygasa_za_s=-1)
        przeterminowany = self._nowy("c").zarejestruj(stary)
        self.assertEqual((przeterminowany.status_code, przeterminowany.json()["code"]), (403, "E_PAIRING_CODE_EXPIRED"))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM devices", wartosc=True), 1)

    def test_rownolegle_uzycie_tego_samego_kodu_daje_jedno_urzadzenie(self) -> None:
        import concurrent.futures

        kod = self.s.nowy_kod()
        urzadzenia = [self._nowy(f"w{i}") for i in range(8)]
        with concurrent.futures.ThreadPoolExecutor(8) as pula:
            statusy = list(pula.map(lambda u: u.zarejestruj(kod).status_code, urzadzenia))
        self.assertEqual(statusy.count(201), 1, statusy)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM devices", wartosc=True), 1)

    def test_20_prob_zgadywania_uruchamia_limit(self) -> None:
        wyniki = [self._nowy(f"z{i}").zarejestruj(f"ZLY{i:07d}").json().get("code") for i in range(20)]
        self.assertEqual(wyniki[:10], ["E_PAIRING_CODE_INVALID"] * 10)
        self.assertEqual(set(wyniki[10:]), {"E_RATE_LIMITED"}, wyniki)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM devices", wartosc=True), 0)

    def test_zablokowany_limit_nie_zuzywa_nonce_i_nie_zalewa_audytu(self) -> None:
        for i in range(10):
            self.assertEqual(self._nowy(f"z{i}").zarejestruj(f"ZLY{i:07d}").json()["code"], "E_PAIRING_CODE_INVALID")
        nonce_przed = self.s.baza.sql("SELECT count(*) FROM request_nonces", wartosc=True)
        audyt_przed = self.s.baza.sql("SELECT count(*) FROM audit_log WHERE action = 'device.register'", wartosc=True)
        for i in range(30):
            odpowiedz = self._nowy(f"b{i}").zarejestruj(f"ZLY{i:07d}")
            self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (429, "E_RATE_LIMITED"), odpowiedz.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM request_nonces", wartosc=True), nonce_przed, "zablokowana rejestracja zużywa nonce")
        przyrost = self.s.baza.sql("SELECT count(*) FROM audit_log WHERE action = 'device.register'", wartosc=True) - audyt_przed
        self.assertLessEqual(przyrost, 3, f"{przyrost} wpisów audytu za 30 zablokowanych prób (limit: jeden na sekundę)")

    @znany_blad("BLAD-C6-01", "Limit nieudanych kodów jest globalny: 10 złych prób anonimowego klienta blokuje na 10 min rejestrację "
                              "także z poprawnym kodem (DoS rejestracji).")  # fmt: skip
    def test_atak_zgadywaniem_nie_blokuje_poprawnej_rejestracji(self) -> None:
        for i in range(12):
            self._nowy(f"z{i}").zarejestruj(f"ZLY{i:07d}")
        prawdziwy = self._nowy("prawowity").zarejestruj(self.s.nowy_kod())
        self.assertEqual(prawdziwy.status_code, 201, prawdziwy.text)

    def test_kod_ma_wystarczajaca_entropie_i_w_bazie_jest_tylko_skrot(self) -> None:
        kody = {auth.nowy_kod_rejestracji() for _ in range(2000)}
        self.assertEqual(len(kody), 2000)
        self.assertTrue(all(len(k) == auth.DLUGOSC_KODU and set(k) <= set(auth.ALFABET_KODU) for k in kody))
        kod = self.s.nowy_kod()
        przechowywane = self.s.baza.sql("SELECT code_hash FROM pairing_codes", jeden=True)["code_hash"]
        self.assertNotIn(kod.encode(), bytes(przechowywane))


@wymagaj_bazy
class TestSec07IntegralnoscIPowtorzenia(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()
        cls.inny = cls.s.urzadzenie("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_zmiana_dowolnego_skladnika_podpisu_jest_odrzucona(self) -> None:
        cialo = json.dumps({"kind": "test.zadanie"}, separators=(",", ":")).encode()
        czas = auth.czas_unix()
        nonce = auth.nowy_nonce()
        h = self.u.klucz.naglowki("POST", "/api/kolejka", cialo, self.u.id, czas, nonce)
        warianty = {
            "cialo": ("POST", "/api/kolejka", cialo + b" ", h),
            "metoda": ("PUT", "/api/kolejka", cialo, h),
            "sciezka": ("POST", "/api/kolejka/", cialo, h),
            "zapytanie": ("POST", "/api/kolejka?x=1", cialo, h),
            "czas": ("POST", "/api/kolejka", cialo, {**h, "X-Too-Timestamp": str(czas + 1)}),
            "nonce": ("POST", "/api/kolejka", cialo, {**h, "X-Too-Nonce": auth.nowy_nonce()}),
            "urzadzenie": ("POST", "/api/kolejka", cialo, {**h, "X-Too-Device": self.inny.id}),
        }
        zadan_przed = self.s.baza.sql("SELECT count(*) FROM jobs", wartosc=True)
        for nazwa, (metoda, sciezka, tresc, naglowki) in warianty.items():
            with self.subTest(zmiana=nazwa):
                odpowiedz = self.s.klient.request(metoda, sciezka, content=tresc, follow_redirects=False,
                                                  headers={**naglowki, "content-type": "application/json"})  # fmt: skip
                self.assertIn(odpowiedz.status_code, (307, 401, 404, 405), odpowiedz.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM jobs", wartosc=True), zadan_przed, "zmienione żądanie utworzyło zadanie")

    def test_powtorzenie_zadania_to_replay_409(self) -> None:
        nonce = auth.nowy_nonce()
        pierwsze = self.u.post("/api/kolejka", {"kind": "test.zadanie"}, nonce=nonce)
        drugie = self.u.post("/api/kolejka", {"kind": "test.zadanie"}, nonce=nonce)
        self.assertEqual((pierwsze.status_code, drugie.status_code, drugie.json()["code"]), (201, 409, "E_REPLAY"))
        # ten sam nonce innego urządzenia jest niezależny, a kradzież nagłówków nie pozwala zmienić ciała
        self.assertEqual(self.inny.get("/api/stan", nonce=nonce).status_code, 200)

    def test_powtorzony_podpis_zarejestrowany_przed_oknem_czasu_jest_odrzucony(self) -> None:
        for przesuniecie in (-121, 121, -3600, 86400):
            with self.subTest(przesuniecie=przesuniecie):
                self.assertEqual(self.u.get("/api/stan", czas=auth.czas_unix() + przesuniecie).status_code, 401)

    def test_powtorzenie_id_koperty_polecenia_nie_uruchamia_drugiej_tury(self) -> None:
        rozmowa = self.u.post("/api/rozmowy", {"title": "idempotencja"}).json()["conversationId"]
        koperta = {"type": "chat.message", "id": str(uuid.uuid4()), "sessionId": "system", "status": "pending",
                   "timestamp": "2026-10-14T00:00:00.000Z", "payload": {"conversationId": rozmowa, "text": "raz"}}  # fmt: skip
        pierwsza = self.u.post("/api/polecenia", koperta).json()
        druga = self.u.post("/api/polecenia", koperta).json()
        self.assertEqual((pierwsza["duplicate"], druga["duplicate"]), (False, True))
        self.assertEqual(pierwsza["messageId"], druga["messageId"])
        self.s.uslugi.conversations and self.s.w_petli(self.s.uslugi.conversations.wait_idle)
        uzytkownika = self.s.baza.sql("SELECT count(*) FROM messages WHERE conversation_id = $1 AND role = 'user'",
                                      uuid.UUID(rozmowa), wartosc=True)  # fmt: skip
        self.assertEqual(uzytkownika, 1)

    def test_zmieniona_koperta_niezgodna_z_kontraktem_jest_odrzucona(self) -> None:
        zle = [
            {"type": "chat.message"},
            {"type": "device.revoke", "id": str(uuid.uuid4()), "sessionId": "s", "status": "pending",
             "timestamp": "2026-10-14T00:00:00.000Z", "payload": {"deviceId": self.inny.id}},
        ]
        for koperta in zle:
            with self.subTest(typ=koperta["type"]):
                self.assertEqual(self.u.post("/api/polecenia", koperta).status_code, 400)
        self.assertIsNone(self.s.baza.sql("SELECT revoked_at FROM devices WHERE id = $1", self.inny.id, jeden=True)["revoked_at"])

    @znany_blad("BLAD-C6-08", "POST /api/polecenia przyjmuje kopertę z id, które nie jest UUID (np. „nie-uuid”, megabajtowy napis) i ze znacznikiem czasu, "
                              "który nie jest RFC 3339 — Envelope.from_dict nie sprawdza formatów, a id trafia jako klucz idempotencji do bazy.")  # fmt: skip
    def test_koperta_z_id_nie_uuid_i_zlym_czasem_jest_odrzucona(self) -> None:
        rozmowa = self.u.post("/api/rozmowy", {}).json()["conversationId"]
        koperta = {"type": "chat.message", "id": "nie-uuid", "sessionId": "s", "status": "pending", "timestamp": "dzis",
                   "payload": {"conversationId": rozmowa, "text": "x"}}  # fmt: skip
        self.assertEqual(self.u.post("/api/polecenia", koperta).status_code, 400)


@wymagaj_bazy
class TestPodszycieIFuzzing(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()
        cls.ofiara = cls.s.urzadzenie("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_podszycie_urzadzenia_cudzym_kluczem_lub_nieznanym_id(self) -> None:
        obcy = auth.KluczUrzadzenia()
        proby = {
            "id ofiary, klucz atakującego": {"device_id": self.ofiara.id, "podpisz_kluczem": self.u.klucz},
            "id ofiary, klucz obcy": {"device_id": self.ofiara.id, "podpisz_kluczem": obcy},
            "nieznane id": {"device_id": str(uuid.uuid4()), "podpisz_kluczem": obcy},
            "id nie-uuid": {"device_id": "../../etc/passwd", "podpisz_kluczem": obcy},
            "id puste": {"device_id": "", "podpisz_kluczem": obcy},
            "id z SQL": {"device_id": "' OR '1'='1", "podpisz_kluczem": obcy},
        }
        for nazwa, argumenty in proby.items():
            with self.subTest(proba=nazwa):
                odpowiedz = self.u.get("/api/urzadzenia", **argumenty)
                self.assertEqual(odpowiedz.status_code, 401, odpowiedz.text)

    def test_podpisy_zdegenerowane_sa_odrzucane(self) -> None:
        cele = {
            "pusty": "",
            "zera": base64.b64encode(bytes(64)).decode(),
            "za krótki": base64.b64encode(bytes(10)).decode(),
            "nie base64": "@@@@",
            "ogromny": "A" * 100_000,
        }
        for nazwa, podpis in cele.items():
            with self.subTest(podpis=nazwa):
                h = self.u.klucz.naglowki("GET", "/api/stan", b"", self.u.id)
                h["X-Too-Signature"] = podpis
                try:
                    odpowiedz = self.s.klient.get("/api/stan", headers=h)
                except Exception as wyjatek:  # noqa: BLE001 - serwer może uciąć nagłówek, ale nie wolno się wywrócić
                    self.fail(f"wyjątek zamiast odpowiedzi: {wyjatek!r}")
                self.assertIn(odpowiedz.status_code, (400, 401, 431), odpowiedz.text)

    def test_wejscia_zlosliwe_nigdy_nie_daja_500(self) -> None:
        sciezki = ["/api/rozmowy/' OR 1=1--/wiadomosci", "/api/rozmowy/../../etc/passwd/wiadomosci",
                   "/api/pamiec/%00", "/api/kolejka/9999999999/zatwierdz", "/api/kolejka/-1/odrzuc",
                   "/api/audyt?limit=-5&przed=abc", "/api/pamiec/szukaj?q=" + "A" * 50_000,
                   "/api/pamiec/szukaj?q=%27%3B%20DROP%20TABLE%20memory%3B--&maxDistance=nan",
                   "/api/decyzje?stan=%00", "/api/zdarzenia?tryb=odczyt&last_event_id=9999999999999999999999"]  # fmt: skip
        for sciezka in sciezki:
            for metoda in ("GET", "POST", "DELETE"):
                with self.subTest(metoda=metoda, sciezka=sciezka[:60]):
                    odpowiedz = self.u.zadanie(metoda, sciezka, {} if metoda == "POST" else None)
                    self.assertLess(odpowiedz.status_code, 500, odpowiedz.text[:200])

    def test_ciala_zlosliwe_nie_daja_500(self) -> None:
        zle = [b"{", b"[]", b"null", b'"x"', b"\xff\xfe\x00", b"{" * 5000, b'{"text": "' + b"a" * 3_000_000 + b'"}',
               json.dumps({"text": {"a": ["b"] * 10}}).encode()]  # fmt: skip
        rozmowa = self.u.post("/api/rozmowy", {}).json()["conversationId"]
        for cialo in zle:
            with self.subTest(dlugosc=len(cialo), poczatek=cialo[:10]):
                for sciezka in (f"/api/rozmowy/{rozmowa}/wiadomosci", "/api/pamiec", "/api/kolejka", "/api/polecenia"):
                    odpowiedz = self.u.post(sciezka, cialo=cialo)
                    self.assertLess(odpowiedz.status_code, 500, f"{sciezka}: {odpowiedz.text[:200]}")

    @znany_blad("BLAD-C6-09", "Niesparowany surogat w JSON („\\ud800”) w polu text żądań POST /api/pamiec, /api/rozmowy/{id}/wiadomosci i /api/kolejka "
                              "kończy się wyjątkiem asyncpg DataError/UnicodeEncodeError i odpowiedzią 500 zamiast 400.")  # fmt: skip
    def test_niesparowany_surogat_w_tekscie_daje_400_a_nie_500(self) -> None:
        rozmowa = self.u.post("/api/rozmowy", {}).json()["conversationId"]
        cialo_pamieci = b'{"kind": "long_term", "text": "\\ud800"}'
        cele = {f"/api/rozmowy/{rozmowa}/wiadomosci": b'{"text": "\\ud800", "clientId": "x"}', "/api/pamiec": cialo_pamieci,
                "/api/kolejka": b'{"kind": "test.zadanie", "title": "\\ud800"}'}  # fmt: skip
        niepoprawne = []
        for sciezka, cialo in cele.items():
            try:
                kod = self.u.post(sciezka, cialo=cialo).status_code
            except Exception as wyjatek:  # noqa: BLE001 - wyjątek serwera = 500
                kod = f"wyjątek {type(wyjatek).__name__}"
            if kod != 400:
                niepoprawne.append(f"{sciezka}: {kod}")
        self.assertEqual(niepoprawne, [])

    @znany_blad("BLAD-C6-10", "Identyfikator zadania poza zakresem int64 (POST /api/kolejka/99999999999999999999/zatwierdz) kończy się "
                              "OverflowError z asyncpg i odpowiedzią 500 zamiast 404/400.")  # fmt: skip
    def test_id_zadania_poza_zakresem_int64_daje_404_a_nie_500(self) -> None:
        for akcja in ("zatwierdz", "odrzuc"):
            with self.subTest(akcja=akcja):
                try:
                    kod = self.u.post(f"/api/kolejka/99999999999999999999/{akcja}").status_code
                except Exception as wyjatek:  # noqa: BLE001
                    self.fail(f"wyjątek serwera: {type(wyjatek).__name__}")
                self.assertIn(kod, (400, 404))

    def test_odpowiedzi_bledow_nie_ujawniaja_wnetrza(self) -> None:
        odpowiedzi = [self.s.klient.get("/api/stan"), self.s.klient.get("/api/nie-ma"), self.u.get("/api/rozmowy/nie-uuid/wiadomosci"),
                      self.u.post("/api/pamiec", cialo=b"{")]  # fmt: skip
        for odpowiedz in odpowiedzi:
            tekst = odpowiedz.text
            for zakazane in ("Traceback", "asyncpg", "File \"", "/danaco", "psycopg", "SELECT ", "postgres"):
                self.assertNotIn(zakazane, tekst, f"{odpowiedz.url}: {tekst[:200]}")

    @znany_blad("BLAD-C6-02", "Brak limitu szybkości dla nieudanych uwierzytelnień i dla tras z podpisem: każde żądanie z błędnym "
                              "podpisem kosztuje zapytanie do bazy; 300 żądań z rzędu nigdy nie dostaje E_RATE_LIMITED.")  # fmt: skip
    def test_zalew_blednych_podpisow_uruchamia_limit_szybkosci(self) -> None:
        obcy = auth.KluczUrzadzenia()
        kody = {self.u.get("/api/stan", podpisz_kluczem=obcy).status_code for _ in range(300)}
        self.assertIn(429, kody)

    def test_zalew_blednych_podpisow_nie_zalewa_dziennika_audytowego(self) -> None:
        przed = self.s.baza.sql("SELECT count(*) FROM audit_log", wartosc=True)
        obcy = auth.KluczUrzadzenia()
        for _ in range(150):
            self.u.get("/api/stan", podpisz_kluczem=obcy)
        po = self.s.baza.sql("SELECT count(*) FROM audit_log", wartosc=True)
        self.assertLess(po - przed, 30, f"{po - przed} wpisów audytu po 150 błędnych podpisach")


@wymagaj_bazy
class TestWsPodszycie(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()
        cls.ofiara = cls.s.urzadzenie("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_ws_odrzuca_podszycie_i_odpowiedz_na_cudze_wyzwanie(self) -> None:
        obcy = auth.KluczUrzadzenia()
        warianty = {"cudzy klucz": {"device_id": self.ofiara.id, "klucz": self.u.klucz},
                    "obcy klucz": {"device_id": self.ofiara.id, "klucz": obcy},
                    "nieznane id": {"device_id": str(uuid.uuid4()), "klucz": obcy}}  # fmt: skip
        for nazwa, argumenty in warianty.items():
            with self.subTest(wariant=nazwa), self.assertRaises(WebSocketDisconnect), self.s.klient.websocket_connect("/ws") as ws:
                wyzwanie = ws.receive_json()
                ws.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie, **argumenty))
                for _ in range(5):
                    ws.receive_json()

    def test_wyzwanie_ws_nie_jest_wazne_dla_innego_polaczenia(self) -> None:
        with self.s.klient.websocket_connect("/ws") as pierwsze:
            wyzwanie_a = pierwsze.receive_json()
            with self.s.klient.websocket_connect("/ws") as drugie:
                drugie.receive_json()
                drugie.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie_a))  # odpowiedź na wyzwanie z innego gniazda
                with self.assertRaises(WebSocketDisconnect):
                    for _ in range(5):
                        drugie.receive_json()


if __name__ == "__main__":
    unittest.main()
