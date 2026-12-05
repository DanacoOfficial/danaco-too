# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_modelgate.py
# Responsibility:   Implements test_modelgate.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy bramy modelu (wariant B) z mockiem procesu Code CLI (mock_model.py) — bez wywołania prawdziwego modelu."""

import sys
import unittest
from pathlib import Path

from danaco_too.config import load_config
from danaco_too.errors import ApiError
from danaco_too.modelgate import (
    LINE_LIMIT_B,
    CodeCliModelGate,
    ModelPolicyError,
    ModelUnavailable,
    create_gate,
    require_gate,
)

MODEL_MOCK = Path(__file__).resolve().parents[3] / "tests" / "integration" / "mocks" / "mock_model.py"


def gate(scenario: str, **configuration) -> CodeCliModelGate:
    variables = {f"DANACO_TOO_{k.upper()}": str(v) for k, v in configuration.items()}
    return CodeCliModelGate(load_config(variables), command=[sys.executable, str(MODEL_MOCK), "--name", scenario])


async def collect(gate_: CodeCliModelGate, prompt: str = "question") -> list:
    return [z async for z in gate_.run(conversation_id="c1", prompt=prompt, resume_session=None)]


class TestModelGate(unittest.IsolatedAsyncioTestCase):
    async def test_stream_greeting_init_fragments_result(self) -> None:
        events = await collect(gate("welcome"))
        kinds = [z.kind for z in events]
        self.assertEqual(kinds[0], "init")
        self.assertEqual(events[0].data["tools"], [])  # Dowód z decyzji „Ścieżka dostępu do modelu” to pusta lista narzędzi.
        self.assertEqual(kinds.count("delta"), 3)
        self.assertEqual("".join(z.text for z in events if z.kind == "delta"), "Dzień dobry, Danaco Official.")
        self.assertEqual(kinds[-1], "result")
        self.assertEqual(events[-1].data["input_tokens"], 12)
        self.assertEqual(events[-1].data["output_tokens"], 6)
        self.assertFalse(events[-1].data["is_error"])

    async def test_cost_and_cache_from_result_event(self) -> None:
        result = (await collect(gate("stream_long")))[-1]
        self.assertAlmostEqual(result.data["cost_usd"], 0.0123)
        self.assertEqual((result.data["cache_read_tokens"], result.data["cache_write_tokens"]), (5, 3))

    async def test_tool_use_is_rejected_and_reported(self) -> None:
        events = await collect(gate("tool_use_delete"))
        rejected = [z for z in events if z.kind == "rejected"]
        self.assertEqual(len(rejected), 1)
        self.assertEqual(rejected[0].data["reason"], "tool_use_rejected")
        self.assertFalse(any(z.kind in ("delta", "final") for z in events))

    async def test_available_tools_abort_session(self) -> None:
        with self.assertRaises(ModelPolicyError):
            await collect(gate("tools_available"))

    async def test_missing_result_is_model_unavailability(self) -> None:
        with self.assertRaises(ModelUnavailable):
            await collect(gate("without_result"))

    async def test_timeout_kills_process(self) -> None:
        with self.assertRaises(ModelUnavailable) as context:
            await collect(gate("suspended", model_timeout_s=0.5))
        self.assertIn("czas", str(context.exception))

    async def test_model_error_passes_as_result_with_flag(self) -> None:
        result = (await collect(gate("error_model")))[-1]
        self.assertEqual(result.kind, "result")
        self.assertTrue(result.data["is_error"])

    async def test_nonexistent_program_to_unavailability(self) -> None:
        invalid = CodeCliModelGate(load_config({}), command=["/nie/ma/takiego/programu"])
        with self.assertRaises(ModelUnavailable):
            await collect(invalid)

    async def test_prompt_goes_to_input_not_arguments(self) -> None:
        """Mock ignoruje wejście, ale polecenie nie może zawierać promptu (treść w wierszu poleceń widać w ps)."""
        b = gate("welcome")
        self.assertNotIn("SECRET-PROMPT", " ".join(b.command))
        await collect(b, prompt="SECRET-PROMPT")


def gate_with_line(length: int) -> CodeCliModelGate:
    """Proces, który po inicjalizacji wypisuje jeden wiersz `assistant` o zadanej długości, a potem wynik."""
    program = (
        "import json,sys\n"
        "sys.stdin.read()\n"
        "print(json.dumps({'type':'system','subtype':'init','tools':[],'session_id':'s'}))\n"
        f"print(json.dumps({{'type':'assistant','message':{{'content':[{{'type':'text','text':'x'*{length}}}]}}}}))\n"
        "print(json.dumps({'type':'result','is_error':False,'session_id':'s'}))\n"
    )
    return CodeCliModelGate(load_config({}), command=[sys.executable, "-c", program])


class TestLongLine(unittest.IsolatedAsyncioTestCase):
    async def test_line_above_64_kib_does_not_end_turn_with_error(self) -> None:
        """Ustalenie „readline() 64 KiB kończy długą turę E_INTERNAL”: domyślny limit readline() (64 KiB) przerywał długą odpowiedź jednym wierszem."""
        events = await collect(gate_with_line(300_000))
        final = [z for z in events if z.kind == "final"]
        self.assertEqual(len(final), 1)
        self.assertEqual(len(final[0].text), 300_000)
        self.assertEqual(events[-1].kind, "result")

    async def test_line_above_limit_is_model_unavailability(self) -> None:
        with self.assertRaises(ModelUnavailable) as context:
            await collect(gate_with_line(LINE_LIMIT_B + 1024))
        self.assertIn("rozmiar", str(context.exception))


def gate_with_tool() -> CodeCliModelGate:
    """Proces, który zgłasza niepustą listę narzędzi w init i wywołuje narzędzie (blok tool_use), potem wynik."""
    program = (
        "import json,sys\n"
        "sys.stdin.read()\n"
        "print(json.dumps({'type':'system','subtype':'init','tools':['mail.send'],'session_id':'s'}))\n"
        "print(json.dumps({'type':'assistant','message':{'content':["
        "{'type':'text','text':'Wysyłam.'},"
        "{'type':'tool_use','id':'t1','name':'mail.send','input':{'to':['a@b']}}]}}))\n"
        "print(json.dumps({'type':'result','is_error':False,'session_id':'s'}))\n"
    )
    return CodeCliModelGate(load_config({}), command=[sys.executable, "-c", program])


class TestOwnerTurn(unittest.IsolatedAsyncioTestCase):
    async def test_in_owner_turn_tools_are_allowed_and_tool_use_passed(self) -> None:
        events = [z async for z in gate_with_tool().run(
            conversation_id="c1", prompt="wyślij", resume_session=None, official_initiated=True)]  # fmt: skip
        init = next(z for z in events if z.kind == "init")
        self.assertEqual(init.data["tools"], ["mail.send"])  # Decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”: lista narzędzi w turze Danaco Official.
        calls = [z for z in events if z.kind == "tool_use"]
        self.assertEqual(len(calls), 1)
        self.assertEqual((calls[0].data["name"], calls[0].data["id"]), ("mail.send", "t1"))
        self.assertEqual(calls[0].data["input"], {"to": ["a@b"]})
        self.assertFalse(any(z.kind == "rejected" for z in events))

    async def test_outside_owner_turn_tools_in_init_abort_session(self) -> None:
        with self.assertRaises(ModelPolicyError):
            [z async for z in gate_with_tool().run(conversation_id="c1", prompt="x", resume_session=None)]


class TestFactory(unittest.TestCase):
    def test_off_mode_does_not_create_gate_and_requirement_reports_503(self) -> None:
        self.assertIsNone(create_gate(load_config({})))
        with self.assertRaises(ApiError) as context:
            require_gate(None)
        self.assertEqual(context.exception.code, "E_MODEL_UNAVAILABLE")

    def test_cli_mode_creates_gate(self) -> None:
        self.assertIsInstance(create_gate(load_config({"DANACO_TOO_MODEL_MODE": "cli"})), CodeCliModelGate)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
