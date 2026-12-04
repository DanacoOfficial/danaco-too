# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy rotacji kont modelu (model_accounts.py): kolejka z pliku stanu, klasyfikacja błędów, przełączenie i zapis stanu."""

import json
import tempfile
import unittest
from pathlib import Path

from danaco_too.model_accounts import KolejkaKont, RotujacaBrama, klasyfikuj_blad
from danaco_too.modelgate import ModelEvent, ModelUnavailable

TERAZ = 1_800_000_000


def stan(konta: dict, wiek_s: int = 60) -> dict:
    return {"version": 1, "host": "test", "updated_at": TERAZ - wiek_s, "accounts": konta}


def konto(stan_: str = "ok", u5: float = 0.1, u7: float = 0.1) -> dict:
    return {"state": stan_, "util_5h": u5, "util_7d": u7, "reset": TERAZ + 3600, "http": 200}


class BramaTestowa:
    """Odtwarza kolejne scenariusze prób: lista list zdarzeń albo wyjątek ModelUnavailable."""

    def __init__(self, proby: list) -> None:
        self.proby = list(proby)
        self.wywolania = 0
        self.zamkniete = 0

    def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False):
        self.wywolania += 1
        scenariusz = self.proby.pop(0)
        test = self

        async def generator():
            try:
                if isinstance(scenariusz, Exception):
                    raise scenariusz
                for z in scenariusz:
                    yield z
            finally:
                test.zamkniete += 1

        return generator()


def udane(tekst: str = "Dzień dobry.") -> list:
    return [ModelEvent("init", data={"tools": []}), ModelEvent("delta", text=tekst),
            ModelEvent("result", text=tekst, data={"is_error": False})]  # fmt: skip


def limit() -> list:
    return [ModelEvent("init", data={"tools": []}),
            ModelEvent("result", text="API Error: 429 rate_limit_error", data={"is_error": True, "api_error_status": 429})]  # fmt: skip


def uwierzytelnienie() -> list:
    return [ModelEvent("init", data={"tools": []}),
            ModelEvent("result", text="OAuth token has expired", data={"is_error": True})]  # fmt: skip


class Baza(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.katalog = tempfile.TemporaryDirectory()
        self.addCleanup(self.katalog.cleanup)
        self.k = Path(self.katalog.name)
        self.plik_stanu = self.k / "state.json"
        self.plik_regul = self.k / "rules.json"

    def kolejka(self, dane: dict | None = None, reguly: dict | None = None) -> KolejkaKont:
        if dane is not None:
            self.plik_stanu.write_text(json.dumps(dane), encoding="utf-8")
        if reguly is not None:
            self.plik_regul.write_text(json.dumps(reguly), encoding="utf-8")
        return KolejkaKont(str(self.plik_stanu), str(self.k / "dane"), sciezka_regul=str(self.plik_regul), teraz=lambda: TERAZ)

    async def zbierz(self, brama: RotujacaBrama) -> list:
        return [z async for z in brama.run(conversation_id="c1", prompt="pytanie", resume_session="s1")]


class TestKlasyfikacja(unittest.TestCase):
    def test_kod_statusu(self) -> None:
        self.assertEqual(klasyfikuj_blad({"api_error_status": 429}), "limit")
        self.assertEqual(klasyfikuj_blad({"api_error_status": "401"}), "uwierzytelnienie")
        self.assertEqual(klasyfikuj_blad({"api_error_status": 529}), "limit")

    def test_tresc(self) -> None:
        self.assertEqual(klasyfikuj_blad({}, "Claude usage limit reached"), "limit")
        self.assertEqual(klasyfikuj_blad({}, "Invalid bearer token"), "uwierzytelnienie")
        self.assertEqual(klasyfikuj_blad({}, "OAuth token has expired"), "uwierzytelnienie")
        self.assertIsNone(klasyfikuj_blad({}, "Przekroczono czas"))
        self.assertIsNone(klasyfikuj_blad(None))


class TestKolejka(Baza):
    def test_kolejnosc_dostepne_od_najmniejszego_wykorzystania(self) -> None:
        k = self.kolejka(stan({"account-1": konto("limited", 1.0, 1.0), "account-2": konto(u5=0.7),
                               "account-3": konto(u5=0.2), "account-4": konto(u5=0.95)}))  # fmt: skip
        konta, _ = k.odczytaj()
        self.assertEqual([x.nazwa for x in konta], ["account-3", "account-2", "account-4", "account-1"])
        self.assertEqual(k.liczba_prob(5), 2)

    def test_konta_wylaczone_regulami(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}), {"disabled": ["account-1"]})
        migawka = k.migawka()
        self.assertEqual(migawka["available"], 1)
        self.assertEqual(next(q for q in migawka["queue"] if q["account"] == "account-1")["state"], "disabled")

    def test_brak_pliku_stanu_nie_blokuje(self) -> None:
        k = self.kolejka()
        self.assertTrue(k.czy_mozna_wywolac())
        self.assertEqual(k.liczba_prob(3), 3)
        self.assertEqual(k.migawka()["mode"], "unknown")

    def test_nieaktualny_stan_nie_blokuje(self) -> None:
        k = self.kolejka(stan({"account-1": konto("limited", 1, 1)}, wiek_s=5000))
        self.assertTrue(k.czy_mozna_wywolac())

    def test_migawka_bez_sekretow(self) -> None:
        k = self.kolejka(stan({"account-1": konto()}))
        tekst = json.dumps(k.migawka())
        for zakazane in ("token", "sk-ant", "secrets"):
            self.assertNotIn(zakazane, tekst)


class TestRotacja(Baza):
    async def test_przelaczenie_po_limicie(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto(), "account-3": konto()}))
        wewnetrzna = BramaTestowa([limit(), udane()])
        zdarzenia = await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(wewnetrzna.wywolania, 2)
        self.assertEqual([z.kind for z in zdarzenia], ["init", "delta", "result"])
        self.assertFalse(zdarzenia[-1].data["is_error"])
        self.assertEqual(wewnetrzna.zamkniete, 2)  # przerwana próba zamknięta (proces modelu zabity)
        migawka = k.migawka()
        self.assertEqual(migawka["switches24h"], 1)
        self.assertEqual(migawka["recent"][0]["klasa"], "limit")
        zapis = json.loads((self.k / "dane" / "konta-modelu" / "rotacja.json").read_text(encoding="utf-8"))
        self.assertEqual(zapis["przelaczenia"][0]["rodzaj"], "przelaczenie")
        self.assertEqual(oct((self.k / "dane" / "konta-modelu" / "rotacja.json").stat().st_mode & 0o777), "0o640")

    async def test_przelaczenie_po_bledzie_uwierzytelnienia(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        wewnetrzna = BramaTestowa([uwierzytelnienie(), udane()])
        zdarzenia = await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(zdarzenia[-1].kind, "result")
        self.assertEqual(k.migawka()["recent"][0]["klasa"], "uwierzytelnienie")

    async def test_wyczerpanie_kont_daje_tryb_zdegradowany(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        wewnetrzna = BramaTestowa([limit(), limit()])
        with self.assertRaises(ModelUnavailable):
            await self.zbierz(RotujacaBrama(wewnetrzna, k, 5))
        self.assertEqual(wewnetrzna.wywolania, 2)  # tyle prób, ile dostępnych kont
        self.assertEqual(k.migawka()["mode"], "zdegradowany")

    async def test_brak_dostepnych_kont_bez_wywolania(self) -> None:
        k = self.kolejka(stan({"account-1": konto("limited", 1, 1), "account-2": konto("invalid")}))
        wewnetrzna = BramaTestowa([udane()])
        with self.assertRaises(ModelUnavailable):
            await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(wewnetrzna.wywolania, 0)

    async def test_powrot_do_trybu_normalnego_po_udanej_turze(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        with self.assertRaises(ModelUnavailable):
            await self.zbierz(RotujacaBrama(BramaTestowa([limit(), limit()]), k, 2))
        await self.zbierz(RotujacaBrama(BramaTestowa([udane()]), k, 2))
        self.assertEqual(k.migawka()["mode"], "normalny")

    async def test_bez_ponowienia_po_wyslaniu_tekstu(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        czesciowe = [ModelEvent("init", data={"tools": []}), ModelEvent("delta", text="Zaczynam"),
                     ModelEvent("result", text="429", data={"is_error": True, "api_error_status": 429})]  # fmt: skip
        wewnetrzna = BramaTestowa([czesciowe, udane()])
        zdarzenia = await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(wewnetrzna.wywolania, 1)  # klient dostał już tekst: wynik z błędem idzie dalej
        self.assertTrue(zdarzenia[-1].data["is_error"])

    async def test_inny_blad_bez_przelaczenia(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        inny = [ModelEvent("init", data={"tools": []}), ModelEvent("result", text="błąd wewnętrzny", data={"is_error": True})]
        wewnetrzna = BramaTestowa([inny, udane()])
        zdarzenia = await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(wewnetrzna.wywolania, 1)
        self.assertTrue(zdarzenia[-1].data["is_error"])

    async def test_awaria_procesu_przed_tekstem_ponawiana(self) -> None:
        k = self.kolejka(stan({"account-1": konto(), "account-2": konto()}))
        wewnetrzna = BramaTestowa([ModelUnavailable("proces"), udane()])
        zdarzenia = await self.zbierz(RotujacaBrama(wewnetrzna, k, 3))
        self.assertEqual(zdarzenia[-1].kind, "result")
        self.assertEqual(k.migawka()["recent"][0]["klasa"], "proces")


if __name__ == "__main__":
    unittest.main()
