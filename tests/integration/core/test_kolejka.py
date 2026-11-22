# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kolejka zadań w PostgreSQL: SKIP LOCKED, opóźnienie, próby z odstępem, lista odłożonych, worker, API zatwierdzania."""

import asyncio
import unittest

import asyncpg
from danaco_too.db import init_polaczenia
from danaco_too.errors import ApiError
from danaco_too.queue import JobQueue
from danaco_too.worker import Worker
from pomocnik import BazaTestowa, Srodowisko, wymagaj_bazy


@wymagaj_bazy
class TestKolejkaSkipLocked(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.baza = BazaTestowa()
        cls.baza.utworz()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.baza.usun()

    async def asyncSetUp(self) -> None:
        self.pula = await asyncpg.create_pool(min_size=1, max_size=12, init=init_polaczenia, **self.baza.config.pg_polaczenie())
        self.kolejka = JobQueue(self.pula)
        await self.pula.execute("DELETE FROM jobs")

    async def asyncTearDown(self) -> None:
        await self.pula.close()

    async def test_wielu_workerow_nigdy_nie_pobiera_tego_samego_zadania(self) -> None:
        for i in range(40):
            await self.kolejka.enqueue("rownolegle", {"i": i})

        async def worker(nazwa: str) -> list[int]:
            wziete = []
            while (zadanie := await self.kolejka.claim(nazwa)) is not None:
                wziete.append(zadanie["id"])
                await asyncio.sleep(0.005)  # praca: zadanie pozostaje „running” i blokuje wiersz
                await self.kolejka.complete(zadanie["id"], nazwa, zadanie["attempts"])
            return wziete

        wyniki = await asyncio.gather(*(worker(f"w{i}") for i in range(8)))
        wszystkie = [numer for wynik in wyniki for numer in wynik]
        self.assertEqual(len(wszystkie), 40)
        self.assertEqual(len(set(wszystkie)), 40, "to samo zadanie pobrane przez dwóch workerów")
        self.assertGreater(sum(1 for w in wyniki if w), 1, "pracował tylko jeden worker")
        self.assertEqual(await self.kolejka.counts(), {"done": 40})

    async def test_kolejnosc_wedlug_czasu_i_numeru_oraz_filtr_rodzaju(self) -> None:
        a = await self.kolejka.enqueue("a", delay_s=0)
        b = await self.kolejka.enqueue("b")
        c = await self.kolejka.enqueue("a")
        self.assertEqual((await self.kolejka.claim("w", ["b"]))["id"], b["id"])
        self.assertEqual((await self.kolejka.claim("w", ["a"]))["id"], a["id"])
        self.assertEqual((await self.kolejka.claim("w"))["id"], c["id"])
        self.assertIsNone(await self.kolejka.claim("w"))

    async def test_opoznienie_zadanie_nie_jest_pobierane_przed_czasem(self) -> None:
        zadanie = await self.kolejka.enqueue("pozniej", delay_s=3600)
        self.assertEqual(zadanie["state"], "queued")
        self.assertIsNone(await self.kolejka.claim("w"))
        await self.pula.execute("UPDATE jobs SET run_at = now() WHERE id = $1", zadanie["id"])
        self.assertEqual((await self.kolejka.claim("w"))["id"], zadanie["id"])

    async def test_proby_odstep_i_lista_odlozonych(self) -> None:
        zadanie = await self.kolejka.enqueue("zawodne", max_attempts=3)
        stany = []
        for proba in range(3):
            wziete = await self.kolejka.claim("w")
            self.assertEqual((wziete["id"], wziete["attempts"]), (zadanie["id"], proba + 1))
            stany.append(await self.kolejka.fail(zadanie["id"], f"błąd {proba}", worker_id="w", attempts=wziete["attempts"]))
            if proba < 2:
                odstep = await self.pula.fetchval("SELECT extract(epoch FROM run_at - now()) FROM jobs WHERE id = $1", zadanie["id"])
                self.assertAlmostEqual(odstep, 30 * 2**proba, delta=2)  # 30 s, 60 s — narastający odstęp
                self.assertIsNone(await self.kolejka.claim("w"))
                await self.pula.execute("UPDATE jobs SET run_at = now() WHERE id = $1", zadanie["id"])
        self.assertEqual(stany, ["queued", "queued", "deferred"])
        wiersz = await self.kolejka.get(zadanie["id"])
        self.assertEqual((wiersz["state"], wiersz["last_error"], wiersz["attempts"]), ("deferred", "błąd 2", 3))
        self.assertIsNone(await self.kolejka.claim("w"))

    async def test_blad_bez_ponowien_konczy_sie_failed(self) -> None:
        zadanie = await self.kolejka.enqueue("jednorazowe")
        wziete = await self.kolejka.claim("w")
        stan = await self.kolejka.fail(zadanie["id"], "fatalny", retry=False, worker_id="w", attempts=wziete["attempts"])
        self.assertEqual(stan, "failed")

    async def test_zadanie_utkniete_w_running_wraca_do_kolejki(self) -> None:
        zadanie = await self.kolejka.enqueue("utkniete", max_attempts=2)
        await self.kolejka.claim("martwy-worker")
        self.assertEqual(await self.kolejka.reclaim_stale(timeout_s=600), 0)
        await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", zadanie["id"])
        self.assertEqual(await self.kolejka.reclaim_stale(timeout_s=600), 1)
        self.assertEqual((await self.kolejka.claim("zywy-worker"))["id"], zadanie["id"])
        await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", zadanie["id"])
        await self.kolejka.reclaim_stale(timeout_s=600)
        self.assertEqual((await self.kolejka.get(zadanie["id"]))["state"], "deferred")  # druga próba też padła

    async def test_spoznione_complete_i_fail_nie_nadpisuja_zadania_przejetego(self) -> None:
        zadanie = await self.kolejka.enqueue("przejete", max_attempts=3)
        pierwszy = await self.kolejka.claim("w1")
        await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", zadanie["id"])
        self.assertEqual(await self.kolejka.reclaim_stale(timeout_s=600), 1)
        drugi = await self.kolejka.claim("w2")
        self.assertEqual((drugi["id"], drugi["attempts"]), (zadanie["id"], pierwszy["attempts"] + 1))
        # w1 kończy się z opóźnieniem: ani complete, ani fail nie ruszają zadania, które wykonuje teraz w2
        self.assertFalse(await self.kolejka.complete(zadanie["id"], "w1", pierwszy["attempts"]))
        self.assertEqual(await self.kolejka.fail(zadanie["id"], "spóźniony", worker_id="w1", attempts=pierwszy["attempts"]), "lost")
        # ten sam worker, ale z numerem poprzedniej próby, też jest spóźniony
        self.assertFalse(await self.kolejka.complete(zadanie["id"], "w2", pierwszy["attempts"]))
        wiersz = await self.kolejka.get(zadanie["id"])
        self.assertEqual((wiersz["state"], wiersz["locked_by"]), ("running", "w2"))
        self.assertNotEqual(wiersz["last_error"], "spóźniony")
        self.assertTrue(await self.kolejka.complete(zadanie["id"], "w2", drugi["attempts"]))
        self.assertEqual((await self.kolejka.get(zadanie["id"]))["state"], "done")
        self.assertFalse(await self.kolejka.complete(zadanie["id"], "w2", drugi["attempts"]), "zakończonego zadania nie kończy się drugi raz")

    async def test_heartbeat_przedluza_dzierzawe(self) -> None:
        zadanie = await self.kolejka.enqueue("dlugie")
        await self.kolejka.claim("w1")
        await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", zadanie["id"])
        self.assertFalse(await self.kolejka.heartbeat(zadanie["id"], "inny-worker"))
        self.assertTrue(await self.kolejka.heartbeat(zadanie["id"], "w1"))
        wiek = await self.pula.fetchval("SELECT extract(epoch FROM now() - locked_at) FROM jobs WHERE id = $1", zadanie["id"])
        self.assertLess(wiek, 5)
        await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", zadanie["id"])
        await self.kolejka.heartbeat(zadanie["id"], "w1")
        self.assertEqual(await self.kolejka.reclaim_stale(timeout_s=600), 0, "zadanie z odświeżaną dzierżawą nie jest odbierane")
        await self.pula.execute("UPDATE jobs SET state = 'done' WHERE id = $1", zadanie["id"])
        self.assertFalse(await self.kolejka.heartbeat(zadanie["id"], "w1"), "zakończone zadanie nie ma dzierżawy")

    async def test_reclaim_stale_ustawia_finished_at_przy_wyczerpaniu_prob(self) -> None:
        zadanie = await self.kolejka.enqueue("wyczerpane", max_attempts=2)
        for proba in (1, 2):
            await self.kolejka.claim("martwy")
            await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", zadanie["id"])
            await self.kolejka.reclaim_stale(timeout_s=600)
            wiersz = await self.kolejka.get(zadanie["id"])
            if proba == 1:
                self.assertEqual((wiersz["state"], wiersz["finished_at"]), ("queued", None))
        self.assertEqual(wiersz["state"], "deferred")
        self.assertIsNotNone(wiersz["finished_at"], "odłożone zadanie bez finished_at nigdy nie podlegałoby retencji")

    async def test_worker_zwalnia_zadanie_przy_anulowaniu_i_odswieza_dzierzawe(self) -> None:
        zadanie = await self.kolejka.enqueue("anulowane", max_attempts=3)
        wystartowalo = asyncio.Event()

        async def wisi(_: asyncpg.Record) -> None:
            wystartowalo.set()
            await asyncio.Event().wait()

        worker = Worker(self.pula, {"anulowane": wisi}, "w-anuluj")
        praca = asyncio.create_task(worker.run_once())
        await asyncio.wait_for(wystartowalo.wait(), 5)
        praca.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await praca
        wiersz = await self.kolejka.get(zadanie["id"])
        self.assertEqual((wiersz["state"], wiersz["last_error"], wiersz["locked_by"]), ("queued", "przerwane", None))

    async def test_worker_heartbeat_odswieza_locked_at_w_trakcie_zadania(self) -> None:
        zadanie = await self.kolejka.enqueue("dlugie-zadanie")
        pomiary: list[float] = []

        async def dlugie(wiersz: asyncpg.Record) -> None:
            await self.pula.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", wiersz["id"])
            await asyncio.sleep(0.4)
            pomiary.append(await self.pula.fetchval("SELECT extract(epoch FROM now() - locked_at) FROM jobs WHERE id = $1", wiersz["id"]))

        worker = Worker(self.pula, {"dlugie-zadanie": dlugie}, "w-hb")
        worker.heartbeat_s = 0.05
        self.assertTrue(await worker.run_once())
        self.assertLess(pomiary[0], 5, "heartbeat nie odświeżył locked_at w trakcie zadania")
        self.assertEqual((await self.kolejka.get(zadanie["id"]))["state"], "done")

    async def test_zatrzymany_worker_nie_pobiera_kolejnych_zadan(self) -> None:
        zadanie = await self.kolejka.enqueue("czeka")
        worker = Worker(self.pula, {"czeka": lambda _: asyncio.sleep(0)}, "w-stop")
        worker.zatrzymaj()
        self.assertFalse(await worker.run_once())
        self.assertEqual((await self.kolejka.get(zadanie["id"]))["state"], "queued")

    async def test_zatwierdzenie_i_odrzucenie_maszyna_stanow(self) -> None:
        a = await self.kolejka.enqueue("do-zatwierdzenia", requires_approval=True, delay_s=3600, created_by="device:x")
        self.assertEqual(a["state"], "pending_approval")
        self.assertIsNone(await self.kolejka.claim("w"))  # niezatwierdzone nie jest pobierane
        zatwierdzone = await self.kolejka.approve(a["id"], "device:y")
        self.assertEqual(zatwierdzone["state"], "queued")
        self.assertIsNone(await self.kolejka.claim("w"))  # opóźnienie po zatwierdzeniu = okno „cofnij”
        with self.assertRaises(ApiError) as kontekst:
            await self.kolejka.approve(a["id"], "device:y")
        self.assertEqual(kontekst.exception.code, "E_CONFLICT")
        odrzucone = await self.kolejka.reject(a["id"], "device:y")  # cofnięcie w oknie opóźnienia
        self.assertEqual((odrzucone["state"], odrzucone["decided_by"]), ("rejected", "device:y"))
        b = await self.kolejka.enqueue("juz-dziala")
        await self.kolejka.claim("w")
        with self.assertRaises(ApiError) as kontekst:
            await self.kolejka.reject(b["id"], "device:y")
        self.assertEqual(kontekst.exception.code, "E_CONFLICT")
        with self.assertRaises(ApiError) as kontekst:
            await self.kolejka.approve(999999, "device:y")
        self.assertEqual(kontekst.exception.code, "E_NOT_FOUND")

    async def test_dedupe_i_walidacja(self) -> None:
        await self.kolejka.enqueue("raport", dedupe_key="raport-dzienny")
        with self.assertRaises(ApiError) as kontekst:
            await self.kolejka.enqueue("raport", dedupe_key="raport-dzienny")
        self.assertEqual(kontekst.exception.code, "E_CONFLICT")
        for nazwa, argumenty in {"pusty rodzaj": {"kind": ""}, "opóźnienie": {"kind": "x", "delay_s": -1},
                                 "próby": {"kind": "x", "max_attempts": 0}}.items():  # fmt: skip
            with self.subTest(nazwa), self.assertRaises(ApiError) as kontekst:
                await self.kolejka.enqueue(**argumenty)
            self.assertEqual(kontekst.exception.code, "E_BAD_REQUEST")
        with self.assertRaises(ApiError):
            await self.kolejka.list(state="nieznany")

    async def test_worker_wykonuje_obslugi_ponawia_bledy_i_pomija_nieznane_rodzaje(self) -> None:
        wykonane, proby = [], {"n": 0}

        async def dobra(zadanie: asyncpg.Record) -> None:
            wykonane.append(zadanie["payload"]["x"])

        async def zawodna(zadanie: asyncpg.Record) -> None:
            proby["n"] += 1
            raise RuntimeError("awaria")

        await self.kolejka.enqueue("dobra", {"x": 1})
        await self.kolejka.enqueue("dobra", {"x": 2})
        zle = await self.kolejka.enqueue("zawodna", max_attempts=1)
        obce = await self.kolejka.enqueue("nieobslugiwane")
        worker = Worker(self.pula, {"dobra": dobra, "zawodna": zawodna}, "w-test")
        self.assertEqual(await worker.run_until_empty(), 3)
        self.assertEqual(sorted(wykonane), [1, 2])
        self.assertEqual(proby["n"], 1)
        self.assertEqual((await self.kolejka.get(zle["id"]))["state"], "deferred")
        self.assertEqual((await self.kolejka.get(obce["id"]))["state"], "queued")  # inny worker je obsłuży

    async def test_wstawienie_zadania_wysyla_powiadomienie_listen_notify(self) -> None:
        odebrane = asyncio.Event()
        def wybudz(*_: object) -> None:
            odebrane.set()

        async with self.pula.acquire() as nasluch:
            await nasluch.add_listener("too_jobs", wybudz)
            zadanie = await self.kolejka.enqueue("powiadom")
            await asyncio.wait_for(odebrane.wait(), 5)
            self.assertTrue(odebrane.is_set())
            await nasluch.remove_listener("too_jobs", wybudz)
        self.assertEqual(zadanie["state"], "queued")


@wymagaj_bazy
class TestKolejkaAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_lista_zatwierdzenie_i_odrzucenie_przez_api(self) -> None:
        a = self.u.post("/api/kolejka", {"kind": "wysylka", "title": "Odpowiedź do Ani", "requiresApproval": True, "delaySeconds": 120})
        b = self.u.post("/api/kolejka", {"kind": "wysylka", "title": "Odpowiedź do Basi", "requiresApproval": True})
        self.assertEqual((a.status_code, a.json()["state"]), (201, "pending_approval"))
        oczekujace = self.u.get("/api/kolejka?stan=pending_approval").json()["items"]
        self.assertEqual({z["id"] for z in oczekujace} & {a.json()["id"], b.json()["id"]}, {a.json()["id"], b.json()["id"]})
        zatwierdzone = self.u.post(f"/api/kolejka/{a.json()['id']}/zatwierdz")
        self.assertEqual((zatwierdzone.status_code, zatwierdzone.json()["state"]), (200, "queued"))
        odrzucone = self.u.post(f"/api/kolejka/{b.json()['id']}/odrzuc")
        self.assertEqual(odrzucone.json()["state"], "rejected")
        ponowne = self.u.post(f"/api/kolejka/{b.json()['id']}/zatwierdz")
        self.assertEqual((ponowne.status_code, ponowne.json()["code"]), (409, "E_CONFLICT"))
        self.assertEqual(self.u.post("/api/kolejka/999999/zatwierdz").status_code, 404)
        self.assertEqual(self.u.post("/api/kolejka/abc/odrzuc").status_code, 404)
        opoznienie = self.s.baza.sql("SELECT extract(epoch FROM run_at - now()) AS s FROM jobs WHERE id = $1", a.json()["id"], wartosc=True)
        self.assertGreater(opoznienie, 100)  # 120 s liczone od zatwierdzenia
        self.assertEqual(self.u.get("/api/kolejka?stan=zly").status_code, 400)

    def test_przegladarka_zatwierdza_ale_nie_dodaje_zadan(self) -> None:
        przegladarka = self.s.urzadzenie("browser")
        self.assertEqual(przegladarka.post("/api/kolejka", {"kind": "x"}).status_code, 403)
        zadanie = self.u.post("/api/kolejka", {"kind": "x", "requiresApproval": True}).json()
        self.assertEqual(przegladarka.post(f"/api/kolejka/{zadanie['id']}/zatwierdz").status_code, 200)

    def test_walidacja_tworzenia_zadania(self) -> None:
        for dane in ({}, {"kind": ""}, {"kind": "x", "delaySeconds": -5}, {"kind": "x", "maxAttempts": 99}, {"kind": "x", "payload": "nie obiekt"}):
            with self.subTest(dane=dane):
                self.assertEqual(self.u.post("/api/kolejka", dane).status_code, 400)


if __name__ == "__main__":
    unittest.main()
