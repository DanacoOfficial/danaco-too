# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy uwierzytelnienia urządzeń: podpisy Ed25519, kanoniczny tekst żądania, kody rejestracji, ogranicznik."""

import base64
import time
import unittest

try:
    from danaco_too import auth
    from danaco_too.errors import ApiError

    BRAK = None
except ImportError as blad:  # brak pakietu cryptography
    BRAK = blad


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestPodpisy(unittest.TestCase):
    def setUp(self) -> None:
        self.klucz = auth.KluczUrzadzenia()
        self.id = "7d9a1a9e-0000-4000-8000-000000000001"

    def _naglowki(self, **zmiany):
        cialo = b'{"a":1}'
        naglowki = self.klucz.naglowki("POST", "/api/pamiec?x=1", cialo, self.id, **zmiany)
        return cialo, naglowki

    def _sprawdz(self, metoda, cel, cialo, naglowki, klucz=None) -> bool:
        tekst = auth.tekst_zadania(
            metoda, cel, cialo, int(naglowki["X-Too-Timestamp"]), naglowki["X-Too-Nonce"], naglowki["X-Too-Device"]
        )
        return auth.sprawdz_podpis(klucz or self.klucz.publiczny_b64, tekst, naglowki["X-Too-Signature"])

    def test_poprawny_podpis(self) -> None:
        cialo, naglowki = self._naglowki()
        self.assertTrue(self._sprawdz("POST", "/api/pamiec?x=1", cialo, naglowki))

    def test_zmiana_czegokolwiek_niszczy_podpis(self) -> None:
        cialo, naglowki = self._naglowki()
        self.assertFalse(self._sprawdz("PUT", "/api/pamiec?x=1", cialo, naglowki), "metoda")
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=2", cialo, naglowki), "zapytanie")
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=1", b'{"a":2}', naglowki), "ciało")
        inny = dict(naglowki, **{"X-Too-Nonce": "b" * 20})
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=1", cialo, inny), "nonce")
        inny = dict(naglowki, **{"X-Too-Device": "7d9a1a9e-0000-4000-8000-000000000002"})
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=1", cialo, inny), "urządzenie")
        inny = dict(naglowki, **{"X-Too-Timestamp": str(int(naglowki["X-Too-Timestamp"]) + 1)})
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=1", cialo, inny), "czas")

    def test_podpis_innym_kluczem_jest_odrzucony(self) -> None:
        cialo, naglowki = self._naglowki()
        obcy = auth.KluczUrzadzenia()
        self.assertFalse(self._sprawdz("POST", "/api/pamiec?x=1", cialo, naglowki, klucz=obcy.publiczny_b64))

    def test_smieci_zamiast_podpisu_lub_klucza(self) -> None:
        self.assertFalse(auth.sprawdz_podpis(self.klucz.publiczny_b64, b"x", "to-nie-base64!"))
        self.assertFalse(auth.sprawdz_podpis("zly-klucz", b"x", self.klucz.podpisz(b"x")))
        self.assertFalse(auth.sprawdz_podpis(self.klucz.publiczny_b64, b"x", base64.b64encode(b"krotki").decode()))

    def test_klucz_publiczny_musi_miec_32_bajty(self) -> None:
        for zly in ("", "AAAA", base64.b64encode(b"x" * 31).decode(), base64.b64encode(b"x" * 33).decode()):
            with self.subTest(zly=zly), self.assertRaises(ApiError) as kontekst:
                auth.dekoduj_klucz_publiczny(zly)
            self.assertEqual(kontekst.exception.code, "E_BAD_REQUEST")
        auth.dekoduj_klucz_publiczny(self.klucz.publiczny_b64)

    def test_klucz_publiczny_musi_byc_kanoniczny(self) -> None:
        # niekanoniczny zapis (niezerowe bity końcowe) dekoduje się do tych samych 32 bajtów, ale musi być odrzucony,
        # żeby jedno urządzenie nie dało się zapisać pod wieloma tożsamościami
        raw = bytes(range(32))
        kanon = base64.b64encode(raw).decode()
        niekanon = kanon[:-2] + chr(ord(kanon[-2]) + 1) + kanon[-1]
        self.assertEqual(base64.b64decode(niekanon, validate=True), raw)  # te same bajty
        self.assertNotEqual(niekanon, kanon)
        auth.dekoduj_klucz_publiczny(kanon)  # kanoniczny przechodzi
        with self.assertRaises(ApiError) as kontekst:
            auth.dekoduj_klucz_publiczny(niekanon)
        self.assertEqual(kontekst.exception.code, "E_BAD_REQUEST")

    def test_teksty_wyzwania_i_rotacji_maja_osobne_przedrostki(self) -> None:
        self.assertNotEqual(auth.tekst_wyzwania("n" * 20, self.id), auth.tekst_rotacji(self.id, "n" * 20))
        podpis = self.klucz.podpisz(auth.tekst_wyzwania("n" * 20, self.id))
        self.assertFalse(auth.sprawdz_podpis(self.klucz.publiczny_b64, auth.tekst_rotacji(self.id, "n" * 20), podpis))

    def test_nonce_ma_poprawny_format(self) -> None:
        for _ in range(20):
            self.assertRegex(auth.nowy_nonce(), auth.WZORZEC_NONCE)
        self.assertNotRegex("krotki", auth.WZORZEC_NONCE)
        self.assertNotRegex("zly znak!" * 3, auth.WZORZEC_NONCE)


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestKodyRejestracji(unittest.TestCase):
    def test_kod_ma_10_znakow_bez_mylacych(self) -> None:
        kody = {auth.nowy_kod_rejestracji() for _ in range(200)}
        self.assertGreater(len(kody), 190)
        for kod in kody:
            self.assertEqual(len(kod), 10)
            self.assertTrue(set(kod) <= set(auth.ALFABET_KODU))
            self.assertFalse(set(kod) & set("IO01"))

    def test_skrot_ignoruje_wielkosc_liter_spacje_i_myslniki(self) -> None:
        self.assertEqual(auth.skrot_kodu("abcde-fghjk"), auth.skrot_kodu("ABCDE FGHJK"))
        self.assertEqual(len(auth.skrot_kodu("ABCDEFGHJK")), 32)
        self.assertNotEqual(auth.skrot_kodu("ABCDEFGHJK"), auth.skrot_kodu("ABCDEFGHJL"))

    def test_porownanie_stale(self) -> None:
        self.assertTrue(auth.porownaj_stale("abc", "abc"))
        self.assertFalse(auth.porownaj_stale("abc", "abd"))

    def test_nonce_rejestracji_zalezy_od_klucza(self) -> None:
        self.assertEqual(auth.identyfikator_nonce_rejestracji("k1"), auth.identyfikator_nonce_rejestracji("k1"))
        self.assertNotEqual(auth.identyfikator_nonce_rejestracji("k1"), auth.identyfikator_nonce_rejestracji("k2"))


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestOgranicznik(unittest.TestCase):
    def test_blokuje_po_przekroczeniu_limitu_i_odblokowuje_po_oknie(self) -> None:
        ogranicznik = auth.RateLimiter(limit=3, okno_s=0.15)
        for _ in range(3):
            self.assertFalse(ogranicznik.zablokowany())
            ogranicznik.zapisz()
        self.assertTrue(ogranicznik.zablokowany())
        time.sleep(0.2)
        self.assertFalse(ogranicznik.zablokowany())


if __name__ == "__main__":
    unittest.main()
