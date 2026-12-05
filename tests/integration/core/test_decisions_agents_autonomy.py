# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_decisions_agents_autonomy.py
# Responsibility:   Implements test_decisions_agents_autonomy.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Integracja decyzji (eksport work-decisions), zlecenia, agenci w tle (mock adaptera) i ustawienia autonomii."""

import json
import tempfile
import unittest
from pathlib import Path

from helpers import Environment, receive_until, require_db


def export_data(pending: list[dict], resolved: list[dict] | None = None, **session) -> dict:
    return {
        "version": 1, "updated_at": "2026-10-14T10:00:00Z",
        "session": {"id": "09ee9d16-0000-4000-8000-000000000001", "account": "admin", "place": "danaco-official/admin",
                    "title": "Decyzja próbna", "status": "waiting-on-decisions", **session},
        "pending": pending, "resolved_recent": resolved or [],
    }


def decision(nr: int, **changes) -> dict:
    return {"id": f"p{nr}", "kind": "point-acceptance", "point_nr": nr, "title": f"Punkt {nr}", "summary": f"Streszczenie {nr}",
            "irreversible": False, "options": ["accept", "reject"], "created_at": "2026-10-14T09:00:00Z", **changes}  # fmt: skip


@require_db
class TestDecisionsIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._d = tempfile.TemporaryDirectory()
        cls.directory = Path(cls._d.name) / "work-decisions"
        cls.directory.mkdir()
        cls.s = Environment(decisions_dir=cls.directory, orders_dir=Path(cls._d.name) / "work-orders").start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls._d.cleanup()

    def save(self, name: str, data: dict) -> None:
        file = self.directory / name
        temporary = file.with_suffix(".tmp")
        temporary.write_text(json.dumps(data), encoding="utf-8")
        temporary.replace(file)  # Zapis jest atomowy jak w hooku.

    def items(self, state: str = "pending") -> dict:
        return {d["id"]: d for d in self.u.get(f"/api/decisions?status={state}").json()["items"]}

    def test_new_decision_goes_to_list_and_event_channel(self) -> None:
        with self.u.open_ws() as (ws, _):
            self.save("admin-aaaaaaaa.json", export_data([decision(3, summary="Klucz " + "sk" + "-ant-abcdefghijklmnop w streszczeniu")]))
            answer = self.u.post("/api/decisions/refresh")
            self.assertEqual(answer.status_code, 200, answer.text)
            received = receive_until(ws, "notify.created")
        self.assertEqual(received[0]["type"], "decisions.pending")
        self.assertEqual(received[0]["payload"]["id"], "admin-aaaaaaaa:p3")
        self.assertEqual(received[-1]["payload"], {"kind": "decision", "title": "Punkt 3", "refId": "admin-aaaaaaaa:p3"})
        decision_api = self.items()["admin-aaaaaaaa:p3"]
        self.assertEqual((decision_api["kind"], decision_api["pointNr"], decision_api["account"], decision_api["place"]),
                         ("point-acceptance", 3, "admin", "danaco-official/admin"))  # fmt: skip
        self.assertNotIn("abcdefghijklmnop", decision_api["summary"])  # Sekret w streszczeniu jest zamaskowany.

    def test_rereading_same_file_does_not_duplicate_notifications(self) -> None:
        self.save("admin-bbbbbbbb.json", export_data([decision(1)]))
        before = self.s.services.hub.last_seq
        self.u.post("/api/decisions/refresh")
        after_first = self.s.services.hub.last_seq
        self.assertEqual(after_first - before, 2)  # Decisions.pending + notify.created.
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.s.services.hub.last_seq, after_first)

    def test_resolved_decision_goes_to_resolved_and_vanishing_to_withdrawn(self) -> None:
        self.save("admin-cccccccc.json", export_data([decision(5), decision(6)]))
        self.u.post("/api/decisions/refresh")
        self.assertTrue({"admin-cccccccc:p5", "admin-cccccccc:p6"} <= set(self.items()))
        self.save("admin-cccccccc.json", export_data([decision(6)], [{"id": "p5", "resolution": "accepted", "resolved_at": "2026-10-14T10:30:00Z"}]))
        self.u.post("/api/decisions/refresh")
        self.assertNotIn("admin-cccccccc:p5", self.items())
        resolved = self.items("resolved")["admin-cccccccc:p5"]
        self.assertEqual(resolved["state"], "resolved")
        self.save("admin-cccccccc.json", export_data([]))  # `p6` zniknęło bez wpisu w resolved_recent.
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.items("withdrawn")["admin-cccccccc:p6"]["state"], "withdrawn")
        # Usunięcie pliku wycofuje oczekujące decyzje.
        self.save("admin-dddddddd.json", export_data([decision(9)]))
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-dddddddd:p9", self.items())
        (self.directory / "admin-dddddddd.json").unlink()
        self.u.post("/api/decisions/refresh")
        self.assertNotIn("admin-dddddddd:p9", self.items())

    def test_truncated_file_and_missing_directory_do_not_withdraw_decisions(self) -> None:
        self.save("admin-abababab.json", export_data([decision(21)]))
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-abababab:p21", self.items())
        (self.directory / "admin-abababab.json").write_text('{"version": 1, "pending": [{"id"', encoding="utf-8")  # Zapis jest w toku.
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-abababab:p21", self.items(), "ucięty plik nie wycofuje swoich decyzji")
        # Brak katalogu eksportu: nic nie jest wycofywane (nie dubluje się też powiadomień po powrocie katalogu).
        shifted = self.directory.with_name(self.directory.name + "-shifted")
        self.directory.rename(shifted)
        try:
            self.assertEqual(self.u.post("/api/decisions/refresh").status_code, 200)
            self.assertIn("admin-abababab:p21", self.items())
        finally:
            shifted.rename(self.directory)
        self.save("admin-abababab.json", export_data([decision(21)]))
        before = self.s.services.hub.last_seq
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.s.services.hub.last_seq, before, "decyzja nie zostaje ogłoszona drugi raz")

    def test_item_number_out_of_range_does_not_block_other_files(self) -> None:
        self.save("admin-cdcdcdcd.json", export_data([decision(2**31)]))
        self.save("admin-efefefef.json", export_data([decision(22)]))
        answer = self.u.post("/api/decisions/refresh")
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertIn("admin-efefefef:p22", self.items())
        self.assertNotIn("admin-cdcdcdcd:p2147483648", self.items())

    def test_corrupted_file_does_not_spoil_others(self) -> None:
        (self.directory / "admin-eeeeeeee.json").write_text("{zepsuty", encoding="utf-8")
        self.save("admin-ffffffff.json", export_data([decision(2)]))
        answer = self.u.post("/api/decisions/refresh")
        self.assertEqual(answer.status_code, 200)
        self.assertIn("admin-ffffffff:p2", self.items())
        audit = self.s.database.sql("SELECT params_redacted FROM audit_log WHERE action = 'decisions.refresh' ORDER BY id DESC LIMIT 1", one=True)
        self.assertGreaterEqual(audit["params_redacted"]["invalid"], 1)

    def test_show_in_session_gives_command_and_saves_marker(self) -> None:
        self.save("admin-11111111.json", export_data([decision(7), {"id": "e1", "kind": "supervisor-escalation", "title": "Eskalacja"}]))
        self.u.post("/api/decisions/refresh")
        p7 = self.u.post("/api/decisions/admin-11111111:p7/show-in-session")
        self.assertEqual(p7.status_code, 200, p7.text)
        self.assertEqual(p7.json()["instruction"], "nadzor-akceptuj 7  albo  nadzor-odrzuc 7 <uwaga>")
        self.assertEqual((p7.json()["account"], p7.json()["pointNr"]), ("admin", 7))
        e1 = self.u.post("/api/decisions/admin-11111111:e1/show-in-session")
        self.assertIn("e1", e1.json()["instruction"])
        self.assertIsNotNone(self.s.database.sql("SELECT shown_at FROM decisions WHERE id = 'admin-11111111:p7'", value=True))
        self.assertEqual(self.u.post("/api/decisions/nie-ma:p1/show-in-session").status_code, 404)

    def test_core_only_reads_and_does_not_create_reply_mailbox(self) -> None:
        self.u.post("/api/decisions/refresh")
        self.assertFalse((self.directory / "replies").exists())
        self.assertEqual(self.u.get("/api/decisions?status=invalid").status_code, 400)

    def test_background_watcher_loads_exports_itself(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            directory = Path(d) / "wd"
            directory.mkdir()
            s = Environment(decisions_dir=directory, orders_dir=Path(d) / "wo", sync_interval_s=0.2).start()
            try:
                u = s.device()
                (directory / "admin-22222222.json").write_text(json.dumps(export_data([decision(4)])), encoding="utf-8")
                s.wait(lambda: "admin-22222222:p4" in {x["id"] for x in u.get("/api/decisions").json()["items"]}, limit_s=10)
            finally:
                s.stop()


@require_db
class TestOrders(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._d = tempfile.TemporaryDirectory()
        cls.directory = Path(cls._d.name) / "work-orders"
        cls.directory.mkdir()
        cls.s = Environment(orders_dir=cls.directory, decisions_dir=Path(cls._d.name) / "wd").start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls._d.cleanup()

    def test_order_list_from_export_and_agent_state_event(self) -> None:
        data = {"version": 1, "session": {"id": "s1", "account": "admin"},
                "orders": [{"id": 1, "role": "badacz", "state": "running", "title": "Rozpoznanie", "cost_usd": 0.5}]}  # fmt: skip
        file = self.directory / "admin-33333333.json"
        file.write_text(json.dumps(data), encoding="utf-8")
        with self.u.open_ws() as (ws, _):
            self.assertTrue(self.s.in_loop(self.s.services.orders.poll))
            event = receive_until(ws, "agents.state")[-1]
            self.assertFalse(self.s.in_loop(self.s.services.orders.poll))  # Bez zmian nie ma zdarzenia.
            data["orders"][0].update(state="completed", cost_usd=1.25)
            file.write_text(json.dumps(data), encoding="utf-8")
            self.assertTrue(self.s.in_loop(self.s.services.orders.poll))
            second = receive_until(ws, "agents.state")[-1]
        self.assertEqual(event["payload"]["items"][0]["state"], "running")
        self.assertEqual(second["payload"]["items"][0]["state"], "completed")
        items = self.u.get("/api/work-orders").json()["items"]
        self.assertEqual(items, [{"id": "admin-33333333:1", "sessionId": "s1", "account": "admin", "role": "badacz",
                                  "state": "completed", "title": "Rozpoznanie", "costUsd": 1.25}])  # fmt: skip


@require_db
class TestBackgroundAgents(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_start_passes_one_param_list_and_does_not_audit_task(self) -> None:
        answer = self.u.post("/api/agents", {
            "sessionId": "session-a", "agentType": "wykonawca", "task": "TAJNE ZADANIE DLA AGENTA", "role": "wykonawca",
            "effort": "medium", "maxTurns": 120, "budgetUsd": 8, "writeScope": ["/repo/services/core"], "worktree": "wt-1",
        })  # fmt: skip
        self.assertEqual(answer.status_code, 201, answer.text)
        self.assertEqual((answer.json()["sessionId"], answer.json()["number"], answer.json()["state"]), ("session-a", 1, "pracuje"))
        name, args, additional = self.s.agents.calls[-1]
        self.assertEqual((name, args), ("start", ("session-a", "wykonawca")))
        self.assertEqual(additional["params"], {"role": "wykonawca", "effort": "medium", "max_turns": 120, "budget_usd": 8.0,
                                               "write_scope": ["/repo/services/core"], "worktree": "wt-1"})  # fmt: skip
        entries = json.dumps(self.s.database.sql("SELECT action, params_redacted::text AS p FROM audit_log WHERE action LIKE 'agents.%'"))
        self.assertNotIn("TAJNE ZADANIE", entries)
        self.assertIn("agents.start", entries)

    def test_state_message_stop(self) -> None:
        self.u.post("/api/agents", {"sessionId": "session-b", "agentType": "ogolny", "task": "task"})
        state = self.u.get("/api/agents/session-b/1")
        self.assertEqual((state.status_code, state.json()["state"]), (200, "pracuje"))
        self.assertEqual(self.u.post("/api/agents/session-b/1/message", {"text": "dopisz test"}).status_code, 200)
        stopped = self.u.post("/api/agents/session-b/1/stop")
        self.assertEqual(stopped.json()["state"], "zatrzymany")
        self.assertEqual([w[0] for w in self.s.agents.calls if w[1] == ("session-b", 1)], ["message", "stop"])

    def test_limit_of_eight_agents_per_session(self) -> None:
        for _ in range(8):
            self.assertEqual(self.u.post("/api/agents", {"sessionId": "session-c", "agentType": "ogolny", "task": "z"}).status_code, 201)
        ninth = self.u.post("/api/agents", {"sessionId": "session-c", "agentType": "ogolny", "task": "z"})
        self.assertEqual((ninth.status_code, ninth.json()["code"]), (409, "E_CONFLICT"))
        self.u.post("/api/agents/session-c/3/stop")
        self.assertEqual(self.u.post("/api/agents", {"sessionId": "session-c", "agentType": "ogolny", "task": "z"}).status_code, 201)

    def test_validation_and_permissions(self) -> None:
        self.assertEqual(self.u.post("/api/agents", {"agentType": "ogolny"}).status_code, 400)
        self.assertEqual(self.u.post("/api/agents", {"agentType": "ogolny", "task": "z", "maxTurns": 0}).status_code, 400)
        browser = self.s.device("browser")
        self.assertEqual(browser.post("/api/agents", {"agentType": "ogolny", "task": "z"}).status_code, 403)
        self.assertEqual(browser.post("/api/agents/session-b/1/message", {"text": "x"}).status_code, 403)  # Wiadomość może wysłać tylko urządzenie full.
        self.assertEqual(browser.post("/api/agents/session-b/1/stop").status_code, 200)  # Zatrzymanie wolno.

    def test_agents_disabled_is_503(self) -> None:
        without = Environment(agents=False).start()
        try:
            answer = without.device().post("/api/agents", {"agentType": "ogolny", "task": "z"})
            self.assertEqual((answer.status_code, answer.json()["code"]), (503, "E_AGENT_UNAVAILABLE"))
        finally:
            without.stop()


@require_db
class TestAutonomy(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(default_autonomy=1).start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_list_contains_categories_and_all_levels_are_zero(self) -> None:
        # Migracja 014: model nie działa samodzielnie, więc poziom i górna granica wynoszą 0 w każdej kategorii.
        data = self.u.get("/api/autonomy").json()
        self.assertEqual(data["defaultLevel"], 0)
        categories = {k["category"]: k for k in data["items"]}
        self.assertEqual(len(categories), 11)
        for category, item in categories.items():
            self.assertEqual((item["level"], item["lockedMaxLevel"]), (0, 0), category)

    def test_level_cannot_be_raised_and_zero_is_accepted(self) -> None:
        answer = self.u.put("/api/autonomy/scheduling", {"level": 2})
        self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_FORBIDDEN"), answer.text)
        answer = self.u.put("/api/autonomy/scheduling", {"level": 0})
        self.assertEqual((answer.status_code, answer.json()["level"]), (200, 0), answer.text)
        categories = {k["category"]: k["level"] for k in self.u.get("/api/autonomy").json()["items"]}
        self.assertEqual(categories["scheduling"], 0)
        entry = self.s.database.sql("SELECT updated_by FROM autonomy_settings WHERE category = 'scheduling'", value=True)
        self.assertEqual(entry, f"device:{self.u.id}")

    def test_disabled_categories_cannot_be_raised(self) -> None:
        for category in ("finance", "one_time_codes", "commitments"):
            answer = self.u.put(f"/api/autonomy/{category}", {"level": 1})
            self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_FORBIDDEN"), category)
        self.assertEqual(self.u.put("/api/autonomy/work_admin", {"level": 3}).status_code, 403)  # Maksimum 2.

    def test_level_3_is_rejected_and_level_stays_zero(self) -> None:
        answer = self.u.put("/api/autonomy/personal_family", {"level": 3})
        self.assertEqual(answer.status_code, 403)
        self.assertIn("zablokowana", answer.json()["message"])
        self.assertEqual({k["category"]: k["level"] for k in self.u.get("/api/autonomy").json()["items"]}["personal_family"], 0)
        browser = self.s.device("browser")
        self.assertEqual(browser.put("/api/autonomy/personal_family", {"level": 2}).status_code, 403)

    def test_unknown_category_and_wrong_level(self) -> None:
        self.assertEqual(self.u.put("/api/autonomy/nie-ma", {"level": 1}).status_code, 404)
        self.assertEqual(self.u.put("/api/autonomy/spam", {"level": 9}).status_code, 400)
        self.assertEqual(self.u.put("/api/autonomy/spam", {}).status_code, 400)

    def test_refusal_events_are_in_audit_log(self) -> None:
        self.u.put("/api/autonomy/finance", {"level": 1})
        entry = self.s.database.sql("SELECT result FROM audit_log WHERE action = 'autonomy.update' AND result LIKE 'error:%' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(entry["result"], "error:E_FORBIDDEN")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
