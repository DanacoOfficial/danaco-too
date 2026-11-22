# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy adaptera agentów w tle na sztucznym module `agenci_w_tle` (bez żywych agentów i bez konta)."""

import tempfile
import textwrap
import unittest
from pathlib import Path

from danaco_too.agents import BackgroundAgentsAdapter, opis_agenta, utworz_adapter_agentow
from danaco_too.config import wczytaj_konfiguracje
from danaco_too.errors import ApiError

MODUL_Z_ZESPOLEM = textwrap.dedent(
    '''
    class BladAgenta(Exception):
        pass

    WYWOLANIA = []
    STAN = {}

    def uruchom(sesja, typ, zadanie, opis="", model="", katalog_roboczy="", role="", effort="", max_turns=0):
        if typ == "zly":
            raise BladAgenta("Nieznany typ podagenta 'zly'")
        if len([a for a in STAN.values() if a["stan"] == "pracuje"]) >= 2:
            raise BladAgenta("Limit 2 jednocześnie pracujących podagentów w sesji")
        nr = len(STAN) + 1
        STAN[nr] = {"nr": nr, "sesja": sesja, "typ": typ, "stan": "pracuje", "koszt_usd": 0.5}
        WYWOLANIA.append(dict(sesja=sesja, typ=typ, zadanie=zadanie, role=role, effort=effort, max_turns=max_turns))
        return STAN[nr]

    def wynik(sesja, nr, czekaj_s=0):
        return STAN[nr]

    def wiadomosc(sesja, nr, tekst, od="Danaco Official"):
        WYWOLANIA.append(dict(wiadomosc=tekst, od=od))
        return STAN[nr]

    def zatrzymaj(sesja, nr):
        STAN[nr]["stan"] = "zatrzymany"
        return STAN[nr]

    def agenci_sesji(sesja):
        return list(STAN.values())
    '''
)
MODUL_STARY = "def uruchom(sesja, typ, zadanie):\n    return {}\n"  # brak części funkcji interfejsu


def adapter_z_modulem(tresc: str, katalog: str) -> BackgroundAgentsAdapter:
    Path(katalog, "agenci_w_tle.py").write_text(tresc, encoding="utf-8")
    return BackgroundAgentsAdapter(wczytaj_konfiguracje({"DANACO_TOO_AGENTS_MODULE_DIR": katalog}))


class TestAdapterAgentow(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self._katalog = tempfile.TemporaryDirectory()
        self.addCleanup(self._katalog.cleanup)
        self.adapter = adapter_z_modulem(MODUL_Z_ZESPOLEM, self._katalog.name)

    async def test_uruchomienie_przekazuje_obslugiwane_parametry_a_reszte_zglasza(self) -> None:
        info = await self.adapter.start(
            "s1", "wykonawca", "zrób X", description="opis", model="sonnet-5-5",
            params={"role": "wykonawca", "effort": "medium", "max_turns": 120, "budget_usd": 8.0,
                    "write_scope": ["/a"], "worktree": None},
        )  # fmt: skip
        self.assertEqual((info["sessionId"], info["number"], info["state"], info["agentType"]), ("s1", 1, "pracuje", "wykonawca"))
        # moduł (jeszcze) nie przyjmuje budget_usd i write_scope — adapter je pomija i zgłasza
        self.assertEqual(info["ignoredParams"], ["budget_usd", "write_scope"])
        modul = self.adapter._modul
        self.assertIsNotNone(modul)
        self.assertEqual(modul.WYWOLANIA[0]["max_turns"], 120)
        self.assertEqual(modul.WYWOLANIA[0]["role"], "wykonawca")

    async def test_stan_wiadomosc_zatrzymanie_i_liczenie_aktywnych(self) -> None:
        await self.adapter.start("s2", "ogolny", "zadanie")
        self.assertEqual(await self.adapter.active_count("s2"), 1)
        stan = await self.adapter.result("s2", 1)
        self.assertEqual((stan["state"], stan["costUsd"]), ("pracuje", 0.5))
        await self.adapter.message("s2", 1, "dopisz test", "Danaco Too")
        zatrzymany = await self.adapter.stop("s2", 1)
        self.assertEqual(zatrzymany["state"], "zatrzymany")
        self.assertEqual(await self.adapter.active_count("s2"), 0)

    async def test_blad_modulu_agentow_to_blad_api_z_komunikatem_domenowym(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            await self.adapter.start("s3", "zly", "z")
        self.assertEqual(kontekst.exception.code, "E_AGENT_UNAVAILABLE")
        self.assertIn("Nieznany typ", kontekst.exception.message)
        await self.adapter.start("s3", "ogolny", "z")
        await self.adapter.start("s3", "ogolny", "z")
        with self.assertRaises(ApiError) as kontekst:
            await self.adapter.start("s3", "ogolny", "z")
        self.assertIn("Limit", kontekst.exception.message)

    async def test_nieznany_numer_agenta_nie_ujawnia_wyjatku_modulu(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            await self.adapter.result("s4", 99)
        self.assertEqual(kontekst.exception.message, "Agent w tle zgłosił błąd.")


class TestKontrolaInterfejsu(unittest.IsolatedAsyncioTestCase):
    async def test_brak_modulu(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            adapter = BackgroundAgentsAdapter(wczytaj_konfiguracje({"DANACO_TOO_AGENTS_MODULE_DIR": katalog}))
            with self.assertRaises(ApiError) as kontekst:
                await adapter.active_count("s")
            self.assertEqual(kontekst.exception.code, "E_AGENT_UNAVAILABLE")

    async def test_niezgodna_wersja_interfejsu_wymienia_brakujace_funkcje(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            adapter = adapter_z_modulem(MODUL_STARY, katalog)
            with self.assertRaises(ApiError) as kontekst:
                await adapter.active_count("s")
            self.assertIn("wynik", kontekst.exception.message)
            self.assertIn("zatrzymaj", kontekst.exception.message)

    async def test_modul_z_bledem_importu_nie_wywraca_rdzenia(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            adapter = adapter_z_modulem("raise RuntimeError('boom')\n", katalog)
            with self.assertRaises(ApiError) as kontekst:
                await adapter.active_count("s")
            self.assertEqual(kontekst.exception.code, "E_AGENT_UNAVAILABLE")


class TestPomocnicze(unittest.TestCase):
    def test_normalizacja_stanu_agenta(self) -> None:
        info = opis_agenta({"nr": 3, "sesja": "s", "typ": "wykonawca", "stan": "gotowy", "koszt_usd": 1.25}, "domyslna", ["x"])
        self.assertEqual(info, {"sessionId": "s", "number": 3, "state": "gotowy", "agentType": "wykonawca",
                                "costUsd": 1.25, "ignoredParams": ["x"]})  # fmt: skip
        self.assertEqual(opis_agenta({}, "s")["state"], "unknown")

    def test_tryb_off_nie_tworzy_adaptera(self) -> None:
        self.assertIsNone(utworz_adapter_agentow(wczytaj_konfiguracje({})))
        self.assertIsInstance(
            utworz_adapter_agentow(wczytaj_konfiguracje({"DANACO_TOO_AGENTS_MODE": "background"})), BackgroundAgentsAdapter
        )


if __name__ == "__main__":
    unittest.main()
