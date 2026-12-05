# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/worker/tests/test_scheduler.py
# Responsibility:   Implements test_scheduler.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Planista workera: zadania cykliczne z kluczem deduplikacji (bez bazy — atrapa kolejki)."""

import asyncio
import unittest

try:
    from danaco_too.errors import ApiError
    from danaco_too.integrations.settings import IntegrationsConfig
    from danaco_too.memory_review import schedule_review
    from danaco_too_worker import scheduler
except ImportError as error:  # środowisko bez zależności rdzenia (np. bez asyncpg)
    raise unittest.SkipTest(f"brak zależności: {error}") from error


class QueueStub:
    def __init__(self) -> None:
        self.waiting: dict[str, dict] = {}

    async def enqueue(self, kind, payload=None, *, title=None, dedupe_key=None, created_by="system", **_):
        if dedupe_key in self.waiting:
            raise ApiError("E_CONFLICT", "Takie zadanie już czeka w kolejce.")
        self.waiting[dedupe_key] = {"kind": kind, "created_by": created_by, "title": title}


class TestScheduler(unittest.IsolatedAsyncioTestCase):
    async def test_creates_tasks_and_skips_already_pending(self) -> None:
        queue = QueueStub()
        settings = IntegrationsConfig()
        first = await scheduler.schedule_once(queue, settings, with_calendar=True, cleanup=True)
        self.assertEqual(first, ["mail.sync", "calendar.sync", "integrations.cleanup"])
        self.assertEqual(await scheduler.schedule_once(queue, settings, with_calendar=True, cleanup=True), [])
        self.assertTrue(all(z["created_by"] == "system:scheduler" for z in queue.waiting.values()))

    async def test_without_calendar_and_cleanup(self) -> None:
        queue = QueueStub()
        added = await scheduler.schedule_once(queue, IntegrationsConfig(), with_calendar=False, cleanup=False)
        self.assertEqual(added, ["mail.sync"])


class ReviewQueue:
    """Kolejka, w której schedule_review nie widzi czekającego przeglądu, a enqueue kończy się zadanym wynikiem."""

    def __init__(self, result) -> None:
        self.result = result
        self.pool = self

    async def fetchval(self, *_):
        return False

    async def enqueue(self, *args, **options):
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


class TestScheduleReview(unittest.IsolatedAsyncioTestCase):
    async def test_key_conflict_is_false_and_other_errors_pass_through(self) -> None:
        self.assertFalse(await schedule_review(ReviewQueue(ApiError("E_CONFLICT", "już czeka"))))
        self.assertTrue(await schedule_review(ReviewQueue({"id": 1})))
        for error in (ApiError("E_BAD_REQUEST", "zły parametr"), ConnectionError("database"), RuntimeError("other")):
            with self.subTest(error=type(error).__name__), self.assertRaises(type(error)):
                await schedule_review(ReviewQueue(error))  # zadanie memory.review przejdzie ponowienie


class TestIntervalSync(unittest.IsolatedAsyncioTestCase):
    """sync_interval_s <= 0 wyłącza cykliczny sync integracji (żadnego mail.sync co 1 s)."""

    async def _run_loop(self, settings, seconds: float) -> QueueStub:
        queue = QueueStub()
        originals = (scheduler.schedule_review, scheduler.STEP_MIN_S, scheduler.DAY_S)

        async def _without_review(*_):
            return False

        scheduler.schedule_review, scheduler.STEP_MIN_S, scheduler.DAY_S = _without_review, 0.01, 0.05
        self.addCleanup(lambda: setattr(scheduler, "schedule_review", originals[0]))
        self.addCleanup(lambda: setattr(scheduler, "STEP_MIN_S", originals[1]))
        self.addCleanup(lambda: setattr(scheduler, "DAY_S", originals[2]))
        task = asyncio.create_task(scheduler.loop(queue, settings))
        await asyncio.sleep(seconds)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        return queue

    async def test_zero_interval_does_not_schedule_mail_sync(self) -> None:
        queue = await self._run_loop(IntegrationsConfig(sync_interval_s=0.0), 0.2)
        self.assertEqual(queue.waiting, {})

    async def test_positive_interval_schedules_mail_sync(self) -> None:
        queue = await self._run_loop(IntegrationsConfig(sync_interval_s=0.02), 0.1)
        self.assertIn("mail.sync", queue.waiting)


class TestReviewSelfHealing(unittest.IsolatedAsyncioTestCase):
    """Ustalenie „memory.review gubi łańcuch przy błędzie planowania”: planista cyklicznie (przy starcie i raz na dobę) woła schedule_review."""

    async def run_loop(self, schedule, seconds: float) -> None:
        originals = (scheduler.schedule_review, scheduler.STEP_MIN_S, scheduler.DAY_S)
        scheduler.schedule_review, scheduler.STEP_MIN_S, scheduler.DAY_S = schedule, 0.01, 0.05
        self.addCleanup(lambda: setattr(scheduler, "schedule_review", originals[0]))
        self.addCleanup(lambda: setattr(scheduler, "STEP_MIN_S", originals[1]))
        self.addCleanup(lambda: setattr(scheduler, "DAY_S", originals[2]))
        task = asyncio.create_task(scheduler.loop(QueueStub(), IntegrationsConfig(sync_interval_s=0.0)))
        await asyncio.sleep(seconds)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task

    async def test_review_scheduled_at_start_and_cyclically(self) -> None:
        calls: list[int] = []

        async def schedule(queue, *_):
            calls.append(1)
            return len(calls) == 1

        await self.run_loop(schedule, 0.3)
        self.assertGreaterEqual(len(calls), 3, "przegląd powinien być planowany przy starcie i co „dobę”")

    async def test_review_scheduling_error_does_not_stop_loop_and_is_retried(self) -> None:
        calls: list[int] = []

        async def schedule(queue, *_):
            calls.append(1)
            raise ConnectionError("baza niedostępna")

        await self.run_loop(schedule, 0.2)
        self.assertGreaterEqual(len(calls), 2, "po błędzie kolejny obieg ponawia planowanie")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
