# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Pamięć długoterminowa: zapis, wyszukiwanie semantyczne po indeksie pgvector, zmiana, usunięcie z cofnięciem."""

import time
import unittest
import uuid
from urllib.parse import quote

from pomocnik import Srodowisko, wymagaj_bazy


def szukaj(u, zapytanie: str, **parametry) -> dict:
    zapytanie_http = "&".join([f"q={quote(zapytanie)}"] + [f"{k}={v}" for k, v in parametry.items()])
    odpowiedz = u.get(f"/api/pamiec/szukaj?{zapytanie_http}")
    assert odpowiedz.status_code == 200, odpowiedz.text
    return odpowiedz.json()


@wymagaj_bazy
class TestPamiecSemantyczna(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(embedder="hash").start()
        cls.u = cls.s.urzadzenie()
        cls.wpisy = {}
        for klucz, tekst in {
            "faktury": "Faktury i płatności klientów rozliczamy do piątku",
            "ciasto": "Przepis na ciasto drożdżowe z kruszonką",
            "spotkanie": "Spotkanie zespołu w środę o dziewiątej w biurze",
            "rower": "Przegląd roweru i wymiana łańcucha w serwisie",
        }.items():
            odpowiedz = cls.u.post("/api/pamiec", {"kind": "long_term", "text": tekst, "source": "test"})
            assert odpowiedz.status_code == 201, odpowiedz.text
            cls.wpisy[klucz] = odpowiedz.json()["id"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_zapis_zwraca_wpis_a_osadzenie_trafia_do_kolumny_vector(self) -> None:
        wiersz = self.s.baza.sql(
            "SELECT embedding_model, vector_dims(embedding) AS wymiar, kind, retention_class FROM memory_items WHERE id = $1",
            uuid.UUID(self.wpisy["faktury"]), jeden=True,
        )  # fmt: skip
        self.assertEqual((wiersz["embedding_model"], wiersz["wymiar"], wiersz["kind"]), ("hash", 1024, "long_term"))
        self.assertEqual(wiersz["retention_class"], "memory_long_term")

    def test_kolejnosc_trafien_i_prog_odleglosci(self) -> None:
        wynik = szukaj(self.u, "faktury płatności", limit=4, maxDistance=2)
        self.assertEqual(wynik["mode"], "semantic")
        ids = [w["id"] for w in wynik["items"]]
        self.assertEqual(ids[0], self.wpisy["faktury"])  # najbliższy wpis jest pierwszy
        odleglosci = [w["distance"] for w in wynik["items"]]
        self.assertEqual(odleglosci, sorted(odleglosci))
        self.assertLess(odleglosci[0], 0.5)
        # domyślny próg (0,6) odcina wpisy niezwiązane z zapytaniem
        z_progiem = szukaj(self.u, "faktury płatności")
        self.assertEqual([w["id"] for w in z_progiem["items"]], [self.wpisy["faktury"]])
        # ostry próg odrzuca nawet najlepsze trafienie, gdy zapytanie jest tylko częściowo zgodne
        self.assertEqual(szukaj(self.u, "faktury rower", maxDistance="0.2")["items"], [])

    def test_inne_zapytania_trafiaja_w_wlasciwe_wpisy(self) -> None:
        for zapytanie, oczekiwany in {"ciasto drożdżowe": "ciasto", "spotkanie zespołu środę biurze": "spotkanie", "serwis roweru": "rower"}.items():
            with self.subTest(zapytanie=zapytanie):
                self.assertEqual(szukaj(self.u, zapytanie)["items"][0]["id"], self.wpisy[oczekiwany])

    def test_zmiana_tresci_przelicza_osadzenie(self) -> None:
        nowy = self.u.post("/api/pamiec", {"kind": "short_term", "text": "Tymczasowa notatka o kawie"}).json()["id"]
        przed = self.s.baza.sql("SELECT embedding::text AS e FROM memory_items WHERE id = $1", uuid.UUID(nowy), wartosc=True)
        zmieniony = self.u.put(f"/api/pamiec/{nowy}", {"text": "Notatka o herbacie imbirowej", "confidence": 0.4})
        self.assertEqual(zmieniony.status_code, 200, zmieniony.text)
        self.assertEqual((zmieniony.json()["text"], zmieniony.json()["confidence"]), ("Notatka o herbacie imbirowej", 0.4))
        po = self.s.baza.sql("SELECT embedding::text AS e FROM memory_items WHERE id = $1", uuid.UUID(nowy), wartosc=True)
        self.assertNotEqual(przed, po)
        self.assertEqual(szukaj(self.u, "herbacie imbirowej")["items"][0]["id"], nowy)

    def test_walidacja_zapisu_i_zmiany(self) -> None:
        for dane in ({"kind": "long_term", "text": ""}, {"kind": "zly", "text": "x"}, {"kind": "long_term", "text": "x" * 8001},
                     {"kind": "long_term", "text": "x", "confidence": 2}):  # fmt: skip
            with self.subTest(pola=list(dane)):
                self.assertEqual(self.u.post("/api/pamiec", dane).status_code, 400)
        self.assertEqual(self.u.put(f"/api/pamiec/{uuid.uuid4()}", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.put(f"/api/pamiec/{self.wpisy['rower']}", {"confidence": 7}).status_code, 400)
        self.assertEqual(self.u.get("/api/pamiec/szukaj?q=").status_code, 400)
        self.assertEqual(self.u.get("/api/pamiec/szukaj?q=x&maxDistance=abc").status_code, 400)


@wymagaj_bazy
class TestUsuwanieIPrzywracanie(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(embedder="hash").start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def nowy(self, tekst: str) -> str:
        return self.u.post("/api/pamiec", {"kind": "long_term", "text": tekst}).json()["id"]

    def test_usuniecie_miekkie_znika_z_wyszukiwania_i_jest_cofalne_przez_audyt(self) -> None:
        wpis = self.nowy("Unikalny wpis o fiołkach alpejskich")
        usuniete = self.u.delete(f"/api/pamiec/{wpis}")
        self.assertEqual(usuniete.status_code, 200, usuniete.text)
        self.assertFalse(usuniete.json()["hard"])
        id_audytu = usuniete.json()["undoAuditId"]
        self.assertEqual(szukaj(self.u, "fiołkach alpejskich")["items"], [])
        self.assertEqual(self.u.put(f"/api/pamiec/{wpis}", {"text": "x"}).status_code, 404)
        wpisy = {w["id"]: w for w in self.u.get("/api/audyt?limit=10").json()["items"]}
        self.assertTrue(wpisy[id_audytu]["undoable"])
        cofniete = self.u.post(f"/api/audyt/{id_audytu}/cofnij")
        self.assertEqual(cofniete.status_code, 200, cofniete.text)
        self.assertEqual(cofniete.json()["id"], wpis)
        self.assertEqual(szukaj(self.u, "fiołkach alpejskich")["items"][0]["id"], wpis)
        # drugie cofnięcie tego samego działania jest odrzucone, a wpis nie jest już „cofalny”
        self.assertEqual(self.u.post(f"/api/audyt/{id_audytu}/cofnij").status_code, 409)
        self.assertFalse({w["id"]: w for w in self.u.get("/api/audyt?limit=10").json()["items"]}[id_audytu]["undoable"])

    def test_po_7_dniach_cofniecie_jest_niemozliwe(self) -> None:
        wpis = self.nowy("Wpis do przedawnienia")
        id_audytu = self.u.delete(f"/api/pamiec/{wpis}").json()["undoAuditId"]
        self.s.baza.sql("UPDATE memory_items SET deleted_at = now() - interval '8 days' WHERE id = $1", uuid.UUID(wpis))
        odpowiedz = self.u.post(f"/api/audyt/{id_audytu}/cofnij")
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (404, "E_NOT_FOUND"))

    def test_usuniecie_twarde_kasuje_tekst_i_wektor_bez_cofniecia(self) -> None:
        wpis = self.nowy("Wpis do twardego usunięcia")
        odpowiedz = self.u.usun_twardo(wpis)
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        self.assertEqual((odpowiedz.json()["hard"], "undoAuditId" in odpowiedz.json()), (True, False))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(wpis), wartosc=True), 0)
        wpisy_audytu = self.s.baza.sql("SELECT level, action, undo_token FROM audit_log WHERE action = 'memory.delete_hard'")
        self.assertEqual((wpisy_audytu[-1]["level"], wpisy_audytu[-1]["undo_token"]), ("critical", None))

    def test_usuniecie_twarde_wymaga_potwierdzenia_z_urzadzenia(self) -> None:
        wpis = self.nowy("Wpis chroniony potwierdzeniem")
        inny = self.nowy("Inny wpis")
        proby = {
            "brak potwierdzenia": self.u.usun_twardo(wpis, potwierdz=False),
            "przeterminowane": self.u.usun_twardo(wpis, czas=int(time.time()) - 3600),
            "podpis nad innym wpisem": self.u.delete(
                f"/api/pamiec/{wpis}?twarde=1",
                dane={"confirmation": self.u.potwierdzenie("memory.delete_hard", {"id": inny, "twarde": True})},
            ),
            "podpis innego działania": self.u.delete(
                f"/api/pamiec/{wpis}?twarde=1",
                dane={"confirmation": self.u.potwierdzenie("memory.delete", {"id": wpis, "twarde": True})},
            ),
        }
        for nazwa, odpowiedz in proby.items():
            with self.subTest(nazwa):
                self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"), odpowiedz.text)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(wpis), wartosc=True), 1)
        self.assertEqual(self.u.usun_twardo(wpis).status_code, 200)
        # usunięcie miękkie nie wymaga potwierdzenia
        self.assertEqual(self.u.delete(f"/api/pamiec/{inny}").status_code, 200)

    def test_usuniecie_twarde_jest_dzialaniem_krytycznym_tylko_dla_full(self) -> None:
        przegladarka = self.s.urzadzenie("browser")
        wpis = przegladarka.post("/api/pamiec", {"kind": "short_term", "text": "z przeglądarki"}).json()["id"]
        self.assertEqual(przegladarka.delete(f"/api/pamiec/{wpis}?twarde=1").status_code, 403)
        self.assertEqual(przegladarka.delete(f"/api/pamiec/{wpis}").status_code, 200)  # miękkie wolno

    def test_usuniecie_nieistniejacego_i_podwojne(self) -> None:
        wpis = self.nowy("raz")
        self.assertEqual(self.u.delete(f"/api/pamiec/{wpis}").status_code, 200)
        self.assertEqual(self.u.delete(f"/api/pamiec/{wpis}").status_code, 404)
        self.assertEqual(self.u.delete("/api/pamiec/nie-uuid").status_code, 404)
        self.assertEqual(self.u.post("/api/audyt/999999/cofnij").status_code, 404)

    def test_cofniecie_dziala_tylko_dla_wpisow_z_tokenem(self) -> None:
        self.u.get("/api/rozmowy")
        ostatni = self.u.get("/api/audyt?limit=1&akcja=conversation").json()["items"][0]
        self.assertFalse(ostatni["undoable"])
        self.assertEqual(self.u.post(f"/api/audyt/{ostatni['id']}/cofnij").status_code, 404)


@wymagaj_bazy
class TestPamiecBezOsadzen(unittest.TestCase):
    """Bez skonfigurowanego osadzania wyszukiwanie wraca do trybu tekstowego (pg_trgm), zapis nadal działa."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(embedder="none").start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_tryb_tekstowy(self) -> None:
        a = self.u.post("/api/pamiec", {"kind": "process", "text": "Raport tygodniowy wysyłam w poniedziałek"}).json()["id"]
        self.u.post("/api/pamiec", {"kind": "process", "text": "Zakupy: mleko i chleb"})
        wynik = szukaj(self.u, "raport")
        self.assertEqual((wynik["mode"], [w["id"] for w in wynik["items"]]), ("text", [a]))
        self.assertNotIn("distance", wynik["items"][0])
        self.assertIsNone(self.s.baza.sql("SELECT embedding FROM memory_items WHERE id = $1", uuid.UUID(a), wartosc=True))


if __name__ == "__main__":
    unittest.main()
