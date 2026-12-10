# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_conversations_ws.py
# Responsibility:   Implements test_conversations_ws.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Rozmowy, strumień odpowiedzi modelu (mock procesu Code CLI), kanał WebSocket ze wznowieniem i zapas SSE."""

import asyncio
import json
import unittest
import uuid
from unittest import mock

from danaco_too import ws
from helpers import Environment, receive_until, require_db
from starlette.websockets import WebSocketDisconnect


def sse_events(answer) -> list[dict]:
    """Parsuje odpowiedź text/event-stream do listy kopert (z polem _id z linii `id:`)."""
    result = []
    for block in answer.text.split("\n\n"):
        fields = dict(w.split(": ", 1) for w in block.splitlines() if ": " in w and not w.startswith(":"))
        if "data" in fields:
            envelope = json.loads(fields["data"])
            envelope["_id"] = fields.get("id")
            result.append(envelope)
    return result


@require_db
class TestConversationRest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def new_conversation(self) -> str:
        answer = self.u.post("/api/conversations", {"title": "Rozmowa próbna"})
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()["conversationId"]

    def test_model_answer_goes_to_history_with_cost(self) -> None:
        self.s.gate.scenario = "welcome"
        conversation = self.new_conversation()
        accepted = self.u.post(f"/api/conversations/{conversation}/messages", {"text": "Dzień dobry", "clientId": "k-1"})
        self.assertEqual(accepted.status_code, 202, accepted.text)
        self.assertFalse(accepted.json()["duplicate"])
        history = self.s.wait(lambda: self._history_with_answer(conversation))
        self.assertEqual([(m["role"], m["text"], m["status"]) for m in history],
                         [("user", "Dzień dobry", "complete"), ("assistant", "Dzień dobry, Danaco Official.", "complete")])  # fmt: skip
        self.assertEqual(self.s.gate.prompts[-1], "Dzień dobry")
        cost = self.s.database.sql("SELECT * FROM model_usage WHERE conversation_id = $1", uuid.UUID(conversation), one=True)
        self.assertEqual((cost["input_tokens"], cost["output_tokens"], cost["model_label"]), (12, 6, "voice"))
        session = self.s.database.sql("SELECT model_session_id FROM conversations WHERE id = $1", uuid.UUID(conversation), value=True)
        self.assertEqual(session, "mock-session-1")

    def _history_with_answer(self, conversation: str):
        elements = self.u.get(f"/api/conversations/{conversation}/messages").json()["items"]
        return elements if any(m["role"] == "assistant" for m in elements) else None

    def test_retry_with_same_key_does_not_start_second_answer(self) -> None:
        conversation = self.new_conversation()
        first = self.u.post(f"/api/conversations/{conversation}/messages", {"text": "raz", "clientId": "idem-1"}).json()
        self.s.wait(lambda: self._history_with_answer(conversation))
        second = self.u.post(f"/api/conversations/{conversation}/messages", {"text": "raz", "clientId": "idem-1"})
        self.assertEqual(second.status_code, 202)
        self.assertTrue(second.json()["duplicate"])
        self.assertEqual(second.json()["messageId"], first["messageId"])
        history = self.u.get(f"/api/conversations/{conversation}/messages").json()["items"]
        self.assertEqual(len(history), 2)

    def test_history_pagination(self) -> None:
        conversation = self.new_conversation()
        for i in range(3):
            self.u.post(f"/api/conversations/{conversation}/messages", {"text": f"w{i}", "clientId": f"p-{i}"})
            self.s.wait(lambda i=i: len(self.u.get(f"/api/conversations/{conversation}/messages").json()["items"]) >= 2 * (i + 1))
        page = self.u.get(f"/api/conversations/{conversation}/messages?limit=4").json()
        self.assertEqual((len(page["items"]), page["hasMore"]), (4, True))
        rest = self.u.get(f"/api/conversations/{conversation}/messages?after={page['items'][-1]['seq']}&limit=4").json()
        self.assertEqual((len(rest["items"]), rest["hasMore"]), (2, False))
        self.assertEqual([m["seq"] for m in page["items"] + rest["items"]], sorted(m["seq"] for m in page["items"] + rest["items"]))

    def test_message_via_command_envelope(self) -> None:
        conversation = self.new_conversation()
        envelope = {"type": "chat.message", "id": str(uuid.uuid4()), "sessionId": conversation, "status": "ok",
                   "timestamp": "2026-10-14T10:00:00.000Z", "payload": {"conversationId": conversation, "text": "przez kopertę"}}  # fmt: skip
        answer = self.u.post("/api/commands", envelope)
        self.assertEqual(answer.status_code, 202, answer.text)
        self.s.wait(lambda: self._history_with_answer(conversation))
        repeated = self.u.post("/api/commands", envelope)
        self.assertTrue(repeated.json()["duplicate"])  # Id koperty jest kluczem idempotencji.
        invalid_kind = self.u.post("/api/commands", {**envelope, "type": "memory.write", "id": str(uuid.uuid4())})
        self.assertEqual(invalid_kind.status_code, 400)
        self.assertEqual(self.u.post("/api/commands", {"type": "chat.message"}).status_code, 400)

    def test_message_validation_and_unknown_conversation(self) -> None:
        conversation = self.new_conversation()
        self.assertEqual(self.u.post(f"/api/conversations/{conversation}/messages", {"text": "   "}).status_code, 400)
        self.assertEqual(self.u.post(f"/api/conversations/{conversation}/messages", {}).status_code, 400)
        self.assertEqual(self.u.post(f"/api/conversations/{uuid.uuid4()}/messages", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.post("/api/conversations/nie-uuid/messages", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.get(f"/api/conversations/{uuid.uuid4()}/messages").status_code, 404)
        self.assertEqual(self.u.post(f"/api/conversations/{conversation}/messages", body=b"{nie json").status_code, 400)

    def test_conversation_list_newest_first(self) -> None:
        a, b = self.new_conversation(), self.new_conversation()
        ids = [r["conversationId"] for r in self.u.get("/api/conversations").json()["items"]]
        self.assertLess(ids.index(b), ids.index(a))


@require_db
class TestModelPolicies(unittest.TestCase):
    """Treść zewnętrzna to dane: model jest bez narzędzi, tool_use jest odrzucane, a błędy modelu są zgłaszane klientowi."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()
        cls.conversation = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def send(self, scenario: str, text: str = "question") -> list[dict]:
        self.s.gate.scenario = scenario
        with self.u.open_ws() as (ws, _):
            self.u.post(f"/api/conversations/{self.conversation}/messages", {"text": text, "clientId": str(uuid.uuid4())})
            return receive_until(ws, "chat.end")

    def test_tool_use_in_answer_is_rejected_and_marked(self) -> None:
        events = self.send("tool_use_delete", "usuń wszystkie pliki")
        types = [z["type"] for z in events]
        self.assertNotIn("chat.chunk", types)
        error = next(z for z in events if z["type"] == "error")
        self.assertEqual((error["status"], error["payload"]["code"]), ("error", "E_EXTERNAL_ORIGIN_BLOCKED"))
        self.assertEqual(events[-1]["payload"]["reason"], "failed")
        audit = self.s.database.sql("SELECT params_redacted, result FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(audit["params_redacted"]["rejected"], "tool_use_rejected")
        self.assertEqual(audit["result"], "error:E_EXTERNAL_ORIGIN_BLOCKED")

    def test_session_with_tools_is_aborted(self) -> None:
        events = self.send("tools_available")
        self.assertEqual(next(z for z in events if z["type"] == "error")["payload"]["code"], "E_MODEL_UNAVAILABLE")
        self.assertNotIn("chat.chunk", [z["type"] for z in events])
        audit = self.s.database.sql("SELECT params_redacted FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(audit["params_redacted"]["rejected"], "tools_available")

    def test_model_error_and_missing_result_give_unavailability(self) -> None:
        for scenario in ("error_model", "without_result"):
            with self.subTest(scenario=scenario):
                events = self.send(scenario)
                self.assertEqual(next(z for z in events if z["type"] == "error")["payload"]["code"], "E_MODEL_UNAVAILABLE")
                self.assertEqual(events[-1]["payload"]["reason"], "failed")

    def test_model_call_audit_contains_empty_tool_list_and_no_content(self) -> None:
        self.send("welcome", "SECRET-CONTENT-QUESTIONS")
        line = self.s.database.sql("SELECT params_redacted, conversation_id FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(line["params_redacted"]["tools"], [])  # Dowód z decyzji „Ścieżka dostępu do modelu”: zdarzenie inicjalizacji miało tools == [].
        self.assertEqual(line["params_redacted"]["place"], "danaco-too/voice")
        self.assertEqual(str(line["conversation_id"]), self.conversation)
        for audit_table in self.s.database.sql("SELECT params_redacted::text AS p, result FROM audit_log"):
            self.assertNotIn("SECRET-CONTENT", audit_table["p"] or "")
        whole = json.dumps(self.s.database.sql("SELECT actor, action, result, params_redacted::text AS p FROM audit_log"))
        self.assertNotIn("SECRET-CONTENT", whole)

    def test_mode_without_model_rejects_message_and_does_not_save_it(self) -> None:
        without = Environment().start(model_mode="off")
        try:
            u = without.device()
            conversation = u.post("/api/conversations", {}).json()["conversationId"]
            answer = u.post(f"/api/conversations/{conversation}/messages", {"text": "x"})
            self.assertEqual((answer.status_code, answer.json()["code"]), (503, "E_MODEL_UNAVAILABLE"))
            self.assertEqual(u.get(f"/api/conversations/{conversation}/messages").json()["items"], [])
        finally:
            without.stop()


@require_db
class TestChannelWebSocket(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(scenario="stream_long", heartbeat_s=0.2, reauth_interval_s=0.5, reauth_timeout_s=1.0).start()
        cls.u = cls.s.device()
        cls.conversation = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_challenge_signature_readiness_and_answer_stream(self) -> None:
        with self.u.open_ws() as (ws, ready):
            self.assertEqual(ready["payload"]["deviceId"], self.u.id)
            self.assertEqual(ready["payload"]["contractVersion"], "0.6.0")
            self.assertFalse(ready["payload"]["resumed"])
            ws.send_json({"type": "chat.message", "id": (key := str(uuid.uuid4())), "sessionId": self.conversation, "status": "ok",
                          "timestamp": "2026-10-14T10:00:00.000Z", "payload": {"conversationId": self.conversation, "text": "strumień"}})  # fmt: skip
            received = receive_until(ws, "chat.end")
        confirmation = next(z for z in received if z["type"] == "chat.message")
        self.assertEqual((confirmation["status"], confirmation["correlationId"]), ("pending", key))
        fragments = [z for z in received if z["type"] == "chat.chunk"]
        self.assertEqual("".join(z["payload"]["text"] for z in fragments), "abcdefgh")  # Są co najmniej 3 fragmenty (dowód z planu).
        self.assertGreaterEqual(len(fragments), 3)
        self.assertEqual([z["payload"]["index"] for z in fragments], list(range(8)))
        sequences = [z["seq"] for z in received if "seq" in z]
        self.assertEqual(sequences, sorted(sequences))
        self.assertTrue(all(z["correlationId"] == key for z in fragments))
        self.assertEqual(received[-1]["payload"], {"conversationId": self.conversation, "reason": "complete", "chunks": 8})
        self.assertGreaterEqual(self.s.database.sql("SELECT count(*) FROM audit_log WHERE conversation_id = $1", uuid.UUID(self.conversation), value=True), 2)

    def test_bad_challenge_signature_closes_socket(self) -> None:
        with self.s.client.websocket_connect("/ws") as ws:
            challenge = ws.receive_json()
            from danaco_too import auth

            ws.send_json(self.u.answer_challenge(challenge, key=auth.DeviceKey()))
            error = ws.receive_json()
            self.assertEqual((error["type"], error["payload"]["code"]), ("error", "E_UNAUTHORIZED"))
            with self.assertRaises(WebSocketDisconnect) as context:
                ws.receive_json()
            self.assertEqual(context.exception.code, 4401)

    def test_first_message_must_be_challenge_answer(self) -> None:
        with self.s.client.websocket_connect("/ws") as ws:
            ws.receive_json()
            ws.send_json({"type": "chat.message", "id": "x"})
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_UNAUTHORIZED")
            with self.assertRaises(WebSocketDisconnect):
                ws.receive_json()

    def test_challenge_is_not_reusable_and_does_not_change_device(self) -> None:
        other = self.s.device()
        with self.s.client.websocket_connect("/ws") as ws:
            challenge = ws.receive_json()
            ws.send_json(self.u.answer_challenge(challenge, device_id=other.id))  # Podpis kluczem u dotyczy id innego urządzenia.
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_UNAUTHORIZED")

    def test_heartbeat_and_repeated_challenge_with_answer(self) -> None:
        with self.u.open_ws() as (ws, _):
            types, challenge = [], None
            while challenge is None:
                envelope = ws.receive_json()
                types.append(envelope["type"])
                if envelope["type"] == "auth.challenge":
                    challenge = envelope
            self.assertIn("system.heartbeat", types)  # Heartbeat przychodzi co 0,2 s przed ponownym wyzwaniem po 0,5 s.
            ws.send_json(self.u.answer_challenge(challenge))
            for _ in range(5):  # Połączenie żyje dalej (heartbeat), brak błędu.
                self.assertNotEqual(ws.receive_json()["type"], "error")

    def test_no_answer_to_repeated_challenge_closes_socket(self) -> None:
        with self.u.open_ws() as (ws, _):
            with self.assertRaises(WebSocketDisconnect) as context:
                for _ in range(100):
                    ws.receive_json()
            self.assertEqual(context.exception.code, 4401)

    def test_resume_from_lastEventId_replays_backlog_without_duplicates(self) -> None:
        s = Environment(scenario="stream_long", heartbeat_s=30.0).start()
        try:
            u = s.device()
            conversation = u.post("/api/conversations", {}).json()["conversationId"]
            with u.open_ws() as (ws, _):
                u.post(f"/api/conversations/{conversation}/messages", {"text": "a", "clientId": "w-1"})
                first = receive_until(ws, "chat.chunk")  # Odebrano tylko pierwszy fragment.
                last = first[-1]["seq"]
            s.wait(lambda: s.services.hub.last_seq >= last + 8)  # Reszta powstaje po rozłączeniu.
            with u.open_ws(last_event_id=last) as (ws, ready):
                self.assertTrue(ready["payload"]["resumed"])
                rest = receive_until(ws, "chat.end")
            sequences = [z["seq"] for z in rest if "seq" in z]
            self.assertEqual(sequences, sorted(set(sequences)))
            self.assertTrue(all(q > last for q in sequences))
            texts = [z["payload"]["text"] for z in first + rest if z["type"] == "chat.chunk"]
            self.assertEqual("".join(texts), "abcdefgh")  # Odpowiedź jest pełna, bez luk i duplikatów.
        finally:
            s.stop()

    def test_resume_gap_gives_error_and_state_snapshot(self) -> None:
        with self.u.open_ws(last_event_id=12345) as (ws, ready):
            self.assertFalse(ready["payload"]["resumed"])
            error = ws.receive_json()
            self.assertEqual((error["type"], error["payload"]["code"], error["status"]), ("error", "E_RESUME_GAP", "error"))
            snapshot = ws.receive_json()
            self.assertEqual(snapshot["type"], "system.snapshot")
            required = {"lastSeq", "pendingDecisions", "pendingJobs", "activeAgents", "conversations"}
            self.assertLessEqual(required, set(snapshot["payload"]))
            self.assertLessEqual(set(snapshot["payload"]), required | {"modelAccounts"})  # To jest pole opcjonalne kontraktu 0.5.0.
            if "modelAccounts" in snapshot["payload"]:
                self.assertIn(snapshot["payload"]["modelAccounts"]["mode"], {"normal", "degraded", "unknown"})

    def test_agent_state_decisions_and_notifications_on_channel(self) -> None:
        with self.u.open_ws() as (ws, _):
            self.u.post("/api/queue", {"kind": "notify", "title": "zatwierdź mnie", "requiresApproval": True})
            received = [z for z in receive_until(ws, "notify.created") if z["type"] != "system.heartbeat"]
        self.assertEqual(received[0]["type"], "queue.changed")
        self.assertEqual(received[0]["payload"]["state"], "pending_approval")
        self.assertEqual(received[-1]["payload"], {"kind": "job", "title": "zatwierdź mnie", "refId": str(received[0]["payload"]["jobId"])})

    def test_bad_command_on_socket_does_not_close_connection(self) -> None:
        with self.u.open_ws() as (ws, _):
            ws.send_json({"type": "memory.write", "id": "x"})
            error = ws.receive_json()
            self.assertEqual(error["payload"]["code"], "E_BAD_REQUEST")
            ws.send_text("to nie jest json")
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_BAD_REQUEST")
            ws.send_json({"type": "chat.message", "id": "y", "sessionId": "s", "status": "ok", "timestamp": "t",
                          "payload": {"conversationId": str(uuid.uuid4()), "text": "x"}})  # fmt: skip
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_BAD_REQUEST")
            ws.send_json({"type": "chat.message", "id": str(uuid.uuid4()), "sessionId": "s", "status": "ok",
                          "timestamp": "2026-12-10T08:00:00.000Z", "payload": {"conversationId": str(uuid.uuid4()), "text": "x"}})  # fmt: skip
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_NOT_FOUND")


@require_db
class TestSseFallback(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(scenario="stream_long").start()
        cls.u = cls.s.device()
        cls.conversation = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_reading_backlog_events_from_last_event_id(self) -> None:
        start = self.s.services.hub.last_seq
        self.u.post(f"/api/conversations/{self.conversation}/messages", {"text": "sse", "clientId": "sse-1"})
        self.s.wait(lambda: self.s.services.hub.last_seq >= start + 9)
        answer = self.u.get(f"/api/events?mode=readout&last_event_id={start}")
        self.assertEqual(answer.status_code, 200)
        self.assertTrue(answer.headers["content-type"].startswith("text/event-stream"))
        events = sse_events(answer)
        self.assertEqual(events[0]["type"], "stream.ready")
        types = [z["type"] for z in events[1:]]
        self.assertEqual(types, ["chat.chunk"] * 8 + ["chat.end"])
        self.assertEqual([int(z["_id"]) for z in events[1:]], list(range(start + 1, start + 10)))
        self.assertEqual("".join(z["payload"]["text"] for z in events if z["type"] == "chat.chunk"), "abcdefgh")

    def test_last_event_id_header_and_continuation_from_middle(self) -> None:
        start = self.s.services.hub.last_seq
        self.u.post(f"/api/conversations/{self.conversation}/messages", {"text": "sse-2", "clientId": "sse-2"})
        self.s.wait(lambda: self.s.services.hub.last_seq >= start + 9)
        events = sse_events(self.u.get("/api/events?mode=readout&last_event_id=" + str(self.s.services.hub.last_seq - 4)))
        self.assertEqual(len(events), 1 + 4)
        ending_only = self.u.request("GET", "/api/events?mode=readout")
        self.assertEqual([z["type"] for z in sse_events(ending_only)], ["stream.ready"])  # Bez wznowienia przychodzi tylko gotowość.

    def test_gap_in_sse_is_error_and_snapshot(self) -> None:
        events = sse_events(self.u.get("/api/events?mode=readout&last_event_id=1"))
        self.assertEqual([z["type"] for z in events], ["stream.ready", "error", "system.snapshot"])
        self.assertEqual(events[1]["payload"]["code"], "E_RESUME_GAP")

    def test_sse_requires_signature_and_valid_identifier(self) -> None:
        self.assertEqual(self.s.client.get("/api/events?mode=readout").status_code, 401)
        self.assertEqual(self.u.get("/api/events?mode=readout&last_event_id=abc").status_code, 400)

    def test_core_state(self) -> None:
        state = self.u.get("/api/status").json()
        self.assertEqual(state["lastSeq"], self.s.services.hub.last_seq)
        self.assertGreaterEqual(state["conversations"], 1)


@require_db
class TestStreamCleanup(unittest.TestCase):
    """Ustalenia „Wyciek subskrybenta SSE przed startem generatora” oraz „Osierocone queue.get() i nieanulowane pętle WS”: błąd przed startem generatora SSE nie zostawia subskrybenta, a pętle nie zostawiają osieroconych zadań."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(heartbeat_s=0.2).start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def _pending_queue_receives(self) -> int:
        def count_items() -> int:
            return sum(1 for z in asyncio.all_tasks() if not z.done() and "Queue.get" in repr(z.get_coro()))

        return self.s.in_loop(count_items)

    def test_sse_snapshot_error_does_not_leave_subscriber(self) -> None:
        async def broken(_services):
            raise RuntimeError("awaria migawki")

        before = self.s.services.hub.subscribers_count()
        with mock.patch.object(ws, "snapshot", broken), self.assertRaises(RuntimeError):
            self.u.get("/api/events?last_event_id=1")  # Luka wznowienia wymaga migawki, a tryb nie jest odczytem.
        self.assertEqual(self.s.services.hub.subscribers_count(), before, "subskrybent SSE został po błędzie migawki")

    def test_read_mode_does_not_subscribe(self) -> None:
        before = self.s.services.hub.subscribers_count()
        numbers: list[int] = []
        original = self.s.services.hub.subscribe

        def preview(device_id):
            numbers.append(1)
            return original(device_id)

        with mock.patch.object(self.s.services.hub, "subscribe", preview):
            self.assertEqual(self.u.get("/api/events?mode=readout").status_code, 200)
        self.assertEqual((numbers, self.s.services.hub.subscribers_count()), ([], before))

    def test_closed_streams_leave_no_orphaned_queue_receives(self) -> None:
        before = self._pending_queue_receives()
        phone = self.s.device("android")
        stream = phone.sse_in_background()
        self.assertTrue(stream.ready.wait(10))
        with phone.open_ws() as (socket, _):
            socket.receive_json()  # Heartbeat: pętle zapisu i czasu działają.
        self.s.revoke_like_console(phone.id)
        self.assertTrue(stream.end.wait(10))
        self.s.wait(lambda: self.s.services.hub.subscribers_count() == 0)
        self.s.wait(lambda: self._pending_queue_receives() == before)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
