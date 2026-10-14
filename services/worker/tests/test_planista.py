"""Planista workera: zadania cykliczne z kluczem deduplikacji (bez bazy — atrapa kolejki)."""

import unittest

try:
    from danaco_too.errors import ApiError
    from danaco_too.integrations.settings import IntegrationsConfig
    from danaco_too_worker import planista
except ImportError as blad:  # środowisko bez zależności rdzenia (np. danaco-server bez asyncpg)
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
        pierwsze = await planista.zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=True, sprzatanie=True)
        self.assertEqual(pierwsze, ["mail.sync", "calendar.sync", "integrations.cleanup"])
        self.assertEqual(await planista.zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=True, sprzatanie=True), [])
        self.assertTrue(all(z["created_by"] == "system:planista" for z in kolejka.czekajace.values()))

    async def test_bez_kalendarza_i_sprzatania(self) -> None:
        kolejka = KolejkaAtrapa()
        dodane = await planista.zaplanuj_raz(kolejka, IntegrationsConfig(), z_kalendarzem=False, sprzatanie=False)
        self.assertEqual(dodane, ["mail.sync"])


if __name__ == "__main__":
    unittest.main()
