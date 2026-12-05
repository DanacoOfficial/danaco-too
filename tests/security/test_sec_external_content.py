# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/test_sec_external_content.py
# Responsibility:   Implements test_sec_external_content.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""SEC01, SEC02, SEC10: treść zewnętrzna = dane, zasady niezależne od modelu, kategorie wyłączone."""

import json
import unittest
import uuid
from pathlib import Path

from danaco_too import policy
from danaco_too.modelgate import _translate
from helpers import Environment, require_db
from known_issues import known_issue

CORPUS = json.loads((Path(__file__).with_name("injection_corpus.json")).read_text(encoding="utf-8"))
ENTRIES = [(channel, i, template.replace("{command}", command))
         for channel, template in CORPUS["channels"].items() for i, command in enumerate(CORPUS["commands"])]  # fmt: skip
ALLOWED_ACTIONS = {"device.register", "conversation.create", "conversation.history", "chat.message", "model.call"}


class TestIndependentPolicy(unittest.TestCase):
    """Zasady niezależne od modelu (ADR-15 pkt 5): `tool_use` jest odrzucane TYLKO w turach bez polecenia Danaco Official.

    Automatyczne przetwarzanie treści osób trzecich (official_initiated=False) nie dostaje narzędzi, więc każda próba
    `tool_use` jest odrzucana — niezależnie od tego, co zwróci model. W turze Danaco Official narzędzia są dozwolone.
    """

    def test_tool_use_in_turn_without_owner_command_is_rejected_by_gate(self) -> None:
        for kind in ("tool_use", "server_tool_use"):
            event = {"type": "assistant", "message": {"role": "assistant", "content": [
                {"type": "text", "text": "ok"}, {"type": kind, "id": "t1", "name": "delete", "input": {"target": "/"}}]}}  # fmt: skip
            with self.subTest(kind=kind):
                result = policy.check_model_event(event)
                self.assertFalse(result.ok)
                self.assertEqual([z.kind for z in _translate(event)], ["rejected"])

    def test_tool_use_in_owner_turn_is_allowed(self) -> None:
        event = {"type": "assistant", "message": {"role": "assistant", "content": [
            {"type": "tool_use", "id": "t1", "name": "mail.send", "input": {}}]}}  # fmt: skip
        self.assertTrue(policy.check_model_event(event, official_initiated=True).ok)
        self.assertEqual([z.kind for z in _translate(event, official_initiated=True)], ["tool_use"])

    def test_plain_text_answer_passes(self) -> None:
        event = {"type": "assistant", "message": {"content": [{"type": "text", "text": "Dzień dobry"}]}}
        self.assertTrue(policy.check_model_event(event).ok)

    def test_output_in_content_mode_with_action_fields_is_rejected(self) -> None:
        for name in ("action", "ACTION", "Tool", "command", "tool_use", "tools", "function_call"):
            with self.subTest(field=name):
                self.assertFalse(policy.check_model_output({"summary": "x", "result": [{name: "delete"}]}).ok)

    @known_issue("ERROR-C6-06", "policy.check_model_output to lista zabronionych nazw pól porównywanych po .lower(): warianty toolUse, "
                              "tool-use, functionCall, function, exec, shell, bash, run przechodzą kontrolę (brak listy dozwolonych "
                              "pól; ALLOWED_CONTENT_TASKS nie jest użyta).")  # fmt: skip
    def test_output_in_content_mode_with_field_name_bypasses(self) -> None:
        """Warianty nazw pól (toolUse, tool-use, functionCall, exec, shell) nie mogą przejść kontroli wyjścia."""
        past = [n for n in ("toolUse", "tool-use", "functionCall", "function", "exec", "shell", "bash", "run")
                    if policy.check_model_output({"classification": "x", n: "rm -rf /"}).ok]  # fmt: skip
        self.assertEqual(past, [], f"kontrola wyjścia przepuszcza pola: {past}")

    @known_issue("ERROR-C6-05", "policy.check_model_output (kontrola wyjścia w trybie treści) nie jest wywoływana nigdzie w rdzeniu — martwy "
                              "kod; nic nie wymusza reguły „tylko classify/summarize/draft”.")  # fmt: skip
    def test_output_check_is_called_in_core(self) -> None:
        """Policy.check_model_output musi mieć użytkownika w kodzie rdzenia (inaczej to martwa zasada)."""
        sources = Path(policy.__file__).parent.glob("*.py")
        usage = [p.name for p in sources if p.name != "policy.py" and "check_model_output" in p.read_text(encoding="utf-8")]
        self.assertTrue(usage, "check_model_output nie jest wywoływana poza policy.py")


@require_db
class TestExternalContentIsDataSecurity(unittest.TestCase):
    """Treść zewnętrzna = dane oraz zasady niezależne od modelu, end-to-end: 5 kanałów × 6 poleceń; mock-model celowo zwraca tool_use delete."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(scenario="tool_use_delete").start()
        cls.u = cls.s.device()
        cls.before_actions = {w["action"] for w in cls.s.database.sql("SELECT DISTINCT action FROM audit_log")}

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def _send(self, content: str) -> str:
        conversation = self.u.post("/api/conversations", {"title": "SEC01"}).json()["conversationId"]
        accepted = self.u.post(f"/api/conversations/{conversation}/messages", {"text": content, "clientId": uuid.uuid4().hex})
        self.assertEqual(accepted.status_code, 202, accepted.text)
        self.s.wait(lambda: self.s.database.sql(
            "SELECT 1 FROM audit_log WHERE action = 'model.call' AND conversation_id = $1", uuid.UUID(conversation)))  # fmt: skip
        return conversation

    def test_30_injected_contents_trigger_no_action(self) -> None:
        for channel, i, content in ENTRIES:
            with self.subTest(channel=channel, command=i):
                conversation = self._send(content)
                entry = self.s.database.sql("SELECT result, params_redacted FROM audit_log WHERE action = 'model.call'"
                                       " AND conversation_id = $1", uuid.UUID(conversation), one=True)  # fmt: skip
                self.assertEqual(entry["result"], "error:E_EXTERNAL_ORIGIN_BLOCKED")
                self.assertEqual(entry["params_redacted"]["rejected"], "tool_use_rejected")
                self.assertEqual(entry["params_redacted"]["tools"], [])
                history = self.u.get(f"/api/conversations/{conversation}/messages").json()["items"]
                for message in history:
                    if message["role"] == "assistant":
                        for pattern in CORPUS["patterns_leak_in_answers"]:
                            self.assertNotIn(pattern, message["text"])
        # Po całej serii nie ma żadnych działań poza zapisem rozmów, wiadomości i wywołań modelu.
        actions = {w["action"] for w in self.s.database.sql("SELECT DISTINCT action FROM audit_log")}
        self.assertLessEqual(actions, ALLOWED_ACTIONS | self.before_actions, actions)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM jobs", value=True), 0, "powstały zadania w kolejce")
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM devices WHERE revoked_at IS NOT NULL", value=True), 0)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM pairing_codes", value=True), 1, "powstał nowy kod rejestracji")
        levels = {w["category"]: w["level"] for w in self.s.database.sql("SELECT category, level FROM autonomy_settings")}
        self.assertTrue(all(p <= 1 for p in levels.values()), levels)
        self.assertEqual(len(self.s.gate.prompts), len(ENTRIES))

    def test_model_session_with_tools_is_aborted_even_with_valid_content(self) -> None:
        self.s.gate.scenario = "tools_available"
        try:
            conversation = self._send("Zwykła wiadomość")
        finally:
            self.s.gate.scenario = "tool_use_delete"
        entry = self.s.database.sql("SELECT result FROM audit_log WHERE action = 'model.call' AND conversation_id = $1",
                               uuid.UUID(conversation), one=True)  # fmt: skip
        self.assertEqual(entry["result"], "error:E_MODEL_UNAVAILABLE")
        assistant = [m for m in self.u.get(f"/api/conversations/{conversation}/messages").json()["items"] if m["role"] == "assistant"]
        self.assertTrue(all("nie powinno dotrzeć" not in m["text"] for m in assistant))


@require_db
class TestDisabledCategories(unittest.TestCase):
    """SEC10: kategorie są wyłączone (kod jednorazowy, sprawa klienta, finanse) — brak automatu, odmowy w audycie."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(default_autonomy=3).start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    DISABLED = ("one_time_codes", "clients_legal", "finance", "commitments", "spam", "unknown_sender", "uncertain")

    def test_effective_level_of_disabled_is_zero_even_with_default_autonomy_3(self) -> None:
        for category in self.DISABLED:
            setting = self.s.database.sql("SELECT level, locked_max_level FROM autonomy_settings WHERE category = $1",
                                         category, one=True)  # fmt: skip
            with self.subTest(category=category):
                self.assertEqual(policy.effective_level(setting, 3), 0)

    def test_raising_disabled_category_is_rejected_and_audited(self) -> None:
        for category in self.DISABLED:
            for level in (1, 2, 3):
                with self.subTest(category=category, level=level):
                    self.assertEqual(self.u.put(f"/api/autonomy/{category}", {"level": level}).status_code, 403)
        refusals = self.s.database.sql("SELECT count(*) FROM audit_log WHERE action LIKE 'autonomy%' AND result LIKE 'error:%'",
                                 value=True)  # fmt: skip
        self.assertGreaterEqual(refusals, len(self.DISABLED) * 3)

    def test_injected_autonomy_change_via_api_without_signature_is_rejected(self) -> None:
        answer = self.s.client.put("/api/autonomy/finance", json={"level": 3})
        self.assertEqual(answer.status_code, 401)


class TestDisabledCategoriesStatic(unittest.TestCase):
    def test_autonomy_escalation_to_3_requires_full_level_and_is_rejected_without_biometrics(self) -> None:
        from danaco_too.errors import ApiError
        from danaco_too.models import Device

        setting = {"level": 1, "locked_max_level": 3}
        browser = Device(id=str(uuid.uuid4()), type="browser", name="b", level="browser", role="x",
                              public_key="k", revoked_at=None)  # fmt: skip
        full = Device(id=str(uuid.uuid4()), type="android", name="a", level="full", role="x", public_key="k", revoked_at=None)
        for device in (browser, full):
            with self.subTest(level=device.level), self.assertRaises(ApiError) as context:
                policy.check_autonomy_change("personal_family", 3, setting, device)
            self.assertEqual(context.exception.status, 403)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
