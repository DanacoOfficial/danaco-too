# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_tools.py
# Responsibility:   Implements test_tools.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy rejestru i wykonawcy narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): walidacja, narzędzia serwerowe, adapter urządzeń."""

import asyncio
import unittest

from danaco_too.errors import ApiError
from danaco_too.tools import (
    DeviceEventBridge,
    ToolExecutor,
    list_for_model,
    specification,
)


class TestRegistry(unittest.TestCase):
    def test_registry_has_server_and_device_tools(self) -> None:
        names = {n["name"] for n in list_for_model()}
        self.assertIn("mail.send", names)
        self.assertIn("sms.send", names)
        self.assertEqual(specification("exec.run")["target"], "server")
        self.assertEqual(specification("sms.send")["target"], "android")
        # Lista dla modelu niesie schemat argumentów.
        self.assertIn("input_schema", next(n for n in list_for_model() if n["name"] == "mail.send"))

    def test_unknown_tool(self) -> None:
        with self.assertRaises(ApiError) as k:
            specification("nie.ma")
        self.assertEqual(k.exception.code, "E_NOT_FOUND")


class TestExecutor(unittest.IsolatedAsyncioTestCase):
    async def test_server_tool_calls_handler(self) -> None:
        seen = {}

        async def handler(args, actor, conversation_id):
            seen["args"], seen["actor"], seen["conversation_id"] = args, actor, conversation_id
            return {"items": []}

        w = ToolExecutor({"memory.search": handler})
        result = await w.execute("memory.search", {"query": "x"}, actor="device:1", conversation_id="c1")
        self.assertEqual(result, {"items": []})
        self.assertEqual((seen["actor"], seen["conversation_id"]), ("device:1", "c1"))

    async def test_missing_required_arguments(self) -> None:
        w = ToolExecutor({"memory.search": lambda *a: None})
        with self.assertRaises(ApiError) as k:
            await w.execute("memory.search", {}, actor="device:1", conversation_id=None)
        self.assertEqual(k.exception.code, "E_BAD_REQUEST")

    async def test_unconnected_server_tool(self) -> None:
        w = ToolExecutor({})
        with self.assertRaises(ApiError) as k:
            await w.execute("orders.list", {}, actor="device:1", conversation_id=None)
        self.assertEqual(k.exception.code, "E_NOT_FOUND")

    async def test_device_tool_without_channel(self) -> None:
        w = ToolExecutor({})
        with self.assertRaises(ApiError) as k:
            await w.execute("sms.send", {"to": "1", "text": "a"}, actor="device:1", conversation_id=None, device_id="d")
        self.assertEqual(k.exception.code, "E_INTEGRATION_UNAVAILABLE")

    async def test_device_channel_sends_and_receives_result(self) -> None:
        sent: list[tuple[str, dict]] = []
        bridge = DeviceEventBridge(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, bridge)

        async def call():
            return await w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1",
                                   conversation_id=None, device_id="phone")  # fmt: skip

        task = asyncio.create_task(call())
        await asyncio.sleep(0.05)
        self.assertEqual(len(sent), 1)
        dev, payload = sent[0]
        self.assertEqual(dev, "phone")
        self.assertEqual((payload["tool"], payload["deviceId"]), ("sms.send", "phone"))
        # Urządzenie odsyła wynik (device.action.result).
        self.assertTrue(bridge.resolve({"actionId": payload["actionId"], "ok": True, "result": {"ok": True}}))
        self.assertEqual(await task, {"ok": True})

    async def test_most_error_devices(self) -> None:
        bridge = DeviceEventBridge(lambda dev, payload: bridge.resolve(
            {"actionId": payload["actionId"], "ok": False, "error": "brak uprawnień"}), timeout_s=2.0)  # fmt: skip
        w = ToolExecutor({}, bridge)
        with self.assertRaises(ApiError):
            await w.execute("app.launch", {"program": "x"}, actor="device:1", conversation_id=None, device_id="pc")

    async def test_resolve_unknown_actionid(self) -> None:
        bridge = DeviceEventBridge(lambda dev, payload: None)
        self.assertFalse(bridge.resolve({"actionId": "nie-ma"}))


class TestWsResultReceipt(unittest.IsolatedAsyncioTestCase):
    """To jest strona odbioru device.action.result w warstwie WS (ws._wynik_dzialania) — bez bazy."""

    class _ConnectionStub:
        def __init__(self, bridge: DeviceEventBridge | None, device_id: str = "phone") -> None:
            self.device = type("D", (), {"id": device_id})()  # Urządzenie oddaje wynik (kontrola pochodzenia).
            self.s = type("U", (), {"bridge": bridge})()

    async def test_ws_resolves_pending_action(self) -> None:
        from danaco_too import ws

        sent: list[tuple[str, dict]] = []
        bridge = DeviceEventBridge(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, bridge)
        task = asyncio.create_task(
            w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="phone")
        )
        await asyncio.sleep(0.05)
        action_id = sent[0][1]["actionId"]
        connection = self._ConnectionStub(bridge, "phone")
        # Klient odsyła wynik kopertą device.action.result (payload: actionId, ok, result).
        ws._action_result(connection, {"type": "device.action.result",
                                         "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await task, {"sent": True})

    async def test_ws_rejects_result_from_foreign_device(self) -> None:
        """Obce urządzenie zna actionId (koperta device.action jest rozsyłana), ale nie może oddać cudzego wyniku."""
        from danaco_too import ws

        sent: list[tuple[str, dict]] = []
        bridge = DeviceEventBridge(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, bridge)
        task = asyncio.create_task(
            w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="phone")
        )
        await asyncio.sleep(0.05)
        action_id = sent[0][1]["actionId"]
        # Komputer podszywa się pod wynik działania wysłanego do telefonu — odrzucone (działanie nadal czeka).
        ws._action_result(self._ConnectionStub(bridge, "computer"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"x": 1}}})  # fmt: skip
        self.assertFalse(task.done())
        # Właściwe urządzenie oddaje wynik poprawnie.
        ws._action_result(self._ConnectionStub(bridge, "phone"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await task, {"sent": True})

    async def test_ws_rejects_payload_without_actionid(self) -> None:
        from danaco_too import ws

        bridge = DeviceEventBridge(lambda dev, payload: None)
        with self.assertRaises(ApiError) as k:
            ws._action_result(self._ConnectionStub(bridge), {"type": "device.action.result", "payload": {"ok": True}})
        self.assertEqual(k.exception.code, "E_BAD_REQUEST")

    async def test_ws_without_channel_reports_unavailability(self) -> None:
        from danaco_too import ws

        with self.assertRaises(ApiError) as k:
            ws._action_result(self._ConnectionStub(None),
                                {"type": "device.action.result", "payload": {"actionId": "x", "ok": True}})  # fmt: skip
        self.assertEqual(k.exception.code, "E_INTEGRATION_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
