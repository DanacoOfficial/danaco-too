# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”): rejestracja kodem, podpisane żądania, nonce, okno czasu, rotacja klucza, odwołanie."""

import json
import time
import unittest
import uuid
from unittest import mock

from danaco_too import auth, ws
from pomocnik import Srodowisko, wymagaj_bazy
from starlette.websockets import WebSocketDisconnect


@wymagaj_bazy
class TestRejestracja(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_rejestracja_kodem_zwraca_id_poziom_i_wersje_kontraktu(self) -> None:
        u = auth_urzadzenie(self.s, "android")
        odpowiedz = u.zarejestruj(self.s.nowy_kod())
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        dane = odpowiedz.json()
        self.assertEqual((dane["level"], dane["contractVersion"]), ("full", "0.3.0"))
        uuid.UUID(dane["deviceId"])
        wiersz = self.s.baza.sql("SELECT type, level, public_key, revoked_at FROM devices WHERE id = $1", uuid.UUID(dane["deviceId"]), jeden=True)
        self.assertEqual((wiersz["type"], wiersz["level"], wiersz["public_key"]), ("android", "full", u.klucz.publiczny_b64))

    def test_przegladarka_dostaje_poziom_browser(self) -> None:
        self.assertEqual(self.s.urzadzenie("browser").get("/api/urzadzenia").status_code, 200)
        wiersz = self.s.baza.sql("SELECT level FROM devices WHERE type = 'browser' LIMIT 1", jeden=True)
        self.assertEqual(wiersz["level"], "browser")

    def test_kod_jest_jednorazowy(self) -> None:
        kod = self.s.nowy_kod()
        self.assertEqual(auth_urzadzenie(self.s).zarejestruj(kod).status_code, 201)
        drugi = auth_urzadzenie(self.s).zarejestruj(kod)
        self.assertEqual((drugi.status_code, drugi.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))

    def test_nieznany_kod_i_wygasniety_kod(self) -> None:
        nieznany = auth_urzadzenie(self.s).zarejestruj("AAAAAAAAAA")
        self.assertEqual((nieznany.status_code, nieznany.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))
        wygasly = auth_urzadzenie(self.s).zarejestruj(self.s.nowy_kod(wygasa_za_s=-5))
        self.assertEqual((wygasly.status_code, wygasly.json()["code"]), (403, "E_PAIRING_CODE_EXPIRED"))

    def test_kod_w_bazie_jest_tylko_skrotem(self) -> None:
        kod = self.s.nowy_kod()
        auth_urzadzenie(self.s).zarejestruj(kod)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM pairing_codes WHERE code_hash = $1", auth.skrot_kodu(kod), wartosc=True), 1)
        kolumny = {w["column_name"] for w in self.s.baza.sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'pairing_codes'")}
        self.assertNotIn("code", kolumny)

    def test_rejestracja_wymaga_dowodu_posiadania_klucza(self) -> None:
        u = auth_urzadzenie(self.s)
        kod = self.s.nowy_kod()
        dane = {"pairingCode": kod, "deviceName": "x", "deviceType": "android", "publicKey": u.klucz.publiczny_b64}
        cialo = json.dumps(dane, separators=(",", ":")).encode()
        obcy = auth.KluczUrzadzenia()  # ktoś podpisuje cudzym kluczem
        naglowki = obcy.naglowki("POST", "/api/urzadzenia/rejestracja", cialo, auth.REJESTRACJA)
        odpowiedz = self.s.klient.post("/api/urzadzenia/rejestracja", content=cialo, headers={**naglowki, "content-type": "application/json"})
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (401, "E_UNAUTHORIZED"))
        bez_podpisu = self.s.klient.post("/api/urzadzenia/rejestracja", content=cialo, headers={"content-type": "application/json"})
        self.assertEqual(bez_podpisu.status_code, 401)
        # kod nie został zużyty przez nieudane próby
        self.assertEqual(u.zarejestruj(kod).status_code, 201)

    def test_zly_format_klucza_i_pol(self) -> None:
        u = auth_urzadzenie(self.s)
        odpowiedz = u.zarejestruj(self.s.nowy_kod(), publicKey="A" * 44)  # nie jest kluczem Ed25519 o 32 bajtach? 44×'A' = 33 bajty
        self.assertEqual(odpowiedz.status_code, 400)
        brak_pola = self.s.klient.post("/api/urzadzenia/rejestracja", content=b"{}", headers={"content-type": "application/json"})
        self.assertEqual(brak_pola.status_code, 400)
        self.assertIn("pairingCode", brak_pola.json()["message"])

    def test_ten_sam_klucz_nie_moze_miec_dwoch_aktywnych_urzadzen(self) -> None:
        pierwsze = auth_urzadzenie(self.s)
        self.assertEqual(pierwsze.zarejestruj(self.s.nowy_kod()).status_code, 201)
        drugie = auth_urzadzenie(self.s)
        drugie.klucz = pierwsze.klucz
        odpowiedz = drugie.zarejestruj(self.s.nowy_kod())
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (409, "E_CONFLICT"))

    def test_zbyt_wiele_blednych_kodow_blokuje_rejestracje(self) -> None:
        s = Srodowisko(pairing_failures_per_10min=3).start()
        try:
            for _ in range(3):
                self.assertEqual(auth_urzadzenie(s).zarejestruj("BBBBBBBBBB").status_code, 403)
            zablokowana = auth_urzadzenie(s).zarejestruj(s.nowy_kod())
            self.assertEqual((zablokowana.status_code, zablokowana.json()["code"]), (429, "E_RATE_LIMITED"))
        finally:
            s.stop()

    def test_parowanie_kolejnego_urzadzenia_przez_zarejestrowane(self) -> None:
        telefon = self.s.urzadzenie("android")
        odpowiedz = telefon.post("/api/urzadzenia/parowanie")
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        kod = odpowiedz.json()["code"]
        self.assertEqual(len(kod), 10)
        komputer = auth_urzadzenie(self.s, "windows")
        self.assertEqual(komputer.zarejestruj(kod).status_code, 201)
        przegladarka = self.s.urzadzenie("browser")
        self.assertEqual(przegladarka.post("/api/urzadzenia/parowanie").status_code, 403)  # tylko full


@wymagaj_bazy
class TestPodpisaneZadania(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_poprawne_zadanie_przechodzi_i_odswieza_last_seen(self) -> None:
        self.assertEqual(self.u.get("/api/urzadzenia").status_code, 200)
        self.assertIsNotNone(self.s.baza.sql("SELECT last_seen FROM devices WHERE id = $1", uuid.UUID(self.u.id), wartosc=True))

    def test_bez_naglowkow_podpisu(self) -> None:
        odpowiedz = self.s.klient.get("/api/urzadzenia")
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (401, "E_UNAUTHORIZED"))

    def test_zmieniony_cel_cialo_lub_metoda_niszcza_podpis(self) -> None:
        cialo = b'{"title":"a"}'
        naglowki = self.u.klucz.naglowki("POST", "/api/rozmowy", cialo, self.u.id)
        for nazwa, wywolanie in {
            "ciało": lambda: self.s.klient.post("/api/rozmowy", content=b'{"title":"b"}', headers=naglowki),
            "ścieżka": lambda: self.s.klient.post("/api/rozmowy?x=1", content=cialo, headers=naglowki),
            "metoda": lambda: self.s.klient.put("/api/rozmowy", content=cialo, headers=naglowki),
        }.items():
            with self.subTest(zmiana=nazwa):
                odpowiedz = wywolanie()
                self.assertIn(odpowiedz.status_code, (401, 405), odpowiedz.text)

    def test_powtorzony_nonce_to_replay(self) -> None:
        nonce = auth.nowy_nonce()
        self.assertEqual(self.u.get("/api/urzadzenia", nonce=nonce).status_code, 200)
        powtorka = self.u.get("/api/urzadzenia", nonce=nonce)
        self.assertEqual((powtorka.status_code, powtorka.json()["code"]), (409, "E_REPLAY"))

    def test_znacznik_czasu_poza_oknem(self) -> None:
        for przesuniecie in (-300, 300):
            odpowiedz = self.u.get("/api/urzadzenia", czas=int(time.time()) + przesuniecie)
            self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (401, "E_UNAUTHORIZED"), przesuniecie)

    def test_nieznane_urzadzenie_i_cudzy_klucz(self) -> None:
        nieznane = self.u.get("/api/urzadzenia", device_id=str(uuid.uuid4()))
        self.assertEqual(nieznane.status_code, 401)
        cudzy = self.u.get("/api/urzadzenia", podpisz_kluczem=auth.KluczUrzadzenia())
        self.assertEqual(cudzy.status_code, 401)
        zly_id = self.u.get("/api/urzadzenia", device_id="nie-uuid")
        self.assertEqual(zly_id.status_code, 401)

    def test_zly_format_nonce_i_nonce_per_urzadzenie(self) -> None:
        self.assertEqual(self.u.get("/api/urzadzenia", nonce="krotki").status_code, 401)
        drugie = self.s.urzadzenie()
        wspolny = auth.nowy_nonce()
        self.assertEqual(self.u.get("/api/urzadzenia", nonce=wspolny).status_code, 200)
        self.assertEqual(drugie.get("/api/urzadzenia", nonce=wspolny).status_code, 200)  # nonce jest per urządzenie

    def test_nieudane_uwierzytelnienie_zostawia_wpis_audytu_bez_naglowkow(self) -> None:
        self.s.klient.get("/api/urzadzenia", headers={"X-Too-Device": "x", "X-Too-Signature": "TAJNY-PODPIS"})
        wpisy = self.s.baza.sql("SELECT * FROM audit_log WHERE action = 'auth.failed'")
        self.assertGreaterEqual(len(wpisy), 1)
        self.assertNotIn("TAJNY-PODPIS", json.dumps([str(w) for w in wpisy]))


@wymagaj_bazy
class TestKluczeIOdwolanie(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_odswiezenie_klucza_stary_przestaje_dzialac_nowy_dziala(self) -> None:
        u = self.s.urzadzenie()
        stary = u.klucz
        nowy = auth.KluczUrzadzenia()
        dowod = nowy.podpisz(auth.tekst_rotacji(u.id, nowy.publiczny_b64))
        odpowiedz = u.post("/api/urzadzenia/klucz", {"newPublicKey": nowy.publiczny_b64, "proof": dowod})
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        self.assertEqual(odpowiedz.json()["deviceId"], u.id)
        self.assertEqual(u.get("/api/urzadzenia", podpisz_kluczem=stary).status_code, 401)
        u.klucz = nowy
        self.assertEqual(u.get("/api/urzadzenia").status_code, 200)
        self.assertIsNotNone(self.s.baza.sql("SELECT key_rotated_at FROM devices WHERE id = $1", uuid.UUID(u.id), wartosc=True))

    def test_odswiezenie_wymaga_dowodu_posiadania_nowego_klucza(self) -> None:
        u = self.s.urzadzenie()
        nowy = auth.KluczUrzadzenia()
        zly_dowod = auth.KluczUrzadzenia().podpisz(auth.tekst_rotacji(u.id, nowy.publiczny_b64))
        odpowiedz = u.post("/api/urzadzenia/klucz", {"newPublicKey": nowy.publiczny_b64, "proof": zly_dowod})
        self.assertEqual(odpowiedz.status_code, 401)
        ten_sam = u.post("/api/urzadzenia/klucz", {"newPublicKey": u.klucz.publiczny_b64, "proof": u.klucz.podpisz(auth.tekst_rotacji(u.id, u.klucz.publiczny_b64))})
        self.assertEqual(ten_sam.status_code, 400)

    def test_odwolanie_przez_inne_urzadzenie_blokuje_zadania_i_strumienie(self) -> None:
        telefon, komputer = self.s.urzadzenie("android"), self.s.urzadzenie("windows")
        # oczekujące zatwierdzenie utworzone przez odwoływane urządzenie zostaje anulowane
        zadanie = telefon.post("/api/kolejka", {"kind": "test.zadanie", "title": "do zatwierdzenia", "requiresApproval": True})
        self.assertEqual(zadanie.status_code, 201, zadanie.text)
        kod = telefon.post("/api/urzadzenia/parowanie").json()["code"]
        with telefon.otworz_ws() as (ws, _):
            odpowiedz = komputer.post(f"/api/urzadzenia/{telefon.id}/odwolaj")
            self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
            self.assertIsNotNone(odpowiedz.json()["revokedAt"])
            # gniazdo odwołanego urządzenia zostaje zamknięte kodem 4403
            from starlette.websockets import WebSocketDisconnect

            with self.assertRaises(WebSocketDisconnect) as kontekst:
                for _ in range(50):
                    ws.receive_json()
            self.assertEqual(kontekst.exception.code, 4403)
        odrzucone = self.s.baza.sql("SELECT state FROM jobs WHERE id = $1", zadanie.json()["id"], jeden=True)
        self.assertEqual(odrzucone["state"], "rejected")
        zablokowane = telefon.get("/api/urzadzenia")
        self.assertEqual((zablokowane.status_code, zablokowane.json()["code"]), (403, "E_DEVICE_REVOKED"))
        # kod rejestracji utworzony przez odwołane urządzenie przestaje działać
        nowe = auth_urzadzenie(self.s).zarejestruj(kod)
        self.assertEqual(nowe.status_code, 403)
        self.assertEqual(nowe.json()["code"], "E_PAIRING_CODE_EXPIRED")

    def test_przegladarka_nie_odwoluje_urzadzen(self) -> None:
        przegladarka, telefon = self.s.urzadzenie("browser"), self.s.urzadzenie("android")
        self.assertEqual(przegladarka.post(f"/api/urzadzenia/{telefon.id}/odwolaj").status_code, 403)

    def test_odwolanie_nieistniejacego_i_lista_urzadzen(self) -> None:
        u = self.s.urzadzenie()
        self.assertEqual(u.post(f"/api/urzadzenia/{uuid.uuid4()}/odwolaj").status_code, 404)
        self.assertEqual(u.post("/api/urzadzenia/nie-uuid/odwolaj").status_code, 404)
        elementy = u.get("/api/urzadzenia").json()["items"]
        self.assertTrue(any(e["deviceId"] == u.id for e in elementy))
        for element in elementy:
            self.assertNotIn("publicKey", element)

    def test_wszystko_zostawia_wpisy_audytu_bez_tresci(self) -> None:
        akcje = {w["action"] for w in self.s.baza.sql("SELECT DISTINCT action FROM audit_log")}
        self.assertTrue({"device.register", "device.key_rotate"} <= akcje, akcje)
        for wiersz in self.s.baza.sql("SELECT params_redacted::text AS p FROM audit_log WHERE params_redacted IS NOT NULL"):
            self.assertNotIn("publicKey", wiersz["p"])
        self.assertIsNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True))


@wymagaj_bazy
class TestOdwolanieZamykaStrumienie(unittest.TestCase):
    """Ustalenie „Odwołanie z CLI nie zamyka WS/SSE; SSE nie sprawdza odwołania”: odwołanie w innym procesie (konsola admin) zamyka strumienie dzięki pg_notify, a okresowe sprawdzenie jest zapasem."""

    LIMIT_S = 10.0

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(heartbeat_s=0.2).start()
        cls.panel = cls.s.urzadzenie("windows")
        cls.s.czekaj(lambda: cls.s.app.state.nasluch_odwolan.gotowy.is_set())

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_odwolanie_przez_osobny_serwis_zamyka_otwarty_sse_dzieki_powiadomieniu(self) -> None:
        telefon = self.s.urzadzenie("android")
        with mock.patch.object(ws, "OKRES_SPRAWDZANIA_ODWOLAN_S", 3600.0):  # tylko powiadomienie, bez okresowego sprawdzenia
            strumien = telefon.sse_w_tle()
            self.assertTrue(strumien.gotowy.wait(self.LIMIT_S), strumien.linie)
            self.assertEqual(self.s.uslugi.hub.subscribers_count(), 1)
            start = time.monotonic()
            self.s.odwolaj_jak_konsola(telefon.id)  # osobny DeviceService i osobne centrum zdarzeń: hub aplikacji o tym nie wie
            self.assertTrue(strumien.koniec.wait(self.LIMIT_S), "strumień SSE nie został zamknięty po odwołaniu")
            self.assertLess(time.monotonic() - start, 3.0)
        self.assertIsNone(strumien.blad)
        self.s.czekaj(lambda: self.s.uslugi.hub.subscribers_count() == 0)

    def test_okresowe_sprawdzenie_odwolania_zamyka_sse_i_ws_bez_powiadomienia(self) -> None:
        telefon = self.s.urzadzenie("android")
        with mock.patch.object(ws, "OKRES_SPRAWDZANIA_ODWOLAN_S", 0.3):
            strumien = telefon.sse_w_tle()
            self.assertTrue(strumien.gotowy.wait(self.LIMIT_S))
            with telefon.otworz_ws() as (gniazdo, _):
                # odwołanie bez pg_notify: tylko zapis w bazie (np. ręczna zmiana albo utrata powiadomienia)
                self.s.baza.sql("UPDATE devices SET revoked_at = now() WHERE id = $1", uuid.UUID(telefon.id))
                self.assertTrue(strumien.koniec.wait(self.LIMIT_S), "SSE nie zauważył odwołania")
                with self.assertRaises(WebSocketDisconnect) as kontekst:
                    for _ in range(200):
                        gniazdo.receive_json()
                self.assertEqual(kontekst.exception.code, 4403)
        self.assertIn("event: error", strumien.linie)
        self.assertTrue(any("E_DEVICE_REVOKED" in linia for linia in strumien.linie), strumien.linie)
        self.s.czekaj(lambda: self.s.uslugi.hub.subscribers_count() == 0)

    def test_powiadomienie_o_cudzym_albo_zepsutym_identyfikatorze_nie_zamyka_strumieni(self) -> None:
        telefon = self.s.urzadzenie("android")
        with mock.patch.object(ws, "OKRES_SPRAWDZANIA_ODWOLAN_S", 3600.0):
            strumien = telefon.sse_w_tle()
            self.assertTrue(strumien.gotowy.wait(self.LIMIT_S))
            for tresc in (str(uuid.uuid4()), "nie-uuid", ""):
                self.s.baza.sql("SELECT pg_notify('too_revoke', $1)", tresc, wartosc=True)
            time.sleep(0.5)
            self.assertFalse(strumien.koniec.is_set())
            self.s.odwolaj_jak_konsola(telefon.id)
            self.assertTrue(strumien.koniec.wait(self.LIMIT_S))


def auth_urzadzenie(srodowisko, typ: str = "android"):
    from pomocnik import Urzadzenie

    return Urzadzenie(srodowisko, typ, f"nowe-{typ}")


if __name__ == "__main__":
    unittest.main()
