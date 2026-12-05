# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_conversation_tools.py
# Responsibility:   Implements test_conversation_tools.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Pętla wywołań narzędzi w turze Danaco Official (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): model, następnie rdzeń wykonuje, następnie wynik, następnie model (bez bazy)."""

import unittest
import uuid

try:
    from danaco_too.config import load_config
    from danaco_too.conversation import ConversationService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import ModelEvent
    from danaco_too.tools import ToolExecutor

    MISSING = None
except ImportError as error:
    MISSING = error

CONVERSATION = str(uuid.uuid4())
DEVICE = str(uuid.uuid4())


class PoolStub:
    async def fetchrow(self, sql, *p):
        if "INSERT INTO messages" in sql:
            return {"id": uuid.uuid4()}
        return {"id": p[0] if p else CONVERSATION, "model_session_id": None}

    async def execute(self, sql, *p):
        return "OK"


class AuditStub:
    def __init__(self):
        self.entries = []

    async def record(self, *a, **k):
        self.entries.append((a, k))


class ToolGate:
    """Pierwszy przebieg: model wywołuje narzędzie. Drugi przebieg (po wyniku narzędzia): odpowiada tekstem."""

    def __init__(self):
        self.passes = 0
        self.prompts = []
        self.owner_flags = []

    async def run(self, *, conversation_id, prompt, resume_session, official_initiated=False):
        self.passes += 1
        self.prompts.append(prompt)
        self.owner_flags.append(official_initiated)
        yield ModelEvent("init", data={"tools": ["memory.search"] if official_initiated else []})
        if self.passes == 1:
            yield ModelEvent("tool_use", data={"id": "t1", "name": "memory.search", "input": {"query": "notes"}})
            yield ModelEvent("result", data={"session_id": "s1"})
        else:
            yield ModelEvent("delta", text="Znalazłem notatki.")
            yield ModelEvent("result", data={"session_id": "s1"})


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestLoopTools(unittest.IsolatedAsyncioTestCase):
    async def test_model_calls_tool_and_core_executes_it_and_returns_result(self) -> None:
        executed = []

        async def handler(args, actor, conversation_id):
            executed.append((args, actor))
            return {"items": [{"text": "notatka 1"}]}

        hub = EventHub()
        start = hub.last_seq
        tools = ToolExecutor({"memory.search": handler})
        services = ConversationService(PoolStub(), load_config({}), hub, AuditStub(),
                                     ToolGate(), tools)  # fmt: skip
        await services._execute_turn(CONVERSATION, "znajdź notatki", "c1", DEVICE)

        gate = services.gate
        self.assertEqual(gate.passes, 2)  # Model wywołał narzędzie, dostał wynik, odpowiedział.
        self.assertTrue(all(gate.owner_flags))  # To jest tura Danaco Official.
        self.assertEqual(len(executed), 1)
        self.assertEqual(executed[0][0], {"query": "notes"})
        self.assertEqual(executed[0][1], f"device:{DEVICE}")
        # Wynik narzędzia trafił do modelu w drugim promptcie.
        self.assertIn("notatka 1", gate.prompts[1])
        # Użytkownik dostał tekst odpowiedzi i zakończenie tury.
        events = hub.replay_since(start)
        text = "".join(e["payload"]["text"] for e in events if e["type"] == "chat.chunk")
        self.assertEqual(text, "Znalazłem notatki.")
        ends = [e for e in events if e["type"] == "chat.end"]
        self.assertEqual(ends[-1]["payload"]["reason"], "complete")

    async def test_without_tool_executor_turn_does_not_loop(self) -> None:
        hub = EventHub()
        services = ConversationService(PoolStub(), load_config({}), hub, AuditStub(), ToolGate())
        await services._execute_turn(CONVERSATION, "x", "c1", DEVICE)
        self.assertEqual(services.gate.passes, 1)  # `tool_use` jest zignorowane, bo brakuje wykonawcy.


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
