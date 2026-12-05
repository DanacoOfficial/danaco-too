# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_queue.py
# Responsibility:   Implements test_queue.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kolejka zadań w PostgreSQL: SKIP LOCKED, opóźnienie, próby z odstępem, lista odłożonych, worker, API zatwierdzania."""

import asyncio
import unittest

import asyncpg
from danaco_too.db import init_connections
from danaco_too.errors import ApiError
from danaco_too.queue import JobQueue
from danaco_too.worker import Worker
from helpers import Environment, TestDatabase, require_db


@require_db
class TestQueueSkipLocked(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.database = TestDatabase()
        cls.database.create()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.database.remove()

    async def asyncSetUp(self) -> None:
        self.pool = await asyncpg.create_pool(min_size=1, max_size=12, init=init_connections, **self.database.config.pg_connection())
        self.queue = JobQueue(self.pool)
        await self.pool.execute("DELETE FROM jobs")

    async def asyncTearDown(self) -> None:
        await self.pool.close()

    async def test_many_workers_never_fetch_the_same_task(self) -> None:
        for i in range(40):
            await self.queue.enqueue("parallel", {"i": i})

        async def worker(name: str) -> list[int]:
            taken = []
            while (task := await self.queue.claim(name)) is not None:
                taken.append(task["id"])
                await asyncio.sleep(0.005)  # Praca: zadanie pozostaje „running” i blokuje wiersz.
                await self.queue.complete(task["id"], name, task["attempts"])
            return taken

        results = await asyncio.gather(*(worker(f"w{i}") for i in range(8)))
        all_items = [number for result in results for number in result]
        self.assertEqual(len(all_items), 40)
        self.assertEqual(len(set(all_items)), 40, "to samo zadanie pobrane przez dwóch workerów")
        self.assertGreater(sum(1 for w in results if w), 1, "pracował tylko jeden worker")
        self.assertEqual(await self.queue.counts(), {"done": 40})

    async def test_order_by_time_and_number_and_kind_filter(self) -> None:
        a = await self.queue.enqueue("a", delay_s=0)
        b = await self.queue.enqueue("b")
        c = await self.queue.enqueue("a")
        self.assertEqual((await self.queue.claim("w", ["b"]))["id"], b["id"])
        self.assertEqual((await self.queue.claim("w", ["a"]))["id"], a["id"])
        self.assertEqual((await self.queue.claim("w"))["id"], c["id"])
        self.assertIsNone(await self.queue.claim("w"))

    async def test_delay_task_is_not_fetched_before_time(self) -> None:
        task = await self.queue.enqueue("later", delay_s=3600)
        self.assertEqual(task["state"], "queued")
        self.assertIsNone(await self.queue.claim("w"))
        await self.pool.execute("UPDATE jobs SET run_at = now() WHERE id = $1", task["id"])
        self.assertEqual((await self.queue.claim("w"))["id"], task["id"])

    async def test_attempts_interval_and_deferred_list(self) -> None:
        task = await self.queue.enqueue("unreliable", max_attempts=3)
        states = []
        for attempt in range(3):
            taken = await self.queue.claim("w")
            self.assertEqual((taken["id"], taken["attempts"]), (task["id"], attempt + 1))
            states.append(await self.queue.fail(task["id"], f"błąd {attempt}", worker_id="w", attempts=taken["attempts"]))
            if attempt < 2:
                interval = await self.pool.fetchval("SELECT extract(epoch FROM run_at - now()) FROM jobs WHERE id = $1", task["id"])
                self.assertAlmostEqual(interval, 30 * 2**attempt, delta=2)  # Odstęp narasta: 30 s, 60 s.
                self.assertIsNone(await self.queue.claim("w"))
                await self.pool.execute("UPDATE jobs SET run_at = now() WHERE id = $1", task["id"])
        self.assertEqual(states, ["queued", "queued", "deferred"])
        line = await self.queue.get(task["id"])
        self.assertEqual((line["state"], line["last_error"], line["attempts"]), ("deferred", "błąd 2", 3))
        self.assertIsNone(await self.queue.claim("w"))

    async def test_error_without_retries_ends_failed(self) -> None:
        task = await self.queue.enqueue("onetime")
        taken = await self.queue.claim("w")
        state = await self.queue.fail(task["id"], "fatal", retry=False, worker_id="w", attempts=taken["attempts"])
        self.assertEqual(state, "failed")

    async def test_task_stuck_in_running_returns_to_queue(self) -> None:
        task = await self.queue.enqueue("stuck", max_attempts=2)
        await self.queue.claim("dead-worker")
        self.assertEqual(await self.queue.reclaim_stale(timeout_s=600), 0)
        await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", task["id"])
        self.assertEqual(await self.queue.reclaim_stale(timeout_s=600), 1)
        self.assertEqual((await self.queue.claim("zywy-worker"))["id"], task["id"])
        await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", task["id"])
        await self.queue.reclaim_stale(timeout_s=600)
        self.assertEqual((await self.queue.get(task["id"]))["state"], "deferred")  # Druga próba też padła.

    async def test_late_complete_and_fail_do_not_overwrite_taken_over_task(self) -> None:
        task = await self.queue.enqueue("takeover", max_attempts=3)
        first = await self.queue.claim("w1")
        await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", task["id"])
        self.assertEqual(await self.queue.reclaim_stale(timeout_s=600), 1)
        second = await self.queue.claim("w2")
        self.assertEqual((second["id"], second["attempts"]), (task["id"], first["attempts"] + 1))
        # `w1` kończy się z opóźnieniem: ani complete, ani fail nie ruszają zadania, które wykonuje teraz w2.
        self.assertFalse(await self.queue.complete(task["id"], "w1", first["attempts"]))
        self.assertEqual(await self.queue.fail(task["id"], "spóźniony", worker_id="w1", attempts=first["attempts"]), "lost")
        # Ten sam worker, ale z numerem poprzedniej próby, też jest spóźniony.
        self.assertFalse(await self.queue.complete(task["id"], "w2", first["attempts"]))
        line = await self.queue.get(task["id"])
        self.assertEqual((line["state"], line["locked_by"]), ("running", "w2"))
        self.assertNotEqual(line["last_error"], "spóźniony")
        self.assertTrue(await self.queue.complete(task["id"], "w2", second["attempts"]))
        self.assertEqual((await self.queue.get(task["id"]))["state"], "done")
        self.assertFalse(await self.queue.complete(task["id"], "w2", second["attempts"]), "zakończonego zadania nie kończy się drugi raz")

    async def test_heartbeat_extends_lease(self) -> None:
        task = await self.queue.enqueue("long")
        await self.queue.claim("w1")
        await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", task["id"])
        self.assertFalse(await self.queue.heartbeat(task["id"], "other-worker"))
        self.assertTrue(await self.queue.heartbeat(task["id"], "w1"))
        age = await self.pool.fetchval("SELECT extract(epoch FROM now() - locked_at) FROM jobs WHERE id = $1", task["id"])
        self.assertLess(age, 5)
        await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", task["id"])
        await self.queue.heartbeat(task["id"], "w1")
        self.assertEqual(await self.queue.reclaim_stale(timeout_s=600), 0, "zadanie z odświeżaną dzierżawą nie jest odbierane")
        await self.pool.execute("UPDATE jobs SET state = 'done' WHERE id = $1", task["id"])
        self.assertFalse(await self.queue.heartbeat(task["id"], "w1"), "zakończone zadanie nie ma dzierżawy")

    async def test_reclaim_stale_sets_finished_at_when_attempts_exhausted(self) -> None:
        task = await self.queue.enqueue("exhausted", max_attempts=2)
        for attempt in (1, 2):
            await self.queue.claim("dead")
            await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", task["id"])
            await self.queue.reclaim_stale(timeout_s=600)
            line = await self.queue.get(task["id"])
            if attempt == 1:
                self.assertEqual((line["state"], line["finished_at"]), ("queued", None))
        self.assertEqual(line["state"], "deferred")
        self.assertIsNotNone(line["finished_at"], "odłożone zadanie bez finished_at nigdy nie podlegałoby retencji")

    async def test_worker_releases_task_on_cancel_and_refreshes_lease(self) -> None:
        task = await self.queue.enqueue("cancelled", max_attempts=3)
        started = asyncio.Event()

        async def hangs(_: asyncpg.Record) -> None:
            started.set()
            await asyncio.Event().wait()

        worker = Worker(self.pool, {"cancelled": hangs}, "in-cancel")
        work = asyncio.create_task(worker.run_once())
        await asyncio.wait_for(started.wait(), 5)
        work.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await work
        line = await self.queue.get(task["id"])
        self.assertEqual((line["state"], line["last_error"], line["locked_by"]), ("queued", "interrupted", None))

    async def test_worker_heartbeat_refreshes_locked_at_during_task(self) -> None:
        task = await self.queue.enqueue("long-task")
        measurements: list[float] = []

        async def long(line: asyncpg.Record) -> None:
            await self.pool.execute("UPDATE jobs SET locked_at = now() - interval '9 minutes' WHERE id = $1", line["id"])
            await asyncio.sleep(0.4)
            measurements.append(await self.pool.fetchval("SELECT extract(epoch FROM now() - locked_at) FROM jobs WHERE id = $1", line["id"]))

        worker = Worker(self.pool, {"long-task": long}, "w-hb")
        worker.heartbeat_s = 0.05
        self.assertTrue(await worker.run_once())
        self.assertLess(measurements[0], 5, "heartbeat nie odświeżył locked_at w trakcie zadania")
        self.assertEqual((await self.queue.get(task["id"]))["state"], "done")

    async def test_stopped_worker_does_not_fetch_further_tasks(self) -> None:
        task = await self.queue.enqueue("waiting")
        worker = Worker(self.pool, {"waiting": lambda _: asyncio.sleep(0)}, "w-stop")
        worker.stop()
        self.assertFalse(await worker.run_once())
        self.assertEqual((await self.queue.get(task["id"]))["state"], "queued")

    async def test_approval_and_rejection_state_machine(self) -> None:
        a = await self.queue.enqueue("to-approval", requires_approval=True, delay_s=3600, created_by="device:x")
        self.assertEqual(a["state"], "pending_approval")
        self.assertIsNone(await self.queue.claim("w"))  # Niezatwierdzone nie jest pobierane.
        approved = await self.queue.approve(a["id"], "device:y")
        self.assertEqual(approved["state"], "queued")
        self.assertIsNone(await self.queue.claim("w"))  # Opóźnienie po zatwierdzeniu jest oknem „cofnij”.
        with self.assertRaises(ApiError) as context:
            await self.queue.approve(a["id"], "device:y")
        self.assertEqual(context.exception.code, "E_CONFLICT")
        rejected = await self.queue.reject(a["id"], "device:y")  # Cofnięcie następuje w oknie opóźnienia.
        self.assertEqual((rejected["state"], rejected["decided_by"]), ("rejected", "device:y"))
        b = await self.queue.enqueue("already-works")
        await self.queue.claim("w")
        with self.assertRaises(ApiError) as context:
            await self.queue.reject(b["id"], "device:y")
        self.assertEqual(context.exception.code, "E_CONFLICT")
        with self.assertRaises(ApiError) as context:
            await self.queue.approve(999999, "device:y")
        self.assertEqual(context.exception.code, "E_NOT_FOUND")

    async def test_dedupe_and_validation(self) -> None:
        await self.queue.enqueue("report", dedupe_key="report-daily")
        with self.assertRaises(ApiError) as context:
            await self.queue.enqueue("report", dedupe_key="report-daily")
        self.assertEqual(context.exception.code, "E_CONFLICT")
        for name, args in {"pusty rodzaj": {"kind": ""}, "opóźnienie": {"kind": "x", "delay_s": -1},
                                 "próby": {"kind": "x", "max_attempts": 0}}.items():  # fmt: skip
            with self.subTest(name), self.assertRaises(ApiError) as context:
                await self.queue.enqueue(**args)
            self.assertEqual(context.exception.code, "E_BAD_REQUEST")
        with self.assertRaises(ApiError):
            await self.queue.list(state="unknown")

    async def test_worker_executes_handlers_retries_errors_and_skips_unknown_kinds(self) -> None:
        executed, attempts = [], {"n": 0}

        async def good(task: asyncpg.Record) -> None:
            executed.append(task["payload"]["x"])

        async def flaky(task: asyncpg.Record) -> None:
            attempts["n"] += 1
            raise RuntimeError("failure")

        await self.queue.enqueue("good", {"x": 1})
        await self.queue.enqueue("good", {"x": 2})
        invalid = await self.queue.enqueue("unreliable", max_attempts=1)
        foreign_items = await self.queue.enqueue("unsupported")
        worker = Worker(self.pool, {"good": good, "unreliable": flaky}, "w-test")
        self.assertEqual(await worker.run_until_empty(), 3)
        self.assertEqual(sorted(executed), [1, 2])
        self.assertEqual(attempts["n"], 1)
        self.assertEqual((await self.queue.get(invalid["id"]))["state"], "deferred")
        self.assertEqual((await self.queue.get(foreign_items["id"]))["state"], "queued")  # Inny worker je obsłuży.

    async def test_task_insert_sends_listen_notify_notification(self) -> None:
        received = asyncio.Event()
        def wake(*_: object) -> None:
            received.set()

        async with self.pool.acquire() as listener:
            await listener.add_listener("too_jobs", wake)
            task = await self.queue.enqueue("notify")
            await asyncio.wait_for(received.wait(), 5)
            self.assertTrue(received.is_set())
            await listener.remove_listener("too_jobs", wake)
        self.assertEqual(task["state"], "queued")


@require_db
class TestQueueApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_list_approval_and_rejection_via_api(self) -> None:
        a = self.u.post("/api/queue", {"kind": "wysylka", "title": "Odpowiedź do Ani", "requiresApproval": True, "delaySeconds": 120})
        b = self.u.post("/api/queue", {"kind": "wysylka", "title": "Odpowiedź do Basi", "requiresApproval": True})
        self.assertEqual((a.status_code, a.json()["state"]), (201, "pending_approval"))
        pending = self.u.get("/api/queue?status=pending_approval").json()["items"]
        self.assertEqual({z["id"] for z in pending} & {a.json()["id"], b.json()["id"]}, {a.json()["id"], b.json()["id"]})
        approved = self.u.post(f"/api/queue/{a.json()['id']}/approve")
        self.assertEqual((approved.status_code, approved.json()["state"]), (200, "queued"))
        rejected = self.u.post(f"/api/queue/{b.json()['id']}/reject")
        self.assertEqual(rejected.json()["state"], "rejected")
        repeated_items = self.u.post(f"/api/queue/{b.json()['id']}/approve")
        self.assertEqual((repeated_items.status_code, repeated_items.json()["code"]), (409, "E_CONFLICT"))
        self.assertEqual(self.u.post("/api/queue/999999/approve").status_code, 404)
        self.assertEqual(self.u.post("/api/queue/abc/reject").status_code, 404)
        delay = self.s.database.sql("SELECT extract(epoch FROM run_at - now()) AS s FROM jobs WHERE id = $1", a.json()["id"], value=True)
        self.assertGreater(delay, 100)  # Liczy się 120 s od zatwierdzenia.
        self.assertEqual(self.u.get("/api/queue?status=invalid").status_code, 400)

    def test_browser_approves_but_does_not_add_tasks(self) -> None:
        browser = self.s.device("browser")
        self.assertEqual(browser.post("/api/queue", {"kind": "x"}).status_code, 403)
        task = self.u.post("/api/queue", {"kind": "x", "requiresApproval": True}).json()
        self.assertEqual(browser.post(f"/api/queue/{task['id']}/approve").status_code, 200)

    def test_task_creation_validation(self) -> None:
        for data in ({}, {"kind": ""}, {"kind": "x", "delaySeconds": -5}, {"kind": "x", "maxAttempts": 99}, {"kind": "x", "payload": "nie obiekt"}):
            with self.subTest(data=data):
                self.assertEqual(self.u.post("/api/queue", data).status_code, 400)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
