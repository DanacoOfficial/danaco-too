# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy rejestru i wykonawcy narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): walidacja, narzędzia serwerowe, most urządzeń."""

import asyncio
import unittest

from danaco_too.errors import ApiError
from danaco_too.tools import (
    MostEventsDevices,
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
        # lista dla modelu niesie schemat argumentów
        self.assertIn("input_schema", next(n for n in list_for_model() if n["name"] == "mail.send"))

    def test_unknown_tool(self) -> None:
        with self.assertRaises(ApiError) as k:
            specification("nie.ma")
        self.assertEqual(k.exception.code, "E_NOT_FOUND")


class TestExecutor(unittest.IsolatedAsyncioTestCase):
    async def test_server_tool_calls_handler(self) -> None:
        seen = {}

        async def handler(args, actor, cid):
            seen["args"], seen["actor"], seen["cid"] = args, actor, cid
            return {"items": []}

        w = ToolExecutor({"memory.search": handler})
        result = await w.execute("memory.search", {"query": "x"}, actor="device:1", conversation_id="c1")
        self.assertEqual(result, {"items": []})
        self.assertEqual((seen["actor"], seen["cid"]), ("device:1", "c1"))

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
        most = MostEventsDevices(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, most)

        async def call():
            return await w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1",
                                   conversation_id=None, device_id="telefon")  # fmt: skip

        task = asyncio.create_task(call())
        await asyncio.sleep(0.05)
        self.assertEqual(len(sent), 1)
        dev, payload = sent[0]
        self.assertEqual(dev, "telefon")
        self.assertEqual((payload["tool"], payload["deviceId"]), ("sms.send", "telefon"))
        # urządzenie odsyła wynik (device.action.result)
        self.assertTrue(most.resolve({"actionId": payload["actionId"], "ok": True, "result": {"ok": True}}))
        self.assertEqual(await task, {"ok": True})

    async def test_most_error_devices(self) -> None:
        most = MostEventsDevices(lambda dev, payload: most.resolve(
            {"actionId": payload["actionId"], "ok": False, "error": "brak uprawnień"}), timeout_s=2.0)  # fmt: skip
        w = ToolExecutor({}, most)
        with self.assertRaises(ApiError):
            await w.execute("app.launch", {"program": "x"}, actor="device:1", conversation_id=None, device_id="pc")

    async def test_resolve_unknown_actionid(self) -> None:
        most = MostEventsDevices(lambda dev, payload: None)
        self.assertFalse(most.resolve({"actionId": "nie-ma"}))


class TestWsResultReceipt(unittest.IsolatedAsyncioTestCase):
    """Strona odbioru device.action.result w warstwie WS (ws._wynik_dzialania) — bez bazy."""

    class _ConnectionStub:
        def __init__(self, most: MostEventsDevices | None, device_id: str = "telefon") -> None:
            self.device = type("D", (), {"id": device_id})()  # urządzenie oddające wynik (kontrola pochodzenia)
            self.s = type("U", (), {"most": most})()

    async def test_ws_resolves_pending_action(self) -> None:
        from danaco_too import ws

        sent: list[tuple[str, dict]] = []
        most = MostEventsDevices(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, most)
        task = asyncio.create_task(
            w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="telefon")
        )
        await asyncio.sleep(0.05)
        action_id = sent[0][1]["actionId"]
        connection = self._ConnectionStub(most, "telefon")
        # klient odsyła wynik kopertą device.action.result (payload: actionId, ok, result)
        ws._action_result(connection, {"type": "device.action.result",
                                         "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await task, {"sent": True})

    async def test_ws_rejects_result_from_foreign_device(self) -> None:
        """Obce urządzenie zna actionId (koperta device.action jest rozsyłana), ale nie może oddać cudzego wyniku."""
        from danaco_too import ws

        sent: list[tuple[str, dict]] = []
        most = MostEventsDevices(lambda dev, payload: sent.append((dev, payload)), timeout_s=2.0)
        w = ToolExecutor({}, most)
        task = asyncio.create_task(
            w.execute("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="telefon")
        )
        await asyncio.sleep(0.05)
        action_id = sent[0][1]["actionId"]
        # komputer podszywa się pod wynik działania wysłanego do telefonu — odrzucone (działanie nadal czeka)
        ws._action_result(self._ConnectionStub(most, "komputer"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"x": 1}}})  # fmt: skip
        self.assertFalse(task.done())
        # właściwe urządzenie oddaje wynik poprawnie
        ws._action_result(self._ConnectionStub(most, "telefon"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await task, {"sent": True})

    async def test_ws_rejects_payload_without_actionid(self) -> None:
        from danaco_too import ws

        most = MostEventsDevices(lambda dev, payload: None)
        with self.assertRaises(ApiError) as k:
            ws._action_result(self._ConnectionStub(most), {"type": "device.action.result", "payload": {"ok": True}})
        self.assertEqual(k.exception.code, "E_BAD_REQUEST")

    async def test_ws_without_channel_reports_unavailability(self) -> None:
        from danaco_too import ws

        with self.assertRaises(ApiError) as k:
            ws._action_result(self._ConnectionStub(None),
                                {"type": "device.action.result", "payload": {"actionId": "x", "ok": True}})  # fmt: skip
        self.assertEqual(k.exception.code, "E_INTEGRATION_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
