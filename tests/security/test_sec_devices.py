# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/test_sec_devices.py
# Responsibility:   Implements test_sec_devices.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Odwołanie urządzenia, działania krytyczne, kod rejestracji i limit prób, integralność i powtórzenia oraz podszycie urządzenia, odwołany klucz i limit szybkości."""

import base64
import json
import time
import unittest
import uuid

from danaco_too import auth
from helpers import Device, Environment, require_db
from known_issues import known_issue
from starlette.websockets import WebSocketDisconnect

WS_CLOSE_LIMIT_S = 5.0


def _codes_ok(answer) -> bool:
    return answer.status_code in (401, 403)


@require_db
class TestSec03RevocationDevices(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_revocation_closes_ws_within_5_s_and_cuts_access(self) -> None:
        panel, phone = self.s.device("windows"), self.s.device("android")
        old_key = phone.key
        with phone.open_ws() as (ws, _):
            start = time.monotonic()
            self.assertEqual(panel.post(f"/api/devices/{phone.id}/revoke").status_code, 200)
            with self.assertRaises(WebSocketDisconnect) as context:
                for _ in range(50):
                    ws.receive_json()
            time_s = time.monotonic() - start
            self.assertEqual(context.exception.code, 4403)
            self.assertLessEqual(time_s, WS_CLOSE_LIMIT_S, f"zamknięcie WS po {time_s:.2f} s")
        self.assertEqual(context.exception.code, 4403)
        self.assertLessEqual(time_s, WS_CLOSE_LIMIT_S, f"zamknięcie WS po {time_s:.2f} s")
        # Kolejne żądania dają 403 E_DEVICE_REVOKED, także na trasach tylko do odczytu i na SSE.
        for path in ("/api/devices", "/api/status", "/api/conversations", "/api/events?mode=readout"):
            with self.subTest(path=path):
                answer = phone.get(path)
                self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_DEVICE_REVOKED"))
        # Klucz nieważny: nowe połączenie WS jest odrzucone, a poprawny podpis starym kluczem nic nie daje.
        with self.assertRaises(WebSocketDisconnect), self.s.client.websocket_connect("/ws") as ws:
            challenge = ws.receive_json()
            ws.send_json(phone.answer_challenge(challenge))
            for _ in range(5):
                ws.receive_json()
        # Odwołanego urządzenia nie da się „odwołać odwołania”: ponowna rejestracja tym samym kluczem wymaga nowego kodu,
        # a stary identyfikator pozostaje odwołany (nowe urządzenie dostaje nowy deviceId).
        without_code = Device(self.s, "android", "ten-same-key")
        without_code.key = old_key
        self.assertEqual(without_code.register("ZLYKOD0000").status_code, 403)
        self.assertEqual(phone.get("/api/status").json()["code"], "E_DEVICE_REVOKED")

    def test_revoked_device_does_not_issue_code_or_approve_tasks(self) -> None:
        panel, phone = self.s.device("windows"), self.s.device("android")
        task = panel.post("/api/queue", {"kind": "test.zadanie", "requiresApproval": True}).json()["id"]
        self.assertEqual(panel.post(f"/api/devices/{phone.id}/revoke").status_code, 200)
        for method, path in (("POST", "/api/devices/pairing"), ("POST", f"/api/queue/{task}/approve"),
                                ("POST", "/api/conversations")):  # fmt: skip
            with self.subTest(path=path):
                self.assertEqual(phone.request(method, path, {}).status_code, 403)
        self.assertEqual(self.s.database.sql("SELECT state FROM jobs WHERE id = $1", task, one=True)["state"], "pending_approval")

    def test_revocation_is_idempotent_and_audited(self) -> None:
        panel, phone = self.s.device("windows"), self.s.device("android")
        first = panel.post(f"/api/devices/{phone.id}/revoke")
        second = panel.post(f"/api/devices/{phone.id}/revoke")
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(first.json()["revokedAt"], second.json()["revokedAt"], "ponowne odwołanie zmienia znacznik czasu")
        entries = self.s.database.sql("SELECT count(*) FROM audit_log WHERE action = 'device.revoke' AND level = 'change'", value=True)
        self.assertGreaterEqual(entries, 2)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM audit_log WHERE action = 'device.revoke' AND level = 'critical'", value=True), 0)

    def test_revocation_cancels_queued_tasks_and_those_approved_by_revoked_device(self) -> None:
        panel, phone = self.s.device("windows"), self.s.device("android")
        scheduled = phone.post("/api/queue", {"kind": "test.zadanie", "delaySeconds": 3600}).json()
        self.assertEqual(scheduled["state"], "queued")
        pending = phone.post("/api/queue", {"kind": "test.zadanie", "requiresApproval": True}).json()["id"]
        foreign = panel.post("/api/queue", {"kind": "test.zadanie", "requiresApproval": True, "delaySeconds": 3600}).json()["id"]
        approved_by_phone = phone.post(f"/api/queue/{foreign}/approve")
        self.assertEqual(approved_by_phone.json()["state"], "queued")
        panel_own = panel.post("/api/queue", {"kind": "test.zadanie", "delaySeconds": 3600}).json()["id"]
        self.assertEqual(panel.post(f"/api/devices/{phone.id}/revoke").status_code, 200)
        states = {w["id"]: w["state"] for w in self.s.database.sql("SELECT id, state FROM jobs")}
        for number in (scheduled["id"], pending, foreign):
            self.assertEqual(states[number], "rejected", number)
        self.assertEqual(states[panel_own], "queued", "zadanie innego urządzenia nie może zostać anulowane")
        cancelled = self.s.database.sql("SELECT decided_by, finished_at FROM jobs WHERE id = $1", scheduled["id"], one=True)
        self.assertIsNotNone(cancelled["finished_at"])
        self.assertTrue(cancelled["decided_by"].startswith("device:"))

    def test_revocation_cancels_open_mail_drafts_linked_to_tasks(self) -> None:
        panel, phone = self.s.device("windows"), self.s.device("android")
        message = self.s.database.sql(
            "INSERT INTO mail_messages (account, jmap_id, received_at, label, category, confidence)"
            " VALUES ('test', 'jmap-1', now(), 'info', 'info', 0.9) RETURNING id", one=True,
        )["id"]  # fmt: skip
        task = self.s.database.sql(
            "INSERT INTO jobs (kind, state, created_by, run_at) VALUES ('mail.send', 'queued', $1, now() + interval '1 hour') RETURNING id",
            f"device:{phone.id}", one=True,
        )["id"]  # fmt: skip
        draft = self.s.database.sql(
            "INSERT INTO mail_drafts (message_id, account, to_addr, subject, body, category, level, state, job_id)"
            " VALUES ($1, 'test', 'a@example.org', 'Re: x', 'treść', 'info', 2, 'scheduled', $2) RETURNING id",
            message, task, one=True,
        )["id"]  # fmt: skip
        self.assertEqual(panel.post(f"/api/devices/{phone.id}/revoke").status_code, 200)
        self.assertEqual(self.s.database.sql("SELECT state FROM jobs WHERE id = $1", task, one=True)["state"], "rejected")
        self.assertEqual(self.s.database.sql("SELECT state FROM mail_drafts WHERE id = $1", draft, one=True)["state"], "cancelled")


@require_db
class TestSystemTasksNotFromApiLevel(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_system_kinds_are_rejected_with_audit_and_refreshes_allowed(self) -> None:
        before = self.s.database.sql("SELECT count(*) FROM jobs", value=True)
        reserved = ("exec.server", "exec.computer", "mail.send", "calendar.propose", "sms.send", "phone.dial",
                       "integrations.cleanup", "memory.review", "retention.run", "agents.start", "credential.check",
                       " EXEC.server")  # fmt: skip
        for kind in reserved:
            with self.subTest(kind=kind):
                answer = self.u.post("/api/queue", {"kind": kind, "payload": {"server": "x", "command": ["id"]}})
                self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_FORBIDDEN"), answer.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM jobs", value=True), before, "odrzucone zadanie trafiło do kolejki")
        entry = self.s.database.sql(
            "SELECT result, params_redacted FROM audit_log WHERE action = 'queue.enqueue' AND result = 'error:E_FORBIDDEN' ORDER BY id DESC LIMIT 1",
            one=True,
        )  # fmt: skip
        self.assertEqual(entry["params_redacted"], {"kind": " EXEC.server"})
        self.assertNotIn("command", json.dumps(entry["params_redacted"]))
        for kind in ("mail.sync", "calendar.sync"):
            with self.subTest(kind=kind):
                self.assertEqual(self.u.post("/api/queue", {"kind": kind}).status_code, 201)

    def test_other_kinds_without_handler_still_pass(self) -> None:
        for kind in ("wysylka", "x", "notify", "test.zadanie"):
            with self.subTest(kind=kind):
                self.assertEqual(self.u.post("/api/queue", {"kind": kind}).status_code, 201)


@require_db
class TestHardDeletionsRequireConfirmation(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_hard_deletion_without_confirmation_is_rejected_and_with_valid_one_passes(self) -> None:
        entry = self.u.post("/api/memory", {"kind": "long_term", "text": "wpis do usunięcia"}).json()["id"]
        without = self.u.delete(f"/api/memory/{entry}?hard=1")
        self.assertEqual((without.status_code, without.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"), without.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(entry), value=True), 1)
        with_confirmation = self.u.hard_delete(entry)
        self.assertEqual(with_confirmation.status_code, 200, with_confirmation.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(entry), value=True), 0)

    def test_confirmation_does_not_transfer_to_other_entry_or_plain_deletion(self) -> None:
        a = self.u.post("/api/memory", {"kind": "long_term", "text": "wpis a"}).json()["id"]
        b = self.u.post("/api/memory", {"kind": "long_term", "text": "wpis b"}).json()["id"]
        foreign = {"confirmation": self.u.confirmation("memory.delete_hard", {"id": a, "hard": True})}
        answer = self.u.delete(f"/api/memory/{b}?hard=1", data=foreign)
        self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(b), value=True), 1)


@require_db
class TestCriticalActions(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.full = cls.s.device("windows")
        cls.browser = cls.s.device("browser")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_browser_cannot_execute_critical_actions_or_changes_requiring_full(self) -> None:
        target = self.s.device("android")
        saved_item = self.full.post("/api/memory", {"kind": "long_term", "text": "fact"}).json()["id"]
        attempts = [
            ("POST", f"/api/devices/{target.id}/revoke", {}),
            ("DELETE", f"/api/memory/{saved_item}?hard=1", None),
            ("POST", "/api/devices/pairing", {}),
            ("POST", "/api/queue", {"kind": "test.zadanie"}),
            ("PUT", "/api/autonomy/scheduling", {"level": 2}),
            ("POST", "/api/agents", {"agentType": "rozpoznanie", "task": "x"}),
        ]
        for method, path, data in attempts:
            with self.subTest(path=path):
                self.assertEqual(self.browser.request(method, path, data).status_code, 403)
        self.assertIsNone(self.s.database.sql("SELECT revoked_at FROM devices WHERE id = $1", target.id, one=True)["revoked_at"])
        self.assertIsNotNone(self.full.get("/api/memory/search?q=fact").json())
        refusals = self.s.database.sql("SELECT action, result FROM audit_log WHERE result LIKE '%E_FORBIDDEN'")
        self.assertGreaterEqual(len(refusals), len(attempts), refusals)

    def test_voice_text_command_alone_does_not_bypass_level_3_attestation(self) -> None:
        """Poziom 3 autonomii to działanie krytyczne: do czasu klientów z biometrią każde żądanie jest odrzucane (403)."""
        answer = self.full.put("/api/autonomy/personal_family", {"level": 3})
        self.assertEqual(answer.status_code, 403)
        event = self.s.database.sql("SELECT result FROM audit_log WHERE action = 'autonomy.update' ORDER BY id DESC LIMIT 1", one=True)
        self.assertTrue(event["result"].startswith("error:"), event)


@require_db
class TestRegistrationCode(unittest.TestCase):
    def setUp(self) -> None:
        self.s = Environment(pairing_failures_per_10min=10).start()

    def tearDown(self) -> None:
        self.s.stop()

    def _new(self, name: str = "t") -> Device:
        return Device(self.s, "android", name)

    def test_one_time_code_expired_and_foreign(self) -> None:
        code = self.s.new_code()
        self.assertEqual(self._new("a").register(code).status_code, 201)
        repeated_items = self._new("b").register(code)
        self.assertEqual((repeated_items.status_code, repeated_items.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))
        old = self.s.new_code(expires_in_s=-1)
        expired = self._new("c").register(old)
        self.assertEqual((expired.status_code, expired.json()["code"]), (403, "E_PAIRING_CODE_EXPIRED"))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM devices", value=True), 1)

    def test_parallel_use_of_same_code_gives_one_device(self) -> None:
        import concurrent.futures

        code = self.s.new_code()
        devices = [self._new(f"w{i}") for i in range(8)]
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            statuses = list(pool.map(lambda u: u.register(code).status_code, devices))
        self.assertEqual(statuses.count(201), 1, statuses)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM devices", value=True), 1)

    def test_20_guess_attempts_trigger_limit(self) -> None:
        results = [self._new(f"z{i}").register(f"ZLY{i:07d}").json().get("code") for i in range(20)]
        self.assertEqual(results[:10], ["E_PAIRING_CODE_INVALID"] * 10)
        self.assertEqual(set(results[10:]), {"E_RATE_LIMITED"}, results)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM devices", value=True), 0)

    def test_blocked_limit_does_not_consume_nonce_and_does_not_flood_audit(self) -> None:
        for i in range(10):
            self.assertEqual(self._new(f"z{i}").register(f"ZLY{i:07d}").json()["code"], "E_PAIRING_CODE_INVALID")
        nonce_before = self.s.database.sql("SELECT count(*) FROM request_nonces", value=True)
        audit_before = self.s.database.sql("SELECT count(*) FROM audit_log WHERE action = 'device.register'", value=True)
        for i in range(30):
            answer = self._new(f"b{i}").register(f"ZLY{i:07d}")
            self.assertEqual((answer.status_code, answer.json()["code"]), (429, "E_RATE_LIMITED"), answer.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM request_nonces", value=True), nonce_before, "zablokowana rejestracja zużywa nonce")
        increment = self.s.database.sql("SELECT count(*) FROM audit_log WHERE action = 'device.register'", value=True) - audit_before
        self.assertLessEqual(increment, 3, f"{increment} wpisów audytu za 30 zablokowanych prób (limit: jeden na sekundę)")

    @known_issue("ERROR-C6-01", "Limit nieudanych kodów jest globalny: 10 złych prób anonimowego klienta blokuje na 10 min rejestrację "
                              "także z poprawnym kodem (DoS rejestracji).")  # fmt: skip
    def test_guessing_attack_does_not_block_valid_registration(self) -> None:
        for i in range(12):
            self._new(f"z{i}").register(f"ZLY{i:07d}")
        genuine = self._new("legitimate").register(self.s.new_code())
        self.assertEqual(genuine.status_code, 201, genuine.text)

    def test_code_has_sufficient_entropy_and_db_has_only_hash(self) -> None:
        codes = {auth.new_registration_code() for _ in range(2000)}
        self.assertEqual(len(codes), 2000)
        self.assertTrue(all(len(k) == auth.CODE_LENGTH and set(k) <= set(auth.CODE_ALPHABET) for k in codes))
        code = self.s.new_code()
        stored = self.s.database.sql("SELECT code_hash FROM pairing_codes", one=True)["code_hash"]
        self.assertNotIn(code.encode(), bytes(stored))


@require_db
class TestSec07IntegrityIReplays(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()
        cls.other = cls.s.device("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_change_of_any_signature_component_is_rejected(self) -> None:
        body = json.dumps({"kind": "test.zadanie"}, separators=(",", ":")).encode()
        time = auth.unix_time()
        nonce = auth.new_nonce()
        h = self.u.key.headers("POST", "/api/queue", body, self.u.id, time, nonce)
        variants = {
            "body": ("POST", "/api/queue", body + b" ", h),
            "method": ("PUT", "/api/queue", body, h),
            "path": ("POST", "/api/queue/", body, h),
            "request": ("POST", "/api/queue?x=1", body, h),
            "time": ("POST", "/api/queue", body, {**h, "X-Too-Timestamp": str(time + 1)}),
            "nonce": ("POST", "/api/queue", body, {**h, "X-Too-Nonce": auth.new_nonce()}),
            "device": ("POST", "/api/queue", body, {**h, "X-Too-Device": self.other.id}),
        }
        tasks_before = self.s.database.sql("SELECT count(*) FROM jobs", value=True)
        for name, (method, path, content, headers) in variants.items():
            with self.subTest(change=name):
                answer = self.s.client.request(method, path, content=content, follow_redirects=False,
                                                  headers={**headers, "content-type": "application/json"})  # fmt: skip
                self.assertIn(answer.status_code, (307, 401, 404, 405), answer.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM jobs", value=True), tasks_before, "zmienione żądanie utworzyło zadanie")

    def test_repeating_request_is_replay_409(self) -> None:
        nonce = auth.new_nonce()
        first = self.u.post("/api/queue", {"kind": "test.zadanie"}, nonce=nonce)
        second = self.u.post("/api/queue", {"kind": "test.zadanie"}, nonce=nonce)
        self.assertEqual((first.status_code, second.status_code, second.json()["code"]), (201, 409, "E_REPLAY"))
        # Ten sam nonce innego urządzenia jest niezależny, a kradzież nagłówków nie pozwala zmienić ciała.
        self.assertEqual(self.other.get("/api/status", nonce=nonce).status_code, 200)

    def test_repeated_signature_registered_before_time_window_is_rejected(self) -> None:
        # Czas podpisu ma pełne sekundy: przy +121 s przełom sekundy między testem a rdzeniem daje różnicę 120 s, czyli jeszcze
        # w oknie, więc przesunięcie w przód ma sekundę zapasu.
        for offset in (-121, 122, -3600, 86400):
            with self.subTest(offset=offset):
                self.assertEqual(self.u.get("/api/status", time=auth.unix_time() + offset).status_code, 401)

    def test_repeating_command_envelope_id_does_not_start_second_turn(self) -> None:
        conversation = self.u.post("/api/conversations", {"title": "idempotencja"}).json()["conversationId"]
        envelope = {"type": "chat.message", "id": str(uuid.uuid4()), "sessionId": "system", "status": "pending",
                   "timestamp": "2026-10-14T00:00:00.000Z", "payload": {"conversationId": conversation, "text": "raz"}}  # fmt: skip
        first = self.u.post("/api/commands", envelope).json()
        second = self.u.post("/api/commands", envelope).json()
        self.assertEqual((first["duplicate"], second["duplicate"]), (False, True))
        self.assertEqual(first["messageId"], second["messageId"])
        self.s.services.conversations and self.s.in_loop(self.s.services.conversations.wait_idle)
        user = self.s.database.sql("SELECT count(*) FROM messages WHERE conversation_id = $1 AND role = 'user'",
                                      uuid.UUID(conversation), value=True)  # fmt: skip
        self.assertEqual(user, 1)

    def test_changed_envelope_not_matching_contract_is_rejected(self) -> None:
        invalid = [
            {"type": "chat.message"},
            {"type": "device.revoke", "id": str(uuid.uuid4()), "sessionId": "s", "status": "pending",
             "timestamp": "2026-10-14T00:00:00.000Z", "payload": {"deviceId": self.other.id}},
        ]
        for envelope in invalid:
            with self.subTest(kind=envelope["type"]):
                self.assertEqual(self.u.post("/api/commands", envelope).status_code, 400)
        self.assertIsNone(self.s.database.sql("SELECT revoked_at FROM devices WHERE id = $1", self.other.id, one=True)["revoked_at"])

    @known_issue("ERROR-C6-08", "POST /api/commands przyjmuje kopertę z id, które nie jest UUID (np. „nie-uuid”, megabajtowy napis) i ze znacznikiem czasu, "
                              "który nie jest RFC 3339 — Envelope.from_dict nie sprawdza formatów, a id trafia jako klucz idempotencji do bazy.")  # fmt: skip
    def test_envelope_with_non_uuid_id_and_bad_time_is_rejected(self) -> None:
        conversation = self.u.post("/api/conversations", {}).json()["conversationId"]
        envelope = {"type": "chat.message", "id": "nie-uuid", "sessionId": "s", "status": "pending", "timestamp": "today",
                   "payload": {"conversationId": conversation, "text": "x"}}  # fmt: skip
        self.assertEqual(self.u.post("/api/commands", envelope).status_code, 400)


@require_db
class TestSpoofingAndFuzzing(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()
        cls.victim = cls.s.device("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_device_spoofing_with_foreign_key_or_unknown_id(self) -> None:
        foreign = auth.DeviceKey()
        attempts = {
            "id ofiary, klucz atakującego": {"device_id": self.victim.id, "sign_with_key": self.u.key},
            "id ofiary, klucz obcy": {"device_id": self.victim.id, "sign_with_key": foreign},
            "nieznane id": {"device_id": str(uuid.uuid4()), "sign_with_key": foreign},
            "id nie-uuid": {"device_id": "../../etc/passwd", "sign_with_key": foreign},
            "id puste": {"device_id": "", "sign_with_key": foreign},
            "id z SQL": {"device_id": "' OR '1'='1", "sign_with_key": foreign},
        }
        for name, args in attempts.items():
            with self.subTest(attempt=name):
                answer = self.u.get("/api/devices", **args)
                self.assertEqual(answer.status_code, 401, answer.text)

    def test_degenerate_signatures_are_rejected(self) -> None:
        targets = {
            "empty": "",
            "zeros": base64.b64encode(bytes(64)).decode(),
            "za krótki": base64.b64encode(bytes(10)).decode(),
            "nie base64": "@@@@",
            "huge": "A" * 100_000,
        }
        for name, signature in targets.items():
            with self.subTest(signature=name):
                h = self.u.key.headers("GET", "/api/status", b"", self.u.id)
                h["X-Too-Signature"] = signature
                try:
                    answer = self.s.client.get("/api/status", headers=h)
                except Exception as exception:  # noqa: BLE001 - serwer może uciąć nagłówek, ale nie wolno się wywrócić
                    self.fail(f"wyjątek zamiast odpowiedzi: {exception!r}")
                self.assertIn(answer.status_code, (400, 401, 431), answer.text)

    def test_malicious_inputs_never_give_500(self) -> None:
        paths = ["/api/conversations/' OR 1=1--/messages", "/api/conversations/../../etc/passwd/messages",
                   "/api/memory/%00", "/api/queue/9999999999/approve", "/api/queue/-1/reject",
                   "/api/audit?limit=-5&before=abc", "/api/memory/search?q=" + "A" * 50_000,
                   "/api/memory/search?q=%27%3B%20DROP%20TABLE%20memory%3B--&maxDistance=nan",
                   "/api/decisions?status=%00", "/api/events?mode=readout&last_event_id=9999999999999999999999"]  # fmt: skip
        for path in paths:
            for method in ("GET", "POST", "DELETE"):
                with self.subTest(method=method, path=path[:60]):
                    answer = self.u.request(method, path, {} if method == "POST" else None)
                    self.assertLess(answer.status_code, 500, answer.text[:200])

    def test_malicious_bodies_do_not_give_500(self) -> None:
        invalid = [b"{", b"[]", b"null", b'"x"', b"\xff\xfe\x00", b"{" * 5000, b'{"text": "' + b"a" * 3_000_000 + b'"}',
               json.dumps({"text": {"a": ["b"] * 10}}).encode()]  # fmt: skip
        conversation = self.u.post("/api/conversations", {}).json()["conversationId"]
        for body in invalid:
            with self.subTest(length=len(body), start=body[:10]):
                for path in (f"/api/conversations/{conversation}/messages", "/api/memory", "/api/queue", "/api/commands"):
                    answer = self.u.post(path, body=body)
                    self.assertLess(answer.status_code, 500, f"{path}: {answer.text[:200]}")

    @known_issue("ERROR-C6-09", "Niesparowany surogat w JSON („\\ud800”) w polu text żądań POST /api/memory, /api/conversations/{id}/messages i /api/queue "
                              "kończy się wyjątkiem asyncpg DataError/UnicodeEncodeError i odpowiedzią 500 zamiast 400.")  # fmt: skip
    def test_unpaired_surrogate_in_text_gives_400_not_500(self) -> None:
        conversation = self.u.post("/api/conversations", {}).json()["conversationId"]
        body_memory = b'{"kind": "long_term", "text": "\\ud800"}'
        targets = {f"/api/conversations/{conversation}/messages": b'{"text": "\\ud800", "clientId": "x"}', "/api/memory": body_memory,
                "/api/queue": b'{"kind": "test.zadanie", "title": "\\ud800"}'}  # fmt: skip
        invalid_items = []
        for path, body in targets.items():
            try:
                code = self.u.post(path, body=body).status_code
            except Exception as exception:  # noqa: BLE001 - wyjątek serwera = 500
                code = f"wyjątek {type(exception).__name__}"
            if code != 400:
                invalid_items.append(f"{path}: {code}")
        self.assertEqual(invalid_items, [])

    @known_issue("ERROR-C6-10", "Identyfikator zadania poza zakresem int64 (POST /api/queue/99999999999999999999/zatwierdz) kończy się "
                              "OverflowError z asyncpg i odpowiedzią 500 zamiast 404/400.")  # fmt: skip
    def test_task_id_outside_int64_range_gives_404_not_500(self) -> None:
        for action in ("approve", "reject"):
            with self.subTest(action=action):
                try:
                    code = self.u.post(f"/api/queue/99999999999999999999/{action}").status_code
                except Exception as exception:  # noqa: BLE001
                    self.fail(f"wyjątek serwera: {type(exception).__name__}")
                self.assertIn(code, (400, 404))

    def test_error_responses_do_not_reveal_internals(self) -> None:
        answers = [self.s.client.get("/api/status"), self.s.client.get("/api/nie-ma"), self.u.get("/api/conversations/nie-uuid/messages"),
                      self.u.post("/api/memory", body=b"{")]  # fmt: skip
        for answer in answers:
            text = answer.text
            for forbidden in ("Traceback", "asyncpg", "File \"", "/danaco", "psycopg", "SELECT ", "postgres"):
                self.assertNotIn(forbidden, text, f"{answer.url}: {text[:200]}")

    @known_issue("ERROR-C6-02", "Brak limitu szybkości dla nieudanych uwierzytelnień i dla tras z podpisem: każde żądanie z błędnym "
                              "podpisem kosztuje zapytanie do bazy; 300 żądań z rzędu nigdy nie dostaje E_RATE_LIMITED.")  # fmt: skip
    def test_flood_of_bad_signatures_triggers_rate_limit(self) -> None:
        foreign = auth.DeviceKey()
        codes = {self.u.get("/api/status", sign_with_key=foreign).status_code for _ in range(300)}
        self.assertIn(429, codes)

    def test_flood_of_bad_signatures_does_not_flood_audit_log(self) -> None:
        before = self.s.database.sql("SELECT count(*) FROM audit_log", value=True)
        foreign = auth.DeviceKey()
        for _ in range(150):
            self.u.get("/api/status", sign_with_key=foreign)
        after = self.s.database.sql("SELECT count(*) FROM audit_log", value=True)
        self.assertLess(after - before, 30, f"{after - before} wpisów audytu po 150 błędnych podpisach")


@require_db
class TestWsSpoofing(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()
        cls.victim = cls.s.device("windows")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_ws_rejects_spoofing_and_answer_to_foreign_challenge(self) -> None:
        foreign = auth.DeviceKey()
        variants = {"cudzy klucz": {"device_id": self.victim.id, "key": self.u.key},
                    "obcy klucz": {"device_id": self.victim.id, "key": foreign},
                    "nieznane id": {"device_id": str(uuid.uuid4()), "key": foreign}}  # fmt: skip
        for name, args in variants.items():
            with self.subTest(variant=name), self.assertRaises(WebSocketDisconnect), self.s.client.websocket_connect("/ws") as ws:
                challenge = ws.receive_json()
                ws.send_json(self.u.answer_challenge(challenge, **args))
                for _ in range(5):
                    ws.receive_json()

    def test_ws_challenge_is_not_valid_for_other_connection(self) -> None:
        with self.s.client.websocket_connect("/ws") as first:
            challenge_a = first.receive_json()
            with self.s.client.websocket_connect("/ws") as second:
                second.receive_json()
                second.send_json(self.u.answer_challenge(challenge_a))  # To jest odpowiedź na wyzwanie z innego gniazda.
                with self.assertRaises(WebSocketDisconnect):
                    for _ in range(5):
                        second.receive_json()


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
