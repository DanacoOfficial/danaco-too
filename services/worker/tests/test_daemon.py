# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Demon workera (atrapy puli i kolejki, bez bazy): awaria zadania roboczego i łagodne zatrzymanie."""

import asyncio
import unittest
from types import SimpleNamespace

try:
    import asyncpg
    from danaco_too.integrations.settings import IntegrationsConfig
    from danaco_too.worker import Worker
    from danaco_too_worker import daemon
except ImportError as blad:  # środowisko bez zależności rdzenia (np. bez asyncpg)
    raise unittest.SkipTest(f"brak zależności: {blad}") from blad


class PolaczenieAtrapa:
    async def add_listener(self, kanal, wywolanie) -> None:
        pass

    async def remove_listener(self, kanal, wywolanie) -> None:
        pass


class _Kontekst:
    async def __aenter__(self):
        return PolaczenieAtrapa()

    async def __aexit__(self, *_):
        return False


class PulaAtrapa:
    def acquire(self):
        return _Kontekst()

    async def fetchval(self, *_):
        return True  # zaplanuj_przeglad: zadanie przeglądu już istnieje


class KolejkaAtrapa:
    """Kolejka z jednym zadaniem (albo błędem bazy przy pobieraniu); zapisuje wywołania complete/fail."""

    def __init__(self, zadania: list[dict] | None = None, blad_claim: Exception | None = None) -> None:
        self.zadania = list(zadania or [])
        self.blad_claim = blad_claim
        self.pula = PulaAtrapa()
        self.complete_wywolania: list[tuple] = []
        self.fail_wywolania: list[tuple] = []

    async def claim(self, worker_id, kinds=None):
        if self.blad_claim is not None:
            raise self.blad_claim
        return self.zadania.pop(0) if self.zadania else None

    async def complete(self, job_id, worker_id, attempts) -> bool:
        self.complete_wywolania.append((job_id, worker_id, attempts))
        return True

    async def fail(self, job_id, error, *, worker_id, attempts, retry=True) -> str:
        self.fail_wywolania.append((job_id, error, retry, worker_id, attempts))
        return "queued"

    async def heartbeat(self, job_id, worker_id) -> bool:
        return True

    async def reclaim_stale(self, timeout_s=600) -> int:
        return 0

    async def enqueue(self, *argumenty, **opcje):
        return None


def zadanie(numer: int = 1) -> dict:
    return {"id": numer, "kind": "x", "attempts": 1, "payload": {}}


class TestDemon(unittest.IsolatedAsyncioTestCase):
    def przygotuj(self, kolejka: KolejkaAtrapa, obsluga) -> None:
        pula = PulaAtrapa()
        worker = Worker(pula, {"x": obsluga}, "w-test")
        worker.kolejka = kolejka
        oryginal = daemon.zbuduj_demona
        daemon.zbuduj_demona = lambda *_a, **_k: (worker, SimpleNamespace(settings=IntegrationsConfig()))
        self.addCleanup(setattr, daemon, "zbuduj_demona", oryginal)
        self.pula = pula

    async def test_awaria_bazy_w_workerze_konczy_demona_bledem(self) -> None:
        async def obsluga(_):
            pass

        self.przygotuj(KolejkaAtrapa(blad_claim=asyncpg.PostgresConnectionError("utrata połączenia")), obsluga)
        zatrzymaj = asyncio.Event()  # sygnał nie nadchodzi: demon musi wyjść sam, z błędem
        with self.assertRaises(daemon.AwariaDemona) as kontekst:
            await asyncio.wait_for(daemon.uruchom(self.pula, None, zatrzymaj, poll_s=0.05), 5)
        self.assertIn("worker", str(kontekst.exception))
        self.assertIn("PostgresConnectionError", str(kontekst.exception))
        self.assertNotIn("utrata połączenia", str(kontekst.exception), "w komunikacie tylko klasa błędu")

    async def test_zatrzymanie_w_trakcie_zadania_konczy_je_i_zwalnia_demona(self) -> None:
        kolejka = KolejkaAtrapa([zadanie(7)])
        rozpoczeto, mozna_konczyc = asyncio.Event(), asyncio.Event()

        async def obsluga(_):
            rozpoczeto.set()
            await mozna_konczyc.wait()

        self.przygotuj(kolejka, obsluga)
        zatrzymaj = asyncio.Event()
        demon_zadanie = asyncio.create_task(daemon.uruchom(self.pula, None, zatrzymaj, poll_s=0.05, czas_zatrzymania_s=5))
        await asyncio.wait_for(rozpoczeto.wait(), 5)
        zatrzymaj.set()
        await asyncio.sleep(0.1)
        self.assertFalse(demon_zadanie.done(), "demon czeka na bieżące zadanie")
        mozna_konczyc.set()
        await asyncio.wait_for(demon_zadanie, 5)
        self.assertEqual(kolejka.complete_wywolania, [(7, "w-test", 1)])
        self.assertEqual(kolejka.fail_wywolania, [])

    async def test_zadanie_po_uplywie_czasu_zatrzymania_jest_zwalniane_przez_fail(self) -> None:
        kolejka = KolejkaAtrapa([zadanie(9)])
        rozpoczeto = asyncio.Event()

        async def obsluga(_):
            rozpoczeto.set()
            await asyncio.Event().wait()  # nigdy się nie kończy

        self.przygotuj(kolejka, obsluga)
        zatrzymaj = asyncio.Event()
        demon_zadanie = asyncio.create_task(daemon.uruchom(self.pula, None, zatrzymaj, poll_s=0.05, czas_zatrzymania_s=0.2))
        await asyncio.wait_for(rozpoczeto.wait(), 5)
        zatrzymaj.set()
        await asyncio.wait_for(demon_zadanie, 5)
        self.assertEqual(kolejka.fail_wywolania, [(9, "przerwane", True, "w-test", 1)], "zadanie nie może wisieć w running")
        self.assertEqual(kolejka.complete_wywolania, [])

    async def test_zatrzymanie_bez_zadan_konczy_sie_bez_bledu(self) -> None:
        async def obsluga(_):
            pass

        self.przygotuj(KolejkaAtrapa(), obsluga)
        zatrzymaj = asyncio.Event()
        demon_zadanie = asyncio.create_task(daemon.uruchom(self.pula, None, zatrzymaj, poll_s=30))
        await asyncio.sleep(0.1)
        zatrzymaj.set()
        await asyncio.wait_for(demon_zadanie, 5)  # poll_s=30 s: wyjście dzięki wybudzeniu przez zatrzymaj()


if __name__ == "__main__":
    unittest.main()
