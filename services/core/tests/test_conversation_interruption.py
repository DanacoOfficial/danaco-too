# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_conversation_interruption.py
# Responsibility:   Implements test_conversation_interruption.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Przerywanie tur rozmowy (bez bazy i procesu modelu): tura aktywna, tura czekająca na blokadę, zamknięcie usługi."""

import asyncio
import unittest
import uuid

try:
    from danaco_too.config import load_config
    from danaco_too.conversation import ConversationService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import ModelEvent

    MISSING = None
except ImportError as error:  # Środowisko nie ma zależności rdzenia.
    MISSING = error

CONVERSATION = str(uuid.uuid4())
DEVICE = str(uuid.uuid4())


class PoolStub:
    async def fetchrow(self, sql: str, *params):
        if "INSERT INTO messages" in sql:
            return {"id": uuid.uuid4()}
        return {"id": params[0], "model_session_id": None}

    async def execute(self, sql: str, *params) -> str:
        return "OK"


class AuditStub:
    def __init__(self) -> None:
        self.entries: list[tuple] = []

    async def record(self, *args, **params) -> None:
        self.entries.append((args, params))


class BlockingGate:
    """Model, który po inicjalizacji czeka bez końca (do przerwania)."""

    def __init__(self) -> None:
        self.started = asyncio.Event()
        self.runs = 0

    async def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False):
        self.runs += 1
        yield ModelEvent("init", data={"tools": []})
        self.started.set()
        await asyncio.Event().wait()


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestTurnInterruption(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.hub = EventHub()
        self.audit = AuditStub()
        self.gate = BlockingGate()
        self.services = ConversationService(PoolStub(), load_config({}), self.hub, self.audit, self.gate)
        self.start = self.hub.last_seq

    def finish(self) -> dict[str, str]:
        """`correlationId` prowadzi do reason ze zdarzeń chat.end."""
        return {
            e.get("correlationId", ""): e["payload"]["reason"]
            for e in self.hub.replay_since(self.start) if e["type"] == "chat.end"
        }

    async def two_turns(self) -> tuple[asyncio.Task, asyncio.Task]:
        a = self.services._run_turn(CONVERSATION, "A", "ca", DEVICE)
        await asyncio.wait_for(self.gate.started.wait(), 5)  # A trzyma blokadę rozmowy.
        b = self.services._run_turn(CONVERSATION, "B", "cb", DEVICE)
        await asyncio.sleep(0.05)  # B czeka na blokadę.
        self.assertEqual(self.gate.runs, 1)
        return a, b

    async def test_cancel_interrupts_active_and_waiting_turn_with_chat_end(self) -> None:
        a, b = await self.two_turns()
        self.assertTrue(self.services.cancel(CONVERSATION))
        await asyncio.wait_for(asyncio.gather(a, b), 5)
        self.assertEqual(self.finish(), {"ca": "interrupted", "cb": "interrupted"})
        self.assertEqual(self.gate.runs, 1, "przerwana tura B nie może wystartować po zwolnieniu blokady")
        self.assertFalse(self.services._interrupted, "znaczniki przerwania nie mogą zostawać po zakończeniu tur")
        audit_results = [w[0][3] for w in self.audit.entries if w[0][1] == "model.call"]
        self.assertEqual(audit_results, ["interrupted", "interrupted"])

    async def test_interrupting_waiting_turn_does_not_block_subsequent_cancel(self) -> None:
        a, b = await self.two_turns()
        # Przerwana tylko B (czekająca): A działa dalej, a B zamyka odpowiedź zdarzeniem chat.end.
        self.services._interrupted.add(b)
        b.cancel()
        await asyncio.wait_for(b, 5)
        self.assertEqual(self.finish(), {"cb": "interrupted"})
        self.assertFalse(a.done())
        self.assertFalse(self.services._interrupted)
        # Kolejne cancel() nadal działa i przerywa A.
        self.assertTrue(self.services.cancel(CONVERSATION))
        await asyncio.wait_for(a, 5)
        self.assertEqual(self.finish(), {"ca": "interrupted", "cb": "interrupted"})
        self.assertFalse(self.services.cancel(CONVERSATION), "nic już nie trwa")

    async def test_after_interruption_new_turn_can_be_interrupted_again(self) -> None:
        a, b = await self.two_turns()
        self.assertTrue(self.services.cancel(CONVERSATION))
        await asyncio.wait_for(asyncio.gather(a, b), 5)
        self.gate.started.clear()
        c = self.services._run_turn(CONVERSATION, "C", "cc", DEVICE)
        await asyncio.wait_for(self.gate.started.wait(), 5)
        self.assertTrue(self.services.cancel(CONVERSATION))
        await asyncio.wait_for(c, 5)
        self.assertEqual(self.finish()["cc"], "interrupted")

    async def test_service_shutdown_is_not_user_interruption(self) -> None:
        a, b = await self.two_turns()
        await asyncio.wait_for(self.services.shutdown(), 5)
        self.assertTrue(a.cancelled() and b.cancelled())
        self.assertEqual(self.finish(), {})  # Shutdown nie publikuje chat.end(interrupted).
        self.assertFalse(self.services._interrupted)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
