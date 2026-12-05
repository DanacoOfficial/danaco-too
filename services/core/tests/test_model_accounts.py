# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_model_accounts.py
# Responsibility:   Implements test_model_accounts.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy rotacji kont modelu (model_accounts.py): kolejka z pliku stanu, klasyfikacja błędów, przełączenie i zapis stanu."""

import json
import tempfile
import unittest
from pathlib import Path

from danaco_too.model_accounts import AccountQueue, RotatingGate, classify_error
from danaco_too.modelgate import ModelEvent, ModelUnavailable

NOW = 1_800_000_000


def state(accounts: dict, age_s: int = 60) -> dict:
    return {"version": 1, "host": "test", "updated_at": NOW - age_s, "accounts": accounts}


def account(state_: str = "ok", u5: float = 0.1, u7: float = 0.1) -> dict:
    return {"state": state_, "util_5h": u5, "util_7d": u7, "reset": NOW + 3600, "http": 200}


class TestGate:
    """Odtwarza kolejne scenariusze prób: lista list zdarzeń albo wyjątek ModelUnavailable."""

    def __init__(self, attempts: list) -> None:
        self.attempts = list(attempts)
        self.calls = 0
        self.closed = 0

    def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False):
        self.calls += 1
        scenario = self.attempts.pop(0)
        test = self

        async def generator():
            try:
                if isinstance(scenario, Exception):
                    raise scenario
                for z in scenario:
                    yield z
            finally:
                test.closed += 1

        return generator()


def succeeded(text: str = "Dzień dobry.") -> list:
    return [ModelEvent("init", data={"tools": []}), ModelEvent("delta", text=text),
            ModelEvent("result", text=text, data={"is_error": False})]  # fmt: skip


def limit() -> list:
    return [ModelEvent("init", data={"tools": []}),
            ModelEvent("result", text="API Error: 429 rate_limit_error", data={"is_error": True, "api_error_status": 429})]  # fmt: skip


def authentication() -> list:
    return [ModelEvent("init", data={"tools": []}),
            ModelEvent("result", text="OAuth token has expired", data={"is_error": True})]  # fmt: skip


class Base(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.k = Path(self.directory.name)
        self.state_file = self.k / "state.json"
        self.rules_file = self.k / "rules.json"

    def queue(self, data: dict | None = None, rules: dict | None = None) -> AccountQueue:
        if data is not None:
            self.state_file.write_text(json.dumps(data), encoding="utf-8")
        if rules is not None:
            self.rules_file.write_text(json.dumps(rules), encoding="utf-8")
        return AccountQueue(str(self.state_file), str(self.k / "data"), path_rules=str(self.rules_file), now=lambda: NOW)

    async def collect(self, gate: RotatingGate) -> list:
        return [z async for z in gate.run(conversation_id="c1", prompt="question", resume_session="s1")]


class TestClassification(unittest.TestCase):
    def test_status_code(self) -> None:
        self.assertEqual(classify_error({"api_error_status": 429}), "limit")
        self.assertEqual(classify_error({"api_error_status": "401"}), "authentication")
        self.assertEqual(classify_error({"api_error_status": 529}), "limit")

    def test_content(self) -> None:
        self.assertEqual(classify_error({}, "Claude usage limit reached"), "limit")
        self.assertEqual(classify_error({}, "Invalid bearer token"), "authentication")
        self.assertEqual(classify_error({}, "OAuth token has expired"), "authentication")
        self.assertIsNone(classify_error({}, "Przekroczono czas"))
        self.assertIsNone(classify_error(None))


class TestQueue(Base):
    def test_order_available_from_lowest_usage(self) -> None:
        k = self.queue(state({"account-1": account("limited", 1.0, 1.0), "account-2": account(u5=0.7),
                               "account-3": account(u5=0.2), "account-4": account(u5=0.95)}))  # fmt: skip
        accounts, _ = k.read_accounts()
        self.assertEqual([x.name for x in accounts], ["account-3", "account-2", "account-4", "account-1"])
        self.assertEqual(k.attempt_count(5), 2)

    def test_accounts_disabled_by_rules(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}), {"disabled": ["account-1"]})
        snapshot = k.snapshot()
        self.assertEqual(snapshot["available"], 1)
        self.assertEqual(next(q for q in snapshot["queue"] if q["account"] == "account-1")["state"], "disabled")

    def test_missing_state_file_does_not_block(self) -> None:
        k = self.queue()
        self.assertTrue(k.can_invoke())
        self.assertEqual(k.attempt_count(3), 3)
        self.assertEqual(k.snapshot()["mode"], "unknown")

    def test_stale_state_does_not_block(self) -> None:
        k = self.queue(state({"account-1": account("limited", 1, 1)}, age_s=5000))
        self.assertTrue(k.can_invoke())

    def test_snapshot_without_secrets(self) -> None:
        k = self.queue(state({"account-1": account()}))
        text = json.dumps(k.snapshot())
        for forbidden in ("token", "sk-ant", "secrets"):
            self.assertNotIn(forbidden, text)


class TestRotation(Base):
    async def test_switch_after_limit(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account(), "account-3": account()}))
        internal = TestGate([limit(), succeeded()])
        events = await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(internal.calls, 2)
        self.assertEqual([z.kind for z in events], ["init", "delta", "result"])
        self.assertFalse(events[-1].data["is_error"])
        self.assertEqual(internal.closed, 2)  # Przerwana próba jest zamknięta (proces modelu został zabity).
        snapshot = k.snapshot()
        self.assertEqual(snapshot["switches24h"], 1)
        self.assertEqual(snapshot["recent"][0]["class"], "limit")
        saved = json.loads((self.k / "data" / "model-accounts" / "rotation.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["switches"][0]["kind"], "switch")
        self.assertEqual(oct((self.k / "data" / "model-accounts" / "rotation.json").stat().st_mode & 0o777), "0o640")

    async def test_switch_after_authentication_error(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        internal = TestGate([authentication(), succeeded()])
        events = await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(events[-1].kind, "result")
        self.assertEqual(k.snapshot()["recent"][0]["class"], "authentication")

    async def test_account_exhaustion_gives_degraded_mode(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        internal = TestGate([limit(), limit()])
        with self.assertRaises(ModelUnavailable):
            await self.collect(RotatingGate(internal, k, 5))
        self.assertEqual(internal.calls, 2)  # Liczba prób jest równa liczbie dostępnych kont.
        self.assertEqual(k.snapshot()["mode"], "degraded")

    async def test_no_available_accounts_without_call(self) -> None:
        k = self.queue(state({"account-1": account("limited", 1, 1), "account-2": account("invalid")}))
        internal = TestGate([succeeded()])
        with self.assertRaises(ModelUnavailable):
            await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(internal.calls, 0)

    async def test_return_to_normal_mode_after_successful_turn(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        with self.assertRaises(ModelUnavailable):
            await self.collect(RotatingGate(TestGate([limit(), limit()]), k, 2))
        await self.collect(RotatingGate(TestGate([succeeded()]), k, 2))
        self.assertEqual(k.snapshot()["mode"], "normal")

    async def test_no_retry_after_text_sent(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        partial = [ModelEvent("init", data={"tools": []}), ModelEvent("delta", text="Zaczynam"),
                     ModelEvent("result", text="429", data={"is_error": True, "api_error_status": 429})]  # fmt: skip
        internal = TestGate([partial, succeeded()])
        events = await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(internal.calls, 1)  # Klient dostał już tekst: wynik z błędem idzie dalej.
        self.assertTrue(events[-1].data["is_error"])

    async def test_other_error_without_switching(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        other = [ModelEvent("init", data={"tools": []}), ModelEvent("result", text="błąd wewnętrzny", data={"is_error": True})]
        internal = TestGate([other, succeeded()])
        events = await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(internal.calls, 1)
        self.assertTrue(events[-1].data["is_error"])

    async def test_process_crash_before_text_is_retried(self) -> None:
        k = self.queue(state({"account-1": account(), "account-2": account()}))
        internal = TestGate([ModelUnavailable("process"), succeeded()])
        events = await self.collect(RotatingGate(internal, k, 3))
        self.assertEqual(events[-1].kind, "result")
        self.assertEqual(k.snapshot()["recent"][0]["class"], "process")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
