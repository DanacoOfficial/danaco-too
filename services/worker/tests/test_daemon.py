# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/worker/tests/test_daemon.py
# Responsibility:   Implements test_daemon.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Demon workera (atrapy puli i kolejki, bez bazy): awaria zadania roboczego i łagodne zatrzymanie."""

import asyncio
import unittest
from types import SimpleNamespace

try:
    import asyncpg
    from danaco_too.integrations.settings import IntegrationsConfig
    from danaco_too.worker import Worker
    from danaco_too_worker import daemon
except ImportError as error:  # Środowisko nie ma zależności rdzenia (na przykład asyncpg).
    raise unittest.SkipTest(f"brak zależności: {error}") from error


class ConnectionStub:
    async def add_listener(self, channel, call) -> None:
        pass

    async def remove_listener(self, channel, call) -> None:
        pass


class _Context:
    async def __aenter__(self):
        return ConnectionStub()

    async def __aexit__(self, *_):
        return False


class PoolStub:
    def acquire(self):
        return _Context()

    async def fetchval(self, *_):
        return True  # `schedule_review:` zadanie przeglądu już istnieje.


class QueueStub:
    """Kolejka z jednym zadaniem (albo błędem bazy przy pobieraniu); zapisuje wywołania complete/fail."""

    def __init__(self, tasks: list[dict] | None = None, error_claim: Exception | None = None) -> None:
        self.tasks = list(tasks or [])
        self.error_claim = error_claim
        self.pool = PoolStub()
        self.complete_calls: list[tuple] = []
        self.fail_calls: list[tuple] = []

    async def claim(self, worker_id, kinds=None):
        if self.error_claim is not None:
            raise self.error_claim
        return self.tasks.pop(0) if self.tasks else None

    async def complete(self, job_id, worker_id, attempts) -> bool:
        self.complete_calls.append((job_id, worker_id, attempts))
        return True

    async def fail(self, job_id, error, *, worker_id, attempts, retry=True) -> str:
        self.fail_calls.append((job_id, error, retry, worker_id, attempts))
        return "queued"

    async def heartbeat(self, job_id, worker_id) -> bool:
        return True

    async def reclaim_stale(self, timeout_s=600) -> int:
        return 0

    async def enqueue(self, *args, **options):
        return None


def task(number: int = 1) -> dict:
    return {"id": number, "kind": "x", "attempts": 1, "payload": {}}


class TestDaemon(unittest.IsolatedAsyncioTestCase):
    def prepare(self, queue: QueueStub, handler) -> None:
        pool = PoolStub()
        worker = Worker(pool, {"x": handler}, "w-test")
        worker.queue = queue
        original = daemon.build_daemon
        daemon.build_daemon = lambda *_a, **_k: (worker, SimpleNamespace(settings=IntegrationsConfig()))
        self.addCleanup(setattr, daemon, "build_daemon", original)
        self.pool = pool

    async def test_db_failure_in_worker_ends_daemon_with_error(self) -> None:
        async def handler(_):
            pass

        self.prepare(QueueStub(error_claim=asyncpg.PostgresConnectionError("utrata połączenia")), handler)
        stop = asyncio.Event()  # Sygnał nie nadchodzi: demon musi wyjść sam, z błędem.
        with self.assertRaises(daemon.DaemonFailure) as context:
            await asyncio.wait_for(daemon.run(self.pool, None, stop, poll_s=0.05), 5)
        self.assertIn("worker", str(context.exception))
        self.assertIn("PostgresConnectionError", str(context.exception))
        self.assertNotIn("utrata połączenia", str(context.exception), "w komunikacie tylko klasa błędu")

    async def test_stop_during_task_finishes_it_and_releases_daemon(self) -> None:
        queue = QueueStub([task(7)])
        started, can_finish = asyncio.Event(), asyncio.Event()

        async def handler(_):
            started.set()
            await can_finish.wait()

        self.prepare(queue, handler)
        stop = asyncio.Event()
        daemon_task = asyncio.create_task(daemon.run(self.pool, None, stop, poll_s=0.05, stop_time_s=5))
        await asyncio.wait_for(started.wait(), 5)
        stop.set()
        await asyncio.sleep(0.1)
        self.assertFalse(daemon_task.done(), "demon czeka na bieżące zadanie")
        can_finish.set()
        await asyncio.wait_for(daemon_task, 5)
        self.assertEqual(queue.complete_calls, [(7, "w-test", 1)])
        self.assertEqual(queue.fail_calls, [])

    async def test_task_after_stop_time_is_released_by_fail(self) -> None:
        queue = QueueStub([task(9)])
        started = asyncio.Event()

        async def handler(_):
            started.set()
            await asyncio.Event().wait()  # Nigdy się nie kończy.

        self.prepare(queue, handler)
        stop = asyncio.Event()
        daemon_task = asyncio.create_task(daemon.run(self.pool, None, stop, poll_s=0.05, stop_time_s=0.2))
        await asyncio.wait_for(started.wait(), 5)
        stop.set()
        await asyncio.wait_for(daemon_task, 5)
        self.assertEqual(queue.fail_calls, [(9, "interrupted", True, "w-test", 1)], "zadanie nie może wisieć w running")
        self.assertEqual(queue.complete_calls, [])

    async def test_stop_without_tasks_ends_without_error(self) -> None:
        async def handler(_):
            pass

        self.prepare(QueueStub(), handler)
        stop = asyncio.Event()
        daemon_task = asyncio.create_task(daemon.run(self.pool, None, stop, poll_s=30))
        await asyncio.sleep(0.1)
        stop.set()
        await asyncio.wait_for(daemon_task, 5)  # `poll_s=30` s: wyjście następuje dzięki wybudzeniu przez zatrzymaj().


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
