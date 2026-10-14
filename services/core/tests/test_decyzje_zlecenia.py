"""Testy czytników eksportów decyzji i zleceń (katalog tymczasowy) oraz zgodności ze schematem decisions-v1."""

import json
import os
import tempfile
import unittest
from pathlib import Path

try:
    from danaco_too import decisions, orders

    BRAK = None
except ImportError as blad:  # brak pydantic/asyncpg
    BRAK = blad

SCHEMAT = Path(__file__).resolve().parents[3] / "contracts" / "decisions-v1.schema.json"


def eksport(**zmiany) -> dict:
    dane = {
        "version": 1,
        "updated_at": "2026-10-14T10:00:00Z",
        "session": {"id": "09ee9d16-0000-4000-8000-000000000001", "account": "admin", "place": "danaco-official/admin",
                    "title": "Faza C1", "status": "czeka-na-decyzje"},
        "pending": [
            {"id": "p3", "kind": "point-acceptance", "point_nr": 3, "title": "Punkt 3", "summary": "Streszczenie",
             "irreversible": False, "options": ["accept", "reject"], "created_at": "2026-10-14T09:00:00Z"},
        ],
        "resolved_recent": [{"id": "p2", "resolution": "accepted", "resolved_at": "2026-10-14T08:00:00Z"}],
    }
    dane.update(zmiany)
    return dane


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestCzytnikDecyzji(unittest.TestCase):
    def setUp(self) -> None:
        self._k = tempfile.TemporaryDirectory()
        self.addCleanup(self._k.cleanup)
        self.katalog = Path(self._k.name)

    def zapisz(self, nazwa: str, tresc) -> Path:
        plik = self.katalog / nazwa
        plik.write_text(tresc if isinstance(tresc, str) else json.dumps(tresc), encoding="utf-8")
        return plik

    def test_poprawny_plik_jest_wczytany_z_kluczem_z_nazwy(self) -> None:
        self.zapisz("admin-09ee9d16.json", eksport())
        wynik, odrzucone = decisions.wczytaj_eksporty(self.katalog)
        self.assertEqual(odrzucone, 0)
        self.assertEqual([k for k, _ in wynik], ["admin-09ee9d16"])
        e = wynik[0][1]
        self.assertEqual((e.session.account, e.pending[0].point_nr, e.pending[0].kind), ("admin", 3, "point-acceptance"))
        self.assertEqual(e.resolved_recent[0].resolution, "accepted")

    def test_nieznane_pola_i_nieznane_rodzaje_sa_tolerowane(self) -> None:
        dane = eksport()
        dane["nowe_pole_v1_1"] = {"x": 1}
        dane["pending"][0]["kind"] = "rodzaj-z-przyszlosci"
        dane["pending"][0]["extra"] = True
        self.zapisz("admin-aaaaaaaa.json", dane)
        wynik, odrzucone = decisions.wczytaj_eksporty(self.katalog)
        self.assertEqual((len(wynik), odrzucone), (1, 0))
        self.assertEqual(wynik[0][1].pending[0].kind, "rodzaj-z-przyszlosci")

    def test_uszkodzone_pliki_sa_pomijane_i_liczone(self) -> None:
        self.zapisz("admin-11111111.json", "{to nie jest json")
        self.zapisz("admin-22222222.json", eksport(version=2))
        self.zapisz("admin-33333333.json", {"version": 1, "pending": "nie lista"})
        self.zapisz("admin-44444444.json", eksport(pending=[{"kind": "plan"}]))  # brak id decyzji
        self.zapisz("zly nazwa.json", eksport())
        self.zapisz("admin-55555555.json", eksport())
        wynik, odrzucone = decisions.wczytaj_eksporty(self.katalog)
        self.assertEqual([k for k, _ in wynik], ["admin-55555555"])
        self.assertEqual(odrzucone, 5)

    def test_dowiazania_katalogi_i_inne_rozszerzenia_sa_ignorowane(self) -> None:
        cel = self.zapisz("admin-66666666.json", eksport())
        os.symlink(cel, self.katalog / "admin-77777777.json")
        (self.katalog / "replies").mkdir()  # wersja 2 — katalog odpowiedzi nie jest czytany ani tworzony
        self.zapisz("notatka.txt", "x")
        wynik, odrzucone = decisions.wczytaj_eksporty(self.katalog)
        self.assertEqual([k for k, _ in wynik], ["admin-66666666"])
        self.assertEqual(odrzucone, 1)
        self.assertFalse((self.katalog / "replies" / "x").exists())

    def test_zbyt_duzy_plik_jest_odrzucony(self) -> None:
        self.zapisz("admin-88888888.json", eksport(updated_at="x" * (decisions.LIMIT_PLIKU_B + 10)))
        wynik, odrzucone = decisions.wczytaj_eksporty(self.katalog)
        self.assertEqual((wynik, odrzucone), ([], 1))

    def test_brak_katalogu_to_pusty_wynik(self) -> None:
        self.assertEqual(decisions.wczytaj_eksporty(self.katalog / "nie-ma"), ([], 0))

    def test_instrukcja_rozstrzygniecia_wskazuje_polecenia_sesji(self) -> None:
        self.assertEqual(
            decisions.instrukcja_rozstrzygniecia({"point_nr": 3, "kind": "x", "decision_id": "p3"}),
            "nadzor-akceptuj 3  albo  nadzor-odrzuc 3 <uwaga>",
        )
        self.assertIn("plan", decisions.instrukcja_rozstrzygniecia({"point_nr": None, "kind": "plan", "decision_id": "e1"}))
        self.assertIn("e1", decisions.instrukcja_rozstrzygniecia({"point_nr": None, "kind": "limit", "decision_id": "e1"}))

    @unittest.skipUnless(SCHEMAT.is_file(), "brak schematu")
    def test_przykladowy_eksport_zgodny_ze_schematem(self) -> None:
        try:
            import jsonschema
        except ImportError:
            self.skipTest("brak biblioteki jsonschema")
        schemat = json.loads(SCHEMAT.read_text(encoding="utf-8"))
        jsonschema.Draft202012Validator.check_schema(schemat)
        walidator = jsonschema.Draft202012Validator(schemat, format_checker=jsonschema.FormatChecker())
        walidator.validate(eksport())
        zly = eksport()
        zly["pending"][0]["summary"] = "x" * 301
        with self.assertRaises(jsonschema.ValidationError):
            walidator.validate(zly)
        zly = eksport(version=2)
        with self.assertRaises(jsonschema.ValidationError):
            walidator.validate(zly)

    @unittest.skipUnless(SCHEMAT.is_file(), "brak schematu")
    def test_schemat_ma_klucze_z_kontraktu_a_czytnik_je_przyjmuje(self) -> None:
        schemat = json.loads(SCHEMAT.read_text(encoding="utf-8"))
        self.assertEqual(set(schemat["required"]), {"version", "updated_at", "session", "pending", "resolved_recent"})
        self.assertIn("PA-polecenia.md", schemat["description"])  # adnotacja źródła kopii roboczej
        self.zapisz("admin-99999999.json", eksport())
        self.assertEqual(len(decisions.wczytaj_eksporty(self.katalog)[0]), 1)


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestCzytnikZlecen(unittest.TestCase):
    def setUp(self) -> None:
        self._k = tempfile.TemporaryDirectory()
        self.addCleanup(self._k.cleanup)
        self.katalog = Path(self._k.name)

    def zapisz(self, nazwa: str, dane) -> None:
        (self.katalog / nazwa).write_text(json.dumps(dane), encoding="utf-8")

    def zlecenia(self, stan: str = "running", koszt: float = 1.5) -> dict:
        return {"version": 1, "session": {"id": "s", "account": "admin"},
                "orders": [{"id": 1, "role": "wykonawca", "state": stan, "title": "Zadanie", "cost_usd": koszt}]}  # fmt: skip

    def test_odczyt_zlecen_normalizuje_do_ordersinfo(self) -> None:
        self.zapisz("admin-aaaaaaaa.json", self.zlecenia())
        self.zapisz("admin-bbbbbbbb.json", {"version": 3, "orders": []})  # zła wersja — pominięty
        lista = orders.wczytaj_zlecenia(self.katalog)
        self.assertEqual(lista, [{"id": "admin-aaaaaaaa:1", "sessionId": "s", "account": "admin", "role": "wykonawca",
                                  "state": "running", "title": "Zadanie", "costUsd": 1.5}])  # fmt: skip

    def test_brak_katalogu_to_pusta_lista(self) -> None:
        self.assertEqual(orders.wczytaj_zlecenia(self.katalog / "nie-ma"), [])

    def test_skrot_stanu_reaguje_na_zmiane_stanu_i_kosztu(self) -> None:
        a = orders.skrot_stanu([{"id": "x", "state": "running", "costUsd": 1.0}])
        self.assertEqual(a, orders.skrot_stanu([{"id": "x", "state": "running", "costUsd": 1.0}]))
        self.assertNotEqual(a, orders.skrot_stanu([{"id": "x", "state": "completed", "costUsd": 1.0}]))
        self.assertNotEqual(a, orders.skrot_stanu([{"id": "x", "state": "running", "costUsd": 2.0}]))


if __name__ == "__main__":
    unittest.main()
