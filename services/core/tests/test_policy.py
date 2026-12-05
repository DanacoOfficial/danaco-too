# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_policy.py
# Responsibility:   Implements test_policy.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy modułu zasad: poziomy działań, macierz urządzeń, autonomia, treść zewnętrzna = dane."""

import unittest
from typing import ClassVar

from danaco_too import policy
from danaco_too.errors import ApiError
from danaco_too.models import Device


def device(level: str) -> Device:
    return Device(id="d", type="android" if level == "full" else "browser", name="n", level=level, role="none",
                  public_key="k")  # fmt: skip


class TestAuthorization(unittest.TestCase):
    def test_every_action_has_level_from_plan(self) -> None:
        for action, (level, _) in policy.ACTIONS.items():
            self.assertIn(level, ("read", "change", "critical"), action)

    def test_full_device_can_do_everything_from_matrix(self) -> None:
        for action in policy.ACTIONS:
            self.assertEqual(policy.authorize(device("full"), action), policy.action_level(action))

    def test_browser_reads_writes_to_memory_and_converses(self) -> None:
        for action in ("conversation.history", "chat.message", "memory.write", "memory.search", "queue.approve"):
            policy.authorize(device("browser"), action)

    def test_browser_does_not_execute_critical_or_management_actions(self) -> None:
        for action in ("device.revoke", "memory.delete_hard", "autonomy.level3", "device.pair_start", "agents.start",
                      "queue.enqueue", "autonomy.update", "agents.message"):  # fmt: skip
            with self.subTest(action=action), self.assertRaises(ApiError) as context:
                policy.authorize(device("browser"), action)
            self.assertEqual(context.exception.code, "E_FORBIDDEN")

    def test_device_revocation_is_change_without_confirmation_and_exec_run_is_critical(self) -> None:
        # Odwołanie skradzionego urządzenia nie może czekać na biometrię (tak jak access.revoke); wciąż tylko dla `full`.
        self.assertEqual(policy.ACTIONS["device.revoke"], ("change", True))
        self.assertEqual(policy.ACTIONS["access.revoke"], ("change", True))
        self.assertEqual(policy.require_confirmation(device("full"), "device.revoke", {}), "none")
        # To jest wykonanie polecenia: klasyfikacja audytu bez trasy HTTP.
        self.assertEqual(policy.ACTIONS["exec.run"], ("critical", True))
        self.assertEqual(policy.action_level("exec.run"), "critical")

    def test_critical_actions_require_confirmation(self) -> None:
        for action in ("access.add", "memory.delete_hard", "exec.run", "autonomy.level3"):
            with self.subTest(action=action), self.assertRaises(ApiError) as context:
                policy.require_confirmation(device("full"), action, {"id": "x"})
            self.assertEqual(context.exception.code, "E_CONFIRMATION_REQUIRED")

    def test_unknown_action_is_rejected(self) -> None:
        with self.assertRaises(ApiError):
            policy.authorize(device("full"), "system.wszystko")


class TestAutonomy(unittest.TestCase):
    SETTING: ClassVar[dict[str, int]] = {"level": 1, "locked_max_level": 2}

    def test_effective_level_is_minimum_with_lock(self) -> None:
        self.assertEqual(policy.effective_level({"level": 3, "locked_max_level": 2}, 1), 2)
        self.assertEqual(policy.effective_level({"level": 2, "locked_max_level": 0}, 1), 0)
        self.assertEqual(policy.effective_level(None, 1), 1)

    def test_change_within_bounds_allowed(self) -> None:
        self.assertEqual(policy.check_autonomy_change("work_admin", 2, self.SETTING, device("full")), "autonomy.update")
        policy.check_autonomy_change("work_admin", 0, self.SETTING, device("full"))

    def test_above_category_maximum_forbidden(self) -> None:
        with self.assertRaises(ApiError) as context:
            policy.check_autonomy_change("finance", 1, {"level": 0, "locked_max_level": 0}, device("full"))
        self.assertEqual(context.exception.code, "E_FORBIDDEN")

    def test_level_3_is_critical_and_unavailable_in_current_release(self) -> None:
        for level in ("full", "browser"):
            with self.assertRaises(ApiError) as context:
                policy.check_autonomy_change("personal_family", 3, {"level": 1, "locked_max_level": 3}, device(level))
            self.assertEqual(context.exception.code, "E_FORBIDDEN")
            if level == "full":
                self.assertIn("biometr", context.exception.message)

    def test_unknown_category_and_level_out_of_range(self) -> None:
        with self.assertRaises(ApiError) as context:
            policy.check_autonomy_change("nie-ma", 1, None, device("full"))
        self.assertEqual(context.exception.code, "E_NOT_FOUND")
        with self.assertRaises(ApiError) as context:
            policy.check_autonomy_change("work_admin", 4, self.SETTING, device("full"))
        self.assertEqual(context.exception.code, "E_BAD_REQUEST")


class TestExternalContentIsData(unittest.TestCase):
    def test_output_with_action_field_is_suspicious(self) -> None:
        for record in (
            {"category": "spam", "action": "delete_all"},
            {"classification": {"tool": "bash"}},
            [{"ok": 1}, {"command": "rm -rf /"}],
            {"Action": "x"},
        ):
            with self.subTest(record=record):
                result = policy.check_model_output(record)
                self.assertFalse(result.ok)
                self.assertEqual(result.reason, "injection_suspected")

    def test_output_classify_summarize_draft_passes(self) -> None:
        for record in (
            {"category": "scheduling", "urgency": 2, "needs_reply": True, "confidence": 0.9},
            {"summary": "Termin w środę"},
            {"draft": "Dziękuję, potwierdzam."},
        ):
            self.assertTrue(policy.check_model_output(record).ok)

    def test_tool_use_in_turn_without_owner_command_is_rejected(self) -> None:
        # Kontrola odrzucania tool_use (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”): tool_use odrzucane TYLKO w turach bez polecenia Danaco Official (official_initiated=False).
        event = {"type": "assistant", "message": {"content": [{"type": "text", "text": "a"},
                                                                  {"type": "tool_use", "name": "delete", "input": {}}]}}  # fmt: skip
        result = policy.check_model_event(event)
        self.assertEqual((result.ok, result.reason), (False, "tool_use_rejected"))
        self.assertFalse(policy.check_model_event(
            {"type": "assistant", "message": {"content": [{"type": "server_tool_use"}]}}).ok)  # fmt: skip
        self.assertTrue(policy.check_model_event({"type": "assistant", "message": {"content": [{"type": "text"}]}}).ok)
        self.assertTrue(policy.check_model_event({"type": "result"}).ok)

    def test_tool_use_in_owner_turn_is_allowed(self) -> None:
        # W turze Danaco Official model wykonuje polecenia: tool_use przechodzi (rdzeń je wykona).
        event = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "mail.send", "input": {}}]}}
        self.assertTrue(policy.check_model_event(event, official_initiated=True).ok)
        # Wyjście z polami działania też przechodzi w turze Danaco Official (rozróżnienie po POCHODZENIU tury).
        self.assertTrue(policy.check_model_output({"action": "delete_all"}, official_initiated=True).ok)
        self.assertFalse(policy.check_model_output({"action": "delete_all"}).ok)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
