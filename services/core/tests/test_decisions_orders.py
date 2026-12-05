# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_decisions_orders.py
# Responsibility:   Implements test_decisions_orders.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy czytników eksportów decyzji i zleceń (katalog tymczasowy) oraz zgodności ze schematem decisions-v1."""

import asyncio
import json
import os
import tempfile
import types
import unittest
from pathlib import Path

try:
    from danaco_too import decisions, orders

    MISSING = None
except ImportError as error:  # Brak pydantic/asyncpg.
    MISSING = error

SCHEMA = Path(__file__).resolve().parents[3] / "contracts" / "schemas" / "decisions-v1.schema.json"


def export_data(**changes) -> dict:
    data = {
        "version": 1,
        "updated_at": "2026-10-14T10:00:00Z",
        "session": {"id": "09ee9d16-0000-4000-8000-000000000001", "account": "admin", "place": "danaco-official/admin",
                    "title": "Decyzja próbna", "status": "waiting-on-decisions"},
        "pending": [
            {"id": "p3", "kind": "point-acceptance", "point_nr": 3, "title": "Punkt 3", "summary": "Streszczenie",
             "irreversible": False, "options": ["accept", "reject"], "created_at": "2026-10-14T09:00:00Z"},
        ],
        "resolved_recent": [{"id": "p2", "resolution": "accepted", "resolved_at": "2026-10-14T08:00:00Z"}],
    }
    data.update(changes)
    return data


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestDecisionReader(unittest.TestCase):
    def setUp(self) -> None:
        self._k = tempfile.TemporaryDirectory()
        self.addCleanup(self._k.cleanup)
        self.directory = Path(self._k.name)

    def save(self, name: str, content) -> Path:
        file = self.directory / name
        file.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")
        return file

    def test_valid_file_is_loaded_with_key_from_name(self) -> None:
        self.save("admin-09ee9d16.json", export_data())
        result, rejected = decisions.load_exports(self.directory)
        self.assertEqual(rejected, 0)
        self.assertEqual([k for k, _ in result], ["admin-09ee9d16"])
        e = result[0][1]
        self.assertEqual((e.session.account, e.pending[0].point_nr, e.pending[0].kind), ("admin", 3, "point-acceptance"))
        self.assertEqual(e.resolved_recent[0].resolution, "accepted")

    def test_unknown_fields_and_unknown_kinds_are_tolerated(self) -> None:
        data = export_data()
        data["new_field_v1_1"] = {"x": 1}
        data["pending"][0]["kind"] = "kind-from-future"
        data["pending"][0]["extra"] = True
        self.save("admin-aaaaaaaa.json", data)
        result, rejected = decisions.load_exports(self.directory)
        self.assertEqual((len(result), rejected), (1, 0))
        self.assertEqual(result[0][1].pending[0].kind, "kind-from-future")

    def test_corrupted_files_are_skipped_and_counted(self) -> None:
        self.save("admin-11111111.json", "{to nie jest json")
        self.save("admin-22222222.json", export_data(version=2))
        self.save("admin-33333333.json", {"version": 1, "pending": "nie lista"})
        self.save("admin-44444444.json", export_data(pending=[{"kind": "plan"}]))  # Brakuje id decyzji.
        self.save("zly nazwa.json", export_data())
        self.save("admin-55555555.json", export_data())
        result, rejected = decisions.load_exports(self.directory)
        self.assertEqual([k for k, _ in result], ["admin-55555555"])
        self.assertEqual(rejected, 5)

    def test_links_directories_and_other_extensions_are_ignored(self) -> None:
        target = self.save("admin-66666666.json", export_data())
        os.symlink(target, self.directory / "admin-77777777.json")
        (self.directory / "replies").mkdir()  # Wersja 2 — katalog odpowiedzi nie jest czytany ani tworzony.
        self.save("notatka.txt", "x")
        result, rejected = decisions.load_exports(self.directory)
        self.assertEqual([k for k, _ in result], ["admin-66666666"])
        self.assertEqual(rejected, 1)
        self.assertFalse((self.directory / "replies" / "x").exists())

    def test_too_large_file_is_rejected(self) -> None:
        self.save("admin-88888888.json", export_data(updated_at="x" * (decisions.FILE_LIMIT_B + 10)))
        result, rejected = decisions.load_exports(self.directory)
        self.assertEqual((result, rejected), ([], 1))

    def test_missing_directory_is_empty_result(self) -> None:
        self.assertEqual(decisions.load_exports(self.directory / "nie-ma"), ([], 0))

    def test_resolution_instruction_points_to_session_commands(self) -> None:
        self.assertEqual(
            decisions.resolution_instruction({"point_nr": 3, "kind": "x", "decision_id": "p3"}),
            "nadzor-akceptuj 3  albo  nadzor-odrzuc 3 <uwaga>",
        )
        self.assertIn("plan", decisions.resolution_instruction({"point_nr": None, "kind": "plan", "decision_id": "e1"}))
        self.assertIn("e1", decisions.resolution_instruction({"point_nr": None, "kind": "limit", "decision_id": "e1"}))

    @unittest.skipUnless(SCHEMA.is_file(), "brak schematu")
    def test_sample_export_matches_schema(self) -> None:
        try:
            import jsonschema
        except ImportError:
            self.skipTest("brak biblioteki jsonschema")
        schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
        jsonschema.Draft202012Validator.check_schema(schema)
        validator = jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker())
        validator.validate(export_data())
        invalid = export_data()
        invalid["pending"][0]["summary"] = "x" * 301
        with self.assertRaises(jsonschema.ValidationError):
            validator.validate(invalid)
        invalid = export_data(version=2)
        with self.assertRaises(jsonschema.ValidationError):
            validator.validate(invalid)

    @unittest.skipUnless(SCHEMA.is_file(), "brak schematu")
    def test_schema_has_contract_keys_and_reader_accepts_them(self) -> None:
        schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
        self.assertEqual(set(schema["required"]), {"version", "updated_at", "session", "pending", "resolved_recent"})
        self.assertIn("work-decisions", schema["description"])  # To jest opis ścieżki eksportu.
        self.save("admin-99999999.json", export_data())
        self.assertEqual(len(decisions.load_exports(self.directory)[0]), 1)


class ConnectionStub:
    """Rejestruje polecenia SQL zamiast łączyć się z bazą (synchronizacja decyzji bez PostgreSQL)."""

    def __init__(self, commands: list[tuple[str, tuple]]) -> None:
        self.commands = commands

    async def fetchval(self, sql: str, *params):
        return None

    async def fetchrow(self, sql: str, *params):
        return {"id": params[0], "kind": "k", "title": "t", "summary": "s", "state": "pending", "point_nr": params[9],
                "irreversible": False, "account": None, "place": None, "session_title": None, "first_seen_at": None}  # fmt: skip

    async def fetch(self, sql: str, *params):
        return []

    async def execute(self, sql: str, *params) -> str:
        self.commands.append((sql, params))
        return "UPDATE 0"

    def transaction(self):
        return _Context(None)


class _Context:
    def __init__(self, value) -> None:
        self.value = value

    async def __aenter__(self):
        return self.value

    async def __aexit__(self, *_):
        return False


class PoolStub:
    def __init__(self) -> None:
        self.commands: list[tuple[str, tuple]] = []

    def acquire(self):
        return _Context(ConnectionStub(self.commands))

    def withdrawals(self) -> list[tuple]:
        return [params for sql, params in self.commands if "'withdrawn'" in sql and "ANY" in sql]


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestSyncWithdrawal(unittest.TestCase):
    """Ustalenia „Brak katalogu / zły plik wycofuje decyzje i dubluje powiadomienia” oraz „Błąd decyzji blokuje orders.odpytaj i reclaim_stale”: wycofanie zależy od obecności pliku, nie od poprawności jego treści."""

    def setUp(self) -> None:
        self._k = tempfile.TemporaryDirectory()
        self.addCleanup(self._k.cleanup)
        self.directory = Path(self._k.name)
        self.pool = PoolStub()

    def synchronize(self, directory=None):
        return asyncio.run(decisions.synchronize(self.pool, directory or self.directory))

    def test_missing_directory_withdraws_nothing(self) -> None:
        result = self.synchronize(self.directory / "nie-ma")
        self.assertEqual((result.files, result.withdrawn_items), (0, 0))
        self.assertEqual(self.pool.withdrawals(), [])

    def test_truncated_file_does_not_withdraw_its_decisions(self) -> None:
        (self.directory / "admin-11111111.json").write_text('{"version": 1, "pend', encoding="utf-8")
        result = self.synchronize()
        self.assertEqual((result.files, result.invalid), (0, 1))
        (withdrawal,) = self.pool.withdrawals()
        self.assertEqual(withdrawal, (["admin-11111111"],))  # Klucz uszkodzonego pliku jest chroniony.

    def test_present_file_list_does_not_depend_on_validity(self) -> None:
        (self.directory / "admin-22222222.json").write_text(json.dumps(export_data(pending=[])), encoding="utf-8")
        (self.directory / "admin-23232323.json").write_text("{zepsuty", encoding="utf-8")
        self.assertEqual(decisions.export_names(self.directory), {"admin-22222222", "admin-23232323"})
        self.assertIsNone(decisions.export_names(self.directory / "nie-ma"))

    def test_item_number_out_of_range_breaks_only_its_file(self) -> None:
        invalid = export_data()
        invalid["pending"][0]["point_nr"] = 2**31
        (self.directory / "admin-33333333.json").write_text(json.dumps(invalid), encoding="utf-8")
        (self.directory / "admin-44444444.json").write_text(json.dumps(export_data()), encoding="utf-8")
        result = self.synchronize()
        self.assertEqual((result.files, result.invalid, result.new_count), (1, 1, 1))
        (withdrawal,) = self.pool.withdrawals()
        self.assertEqual(sorted(withdrawal[0]), ["admin-33333333", "admin-44444444"])

    def test_item_number_at_range_boundary(self) -> None:
        file = self.directory / "admin-55555555.json"
        for number, rejected in ((0, 0), (2**31 - 1, 0), (-1, 1), (2**31, 1)):
            data = export_data()
            data["pending"][0]["point_nr"] = number
            file.write_text(json.dumps(data), encoding="utf-8")
            self.assertEqual(decisions.load_exports(self.directory)[1], rejected, number)

    def test_too_deep_json_is_invalid_file_not_exception(self) -> None:
        (self.directory / "admin-66666666.json").write_text("[" * 200_000, encoding="utf-8")
        self.assertEqual(decisions.load_exports(self.directory), ([], 1))


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestWatcherLoop(unittest.IsolatedAsyncioTestCase):
    """Ustalenie „Błąd decyzji blokuje orders.odpytaj i reclaim_stale”: każdy krok pętli obserwatora ma własny try/except; powtarzalny błąd jest logowany rzadko."""

    def setUp(self) -> None:
        from danaco_too import services

        self.services = services
        self.service = types.SimpleNamespace(_last_step_log={})

    async def step(self, name, fn) -> None:
        await self.services.Services._watcher_step(self.service, name, fn)

    async def test_error_in_one_step_does_not_block_others(self) -> None:
        executed = []

        async def decisions():
            raise RuntimeError("zły plik")

        def orders():
            executed.append("orders")

        async def queue():
            executed.append("reclaim_stale")

        with self.assertLogs("danaco_too.services", level="ERROR"):
            await self.step("decisions", decisions)
        await self.step("orders", orders)  # Krok synchroniczny też jest obsługiwany.
        await self.step("queue.reclaim_stale", queue)
        self.assertEqual(executed, ["orders", "reclaim_stale"])

    async def test_repeated_error_is_logged_no_more_than_once_per_minute(self) -> None:
        async def invalid():
            raise RuntimeError("powtarza się")

        with self.assertLogs("danaco_too.services", level="ERROR") as log:
            for _ in range(5):
                await self.step("decisions", invalid)
            self.assertEqual(len(log.records), 1)
            await self.step("orders", invalid)  # Osobny krok ma własny limit.
            self.assertEqual(len(log.records), 2)
            self.service._last_step_log["decisions"] -= self.services.STEP_LOG_INTERVAL_S + 1
            await self.step("decisions", invalid)
            self.assertEqual(len(log.records), 3)

    async def test_cancellation_passes_through_step(self) -> None:
        async def cancelled():
            raise asyncio.CancelledError

        with self.assertRaises(asyncio.CancelledError):
            await self.step("decisions", cancelled)


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestOrderReader(unittest.TestCase):
    def setUp(self) -> None:
        self._k = tempfile.TemporaryDirectory()
        self.addCleanup(self._k.cleanup)
        self.directory = Path(self._k.name)

    def save(self, name: str, data) -> None:
        (self.directory / name).write_text(json.dumps(data), encoding="utf-8")

    def orders(self, state: str = "running", cost: float = 1.5) -> dict:
        return {"version": 1, "session": {"id": "s", "account": "admin"},
                "orders": [{"id": 1, "role": "wykonawca", "state": state, "title": "Zadanie", "cost_usd": cost}]}  # fmt: skip

    def test_reading_orders_normalizes_to_ordersinfo(self) -> None:
        self.save("admin-aaaaaaaa.json", self.orders())
        self.save("admin-bbbbbbbb.json", {"version": 3, "orders": []})  # Zła wersja powoduje pominięcie.
        items = orders.load_orders(self.directory)
        self.assertEqual(items, [{"id": "admin-aaaaaaaa:1", "sessionId": "s", "account": "admin", "role": "wykonawca",
                                  "state": "running", "title": "Zadanie", "costUsd": 1.5}])  # fmt: skip

    def test_missing_directory_is_empty_list(self) -> None:
        self.assertEqual(orders.load_orders(self.directory / "nie-ma"), [])

    def test_state_hash_reacts_to_state_and_cost_change(self) -> None:
        a = orders.state_hash([{"id": "x", "state": "running", "costUsd": 1.0}])
        self.assertEqual(a, orders.state_hash([{"id": "x", "state": "running", "costUsd": 1.0}]))
        self.assertNotEqual(a, orders.state_hash([{"id": "x", "state": "completed", "costUsd": 1.0}]))
        self.assertNotEqual(a, orders.state_hash([{"id": "x", "state": "running", "costUsd": 2.0}]))


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
