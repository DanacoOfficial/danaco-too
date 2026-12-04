# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Planista workera: zadania cykliczne z kluczem deduplikacji (bez bazy — atrapa kolejki)."""

import asyncio
import unittest

try:
    from danaco_too.errors import ApiError
    from danaco_too.integrations.settings import IntegrationsConfig
    from danaco_too.memory_review import zaplanuj_przeglad
    from danaco_too_worker import scheduler
except ImportError as blad:  # środowisko bez zależności rdzenia (np. bez asyncpg)
    raise unittest.SkipTest(f"brak zależności: {blad}") from blad


class KolejkaAtrapa:
    def __init__(self) -> None:
        self.czekajace: dict[str, dict] = {}

    async def enqueue(self, kind, payload=None, *, title=None, dedupe_key=None, created_by="system", **_):
        if dedupe_key in self.czekajace:
            raise ApiError("E_CONFLICT", "Takie zadanie już czeka w kolejce.")
        self.czekajace[dedupe_key] = {"kind": kind, "created_by": created_by, "title": title}


class TestPlanista(unittest.IsolatedAsyncioTestCase):
    async def test_zaklada_zadania_i_pomija_juz_oczekujace(self) -> None:
        kolejka = KolejkaAtrapa()
        ustawienia = IntegrationsConfig()
        pierwsze = await scheduler.zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=True, sprzatanie=True)
        self.assertEqual(pierwsze, ["mail.sync", "calendar.sync", "integrations.cleanup"])
        self.assertEqual(await scheduler.zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=True, sprzatanie=True), [])
        self.assertTrue(all(z["created_by"] == "system:planista" for z in kolejka.czekajace.values()))

    async def test_bez_kalendarza_i_sprzatania(self) -> None:
        kolejka = KolejkaAtrapa()
        dodane = await scheduler.zaplanuj_raz(kolejka, IntegrationsConfig(), z_kalendarzem=False, sprzatanie=False)
        self.assertEqual(dodane, ["mail.sync"])


class KolejkaPrzegladu:
    """Kolejka, w której zaplanuj_przeglad nie widzi czekającego przeglądu, a enqueue kończy się zadanym wynikiem."""

    def __init__(self, wynik) -> None:
        self.wynik = wynik
        self.pula = self

    async def fetchval(self, *_):
        return False

    async def enqueue(self, *argumenty, **opcje):
        if isinstance(self.wynik, Exception):
            raise self.wynik
        return self.wynik


class TestZaplanujPrzeglad(unittest.IsolatedAsyncioTestCase):
    async def test_konflikt_klucza_to_false_a_inne_bledy_sa_przepuszczane(self) -> None:
        self.assertFalse(await zaplanuj_przeglad(KolejkaPrzegladu(ApiError("E_CONFLICT", "już czeka"))))
        self.assertTrue(await zaplanuj_przeglad(KolejkaPrzegladu({"id": 1})))
        for blad in (ApiError("E_BAD_REQUEST", "zły parametr"), ConnectionError("baza"), RuntimeError("inny")):
            with self.subTest(blad=type(blad).__name__), self.assertRaises(type(blad)):
                await zaplanuj_przeglad(KolejkaPrzegladu(blad))  # zadanie memory.review przejdzie ponowienie


class TestInterwalSync(unittest.IsolatedAsyncioTestCase):
    """sync_interval_s <= 0 wyłącza cykliczny sync integracji (żadnego mail.sync co 1 s)."""

    async def _uruchom_petle(self, ustawienia, sekundy: float) -> KolejkaAtrapa:
        kolejka = KolejkaAtrapa()
        oryginaly = (scheduler.zaplanuj_przeglad, scheduler.KROK_MIN_S, scheduler.DOBA_S)

        async def _bez_przegladu(*_):
            return False

        scheduler.zaplanuj_przeglad, scheduler.KROK_MIN_S, scheduler.DOBA_S = _bez_przegladu, 0.01, 0.05
        self.addCleanup(lambda: setattr(scheduler, "zaplanuj_przeglad", oryginaly[0]))
        self.addCleanup(lambda: setattr(scheduler, "KROK_MIN_S", oryginaly[1]))
        self.addCleanup(lambda: setattr(scheduler, "DOBA_S", oryginaly[2]))
        zadanie = asyncio.create_task(scheduler.petla(kolejka, ustawienia))
        await asyncio.sleep(sekundy)
        zadanie.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await zadanie
        return kolejka

    async def test_interwal_zero_nie_planuje_mail_sync(self) -> None:
        kolejka = await self._uruchom_petle(IntegrationsConfig(sync_interval_s=0.0), 0.2)
        self.assertEqual(kolejka.czekajace, {})

    async def test_interwal_dodatni_planuje_mail_sync(self) -> None:
        kolejka = await self._uruchom_petle(IntegrationsConfig(sync_interval_s=0.02), 0.1)
        self.assertIn("mail.sync", kolejka.czekajace)


class TestSamoleczeniePrzegladu(unittest.IsolatedAsyncioTestCase):
    """Ustalenie „memory.review gubi łańcuch przy błędzie planowania”: planista cyklicznie (przy starcie i raz na dobę) woła zaplanuj_przeglad."""

    async def uruchom_petle(self, zaplanuj, sekundy: float) -> None:
        oryginaly = (scheduler.zaplanuj_przeglad, scheduler.KROK_MIN_S, scheduler.DOBA_S)
        scheduler.zaplanuj_przeglad, scheduler.KROK_MIN_S, scheduler.DOBA_S = zaplanuj, 0.01, 0.05
        self.addCleanup(lambda: setattr(scheduler, "zaplanuj_przeglad", oryginaly[0]))
        self.addCleanup(lambda: setattr(scheduler, "KROK_MIN_S", oryginaly[1]))
        self.addCleanup(lambda: setattr(scheduler, "DOBA_S", oryginaly[2]))
        zadanie = asyncio.create_task(scheduler.petla(KolejkaAtrapa(), IntegrationsConfig(sync_interval_s=0.0)))
        await asyncio.sleep(sekundy)
        zadanie.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await zadanie

    async def test_przeglad_planowany_przy_starcie_i_cyklicznie(self) -> None:
        wywolania: list[int] = []

        async def zaplanuj(kolejka, *_):
            wywolania.append(1)
            return len(wywolania) == 1

        await self.uruchom_petle(zaplanuj, 0.3)
        self.assertGreaterEqual(len(wywolania), 3, "przegląd powinien być planowany przy starcie i co „dobę”")

    async def test_blad_planowania_przegladu_nie_zatrzymuje_petli_i_jest_ponawiany(self) -> None:
        wywolania: list[int] = []

        async def zaplanuj(kolejka, *_):
            wywolania.append(1)
            raise ConnectionError("baza niedostępna")

        await self.uruchom_petle(zaplanuj, 0.2)
        self.assertGreaterEqual(len(wywolania), 2, "po błędzie kolejny obieg ponawia planowanie")


if __name__ == "__main__":
    unittest.main()
