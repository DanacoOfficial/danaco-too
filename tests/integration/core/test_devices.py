# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_devices.py
# Responsibility:   Implements test_devices.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”): rejestracja kodem, podpisane żądania, nonce, okno czasu, rotacja klucza, odwołanie."""

import json
import time
import unittest
import uuid
from unittest import mock

from danaco_too import auth, ws
from helpers import Environment, require_db
from starlette.websockets import WebSocketDisconnect


@require_db
class TestRegistration(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_registration_with_code_returns_id_level_and_contract_version(self) -> None:
        u = auth_device(self.s, "android")
        answer = u.register(self.s.new_code())
        self.assertEqual(answer.status_code, 201, answer.text)
        data = answer.json()
        self.assertEqual((data["level"], data["contractVersion"]), ("full", "0.6.0"))
        uuid.UUID(data["deviceId"])
        line = self.s.database.sql("SELECT type, level, public_key, revoked_at FROM devices WHERE id = $1", uuid.UUID(data["deviceId"]), one=True)
        self.assertEqual((line["type"], line["level"], line["public_key"]), ("android", "full", u.key.public_b64))

    def test_browser_gets_browser_level(self) -> None:
        self.assertEqual(self.s.device("browser").get("/api/devices").status_code, 200)
        line = self.s.database.sql("SELECT level FROM devices WHERE type = 'browser' LIMIT 1", one=True)
        self.assertEqual(line["level"], "browser")

    def test_code_is_single_use(self) -> None:
        code = self.s.new_code()
        self.assertEqual(auth_device(self.s).register(code).status_code, 201)
        second = auth_device(self.s).register(code)
        self.assertEqual((second.status_code, second.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))

    def test_unknown_code_and_expired_code(self) -> None:
        unknown = auth_device(self.s).register("AAAAAAAAAA")
        self.assertEqual((unknown.status_code, unknown.json()["code"]), (403, "E_PAIRING_CODE_INVALID"))
        expired = auth_device(self.s).register(self.s.new_code(expires_in_s=-5))
        self.assertEqual((expired.status_code, expired.json()["code"]), (403, "E_PAIRING_CODE_EXPIRED"))

    def test_code_in_db_is_only_hash(self) -> None:
        code = self.s.new_code()
        auth_device(self.s).register(code)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM pairing_codes WHERE code_hash = $1", auth.code_hash(code), value=True), 1)
        columns = {w["column_name"] for w in self.s.database.sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'pairing_codes'")}
        self.assertNotIn("code", columns)

    def test_registration_requires_proof_of_key_possession(self) -> None:
        u = auth_device(self.s)
        code = self.s.new_code()
        data = {"pairingCode": code, "deviceName": "x", "deviceType": "android", "publicKey": u.key.public_b64}
        body = json.dumps(data, separators=(",", ":")).encode()
        foreign = auth.DeviceKey()  # Ktoś podpisuje cudzym kluczem.
        headers = foreign.headers("POST", "/api/devices/registration", body, auth.REGISTRATION)
        answer = self.s.client.post("/api/devices/registration", content=body, headers={**headers, "content-type": "application/json"})
        self.assertEqual((answer.status_code, answer.json()["code"]), (401, "E_UNAUTHORIZED"))
        without_signature = self.s.client.post("/api/devices/registration", content=body, headers={"content-type": "application/json"})
        self.assertEqual(without_signature.status_code, 401)
        # Kod nie został zużyty przez nieudane próby.
        self.assertEqual(u.register(code).status_code, 201)

    def test_wrong_key_format_and_fields(self) -> None:
        u = auth_device(self.s)
        answer = u.register(self.s.new_code(), publicKey="A" * 44)  # Nie jest kluczem Ed25519 o 32 bajtach? 44×'A' = 33 bajty.
        self.assertEqual(answer.status_code, 400)
        missing_field = self.s.client.post("/api/devices/registration", content=b"{}", headers={"content-type": "application/json"})
        self.assertEqual(missing_field.status_code, 400)
        self.assertIn("pairingCode", missing_field.json()["message"])

    def test_same_key_cannot_have_two_active_devices(self) -> None:
        first = auth_device(self.s)
        self.assertEqual(first.register(self.s.new_code()).status_code, 201)
        second = auth_device(self.s)
        second.key = first.key
        answer = second.register(self.s.new_code())
        self.assertEqual((answer.status_code, answer.json()["code"]), (409, "E_CONFLICT"))

    def test_too_many_wrong_codes_block_guessing_but_not_valid_code(self) -> None:
        s = Environment(pairing_failures_per_10min=3).start()
        try:
            for _ in range(3):
                self.assertEqual(auth_device(s).register("BBBBBBBBBB").status_code, 403)
            blocked = auth_device(s).register("CCCCCCCCCC")
            self.assertEqual((blocked.status_code, blocked.json()["code"]), (429, "E_RATE_LIMITED"))
            genuine = auth_device(s).register(s.new_code())
            self.assertEqual(genuine.status_code, 201, genuine.text)
        finally:
            s.stop()

    def test_pairing_next_device_via_registered(self) -> None:
        phone = self.s.device("android")
        answer = phone.post("/api/devices/pairing")
        self.assertEqual(answer.status_code, 201, answer.text)
        code = answer.json()["code"]
        self.assertEqual(len(code), 10)
        computer = auth_device(self.s, "windows")
        self.assertEqual(computer.register(code).status_code, 201)
        browser = self.s.device("browser")
        self.assertEqual(browser.post("/api/devices/pairing").status_code, 403)  # Dostęp ma tylko urządzenie full.


@require_db
class TestSignedRequests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_valid_request_passes_and_refreshes_last_seen(self) -> None:
        self.assertEqual(self.u.get("/api/devices").status_code, 200)
        self.assertIsNotNone(self.s.database.sql("SELECT last_seen FROM devices WHERE id = $1", uuid.UUID(self.u.id), value=True))

    def test_without_signature_headers(self) -> None:
        answer = self.s.client.get("/api/devices")
        self.assertEqual((answer.status_code, answer.json()["code"]), (401, "E_UNAUTHORIZED"))

    def test_changed_target_body_or_method_breaks_signature(self) -> None:
        body = b'{"title":"a"}'
        headers = self.u.key.headers("POST", "/api/conversations", body, self.u.id)
        for name, call in {
            "ciało": lambda: self.s.client.post("/api/conversations", content=b'{"title":"b"}', headers=headers),
            "ścieżka": lambda: self.s.client.post("/api/conversations?x=1", content=body, headers=headers),
            "method": lambda: self.s.client.put("/api/conversations", content=body, headers=headers),
        }.items():
            with self.subTest(change=name):
                answer = call()
                self.assertIn(answer.status_code, (401, 405), answer.text)

    def test_repeated_nonce_to_replay(self) -> None:
        nonce = auth.new_nonce()
        self.assertEqual(self.u.get("/api/devices", nonce=nonce).status_code, 200)
        replay = self.u.get("/api/devices", nonce=nonce)
        self.assertEqual((replay.status_code, replay.json()["code"]), (409, "E_REPLAY"))

    def test_timestamp_outside_window(self) -> None:
        for offset in (-300, 300):
            answer = self.u.get("/api/devices", time=int(time.time()) + offset)
            self.assertEqual((answer.status_code, answer.json()["code"]), (401, "E_UNAUTHORIZED"), offset)

    def test_unknown_device_and_foreign_key(self) -> None:
        unknown_items = self.u.get("/api/devices", device_id=str(uuid.uuid4()))
        self.assertEqual(unknown_items.status_code, 401)
        foreign_one = self.u.get("/api/devices", sign_with_key=auth.DeviceKey())
        self.assertEqual(foreign_one.status_code, 401)
        invalid_id = self.u.get("/api/devices", device_id="nie-uuid")
        self.assertEqual(invalid_id.status_code, 401)

    def test_invalid_format_nonce_i_nonce_per_device(self) -> None:
        self.assertEqual(self.u.get("/api/devices", nonce="short").status_code, 401)
        second = self.s.device()
        common = auth.new_nonce()
        self.assertEqual(self.u.get("/api/devices", nonce=common).status_code, 200)
        self.assertEqual(second.get("/api/devices", nonce=common).status_code, 200)  # Nonce jest per urządzenie.

    def test_failed_authentication_leaves_audit_entry_without_headers(self) -> None:
        self.s.client.get("/api/devices", headers={"X-Too-Device": "x", "X-Too-Signature": "SECRET-SIGNATURE"})
        entries = self.s.database.sql("SELECT * FROM audit_log WHERE action = 'auth.failed'")
        self.assertGreaterEqual(len(entries), 1)
        self.assertNotIn("SECRET-SIGNATURE", json.dumps([str(w) for w in entries]))


@require_db
class TestKeysAndRevocation(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_key_refresh_old_stops_working_new_works(self) -> None:
        u = self.s.device()
        old = u.key
        next_item = auth.DeviceKey()
        evidence = next_item.sign(auth.rotation_text(u.id, next_item.public_b64))
        answer = u.post("/api/devices/key", {"newPublicKey": next_item.public_b64, "proof": evidence})
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(answer.json()["deviceId"], u.id)
        self.assertEqual(u.get("/api/devices", sign_with_key=old).status_code, 401)
        u.key = next_item
        self.assertEqual(u.get("/api/devices").status_code, 200)
        self.assertIsNotNone(self.s.database.sql("SELECT key_rotated_at FROM devices WHERE id = $1", uuid.UUID(u.id), value=True))

    def test_refresh_requires_proof_of_possession_of_new_key(self) -> None:
        u = self.s.device()
        next_item = auth.DeviceKey()
        invalid_evidence = auth.DeviceKey().sign(auth.rotation_text(u.id, next_item.public_b64))
        answer = u.post("/api/devices/key", {"newPublicKey": next_item.public_b64, "proof": invalid_evidence})
        self.assertEqual(answer.status_code, 401)
        same_one = u.post("/api/devices/key", {"newPublicKey": u.key.public_b64, "proof": u.key.sign(auth.rotation_text(u.id, u.key.public_b64))})
        self.assertEqual(same_one.status_code, 400)

    def test_revocation_by_other_device_blocks_requests_and_streams(self) -> None:
        phone, computer = self.s.device("android"), self.s.device("windows")
        # Oczekujące zatwierdzenie utworzone przez odwoływane urządzenie zostaje anulowane.
        task = phone.post("/api/queue", {"kind": "test.zadanie", "title": "do zatwierdzenia", "requiresApproval": True})
        self.assertEqual(task.status_code, 201, task.text)
        code = phone.post("/api/devices/pairing").json()["code"]
        with phone.open_ws() as (ws, _):
            answer = computer.post(f"/api/devices/{phone.id}/revoke")
            self.assertEqual(answer.status_code, 200, answer.text)
            self.assertIsNotNone(answer.json()["revokedAt"])
            # Gniazdo odwołanego urządzenia zostaje zamknięte kodem 4403.
            from starlette.websockets import WebSocketDisconnect

            with self.assertRaises(WebSocketDisconnect) as context:
                for _ in range(50):
                    ws.receive_json()
            self.assertEqual(context.exception.code, 4403)
        rejected = self.s.database.sql("SELECT state FROM jobs WHERE id = $1", task.json()["id"], one=True)
        self.assertEqual(rejected["state"], "rejected")
        blocked_items = phone.get("/api/devices")
        self.assertEqual((blocked_items.status_code, blocked_items.json()["code"]), (403, "E_DEVICE_REVOKED"))
        # Kod rejestracji utworzony przez odwołane urządzenie przestaje działać.
        fresh = auth_device(self.s).register(code)
        self.assertEqual(fresh.status_code, 403)
        self.assertEqual(fresh.json()["code"], "E_PAIRING_CODE_EXPIRED")

    def test_browser_does_not_revoke_devices(self) -> None:
        browser, phone = self.s.device("browser"), self.s.device("android")
        self.assertEqual(browser.post(f"/api/devices/{phone.id}/revoke").status_code, 403)

    def test_revocation_of_nonexistent_and_device_list(self) -> None:
        u = self.s.device()
        self.assertEqual(u.post(f"/api/devices/{uuid.uuid4()}/revoke").status_code, 404)
        self.assertEqual(u.post("/api/devices/nie-uuid/revoke").status_code, 404)
        elements = u.get("/api/devices").json()["items"]
        self.assertTrue(any(e["deviceId"] == u.id for e in elements))
        for element in elements:
            self.assertNotIn("publicKey", element)

    def test_everything_leaves_audit_entries_without_content(self) -> None:
        u = self.s.device()
        next_item = auth.DeviceKey()
        evidence = next_item.sign(auth.rotation_text(u.id, next_item.public_b64))
        self.assertEqual(u.post("/api/devices/key", {"newPublicKey": next_item.public_b64, "proof": evidence}).status_code, 200)
        actions = {w["action"] for w in self.s.database.sql("SELECT DISTINCT action FROM audit_log")}
        self.assertTrue({"device.register", "device.key_rotate"} <= actions, actions)
        for line in self.s.database.sql("SELECT params_redacted::text AS p FROM audit_log WHERE params_redacted IS NOT NULL"):
            self.assertNotIn("publicKey", line["p"])
        self.assertIsNone(self.s.database.sql("SELECT audit_log_verify()", value=True))


@require_db
class TestRevocationClosesStreams(unittest.TestCase):
    """Ustalenie „Odwołanie z CLI nie zamyka WS/SSE; SSE nie sprawdza odwołania”: odwołanie w innym procesie (konsola admin) zamyka strumienie dzięki pg_notify, a okresowe sprawdzenie jest zapasem."""

    LIMIT_S = 10.0

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(heartbeat_s=0.2).start()
        cls.panel = cls.s.device("windows")
        cls.s.wait(lambda: cls.s.app.state.listener_revocations.ready.is_set())

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_revocation_by_separate_service_closes_open_sse_via_notification(self) -> None:
        phone = self.s.device("android")
        with mock.patch.object(ws, "REVOCATION_CHECK_PERIOD_S", 3600.0):  # Działa tylko powiadomienie, bez okresowego sprawdzenia.
            stream = phone.sse_in_background()
            self.assertTrue(stream.ready.wait(self.LIMIT_S), stream.lines)
            self.assertEqual(self.s.services.hub.subscribers_count(), 1)
            start = time.monotonic()
            self.s.revoke_like_console(phone.id)  # Osobny DeviceService i osobne centrum zdarzeń: hub aplikacji o tym nie wie.
            self.assertTrue(stream.end.wait(self.LIMIT_S), "strumień SSE nie został zamknięty po odwołaniu")
            self.assertLess(time.monotonic() - start, 3.0)
        self.assertIsNone(stream.error)
        self.s.wait(lambda: self.s.services.hub.subscribers_count() == 0)

    def test_periodic_revocation_check_closes_sse_and_ws_without_notification(self) -> None:
        phone = self.s.device("android")
        with mock.patch.object(ws, "REVOCATION_CHECK_PERIOD_S", 0.3):
            stream = phone.sse_in_background()
            self.assertTrue(stream.ready.wait(self.LIMIT_S))
            with phone.open_ws() as (socket, _):
                # Odwołanie następuje bez pg_notify: tylko zapis w bazie (na przykład ręczna zmiana albo utrata powiadomienia).
                self.s.database.sql("UPDATE devices SET revoked_at = now() WHERE id = $1", uuid.UUID(phone.id))
                self.assertTrue(stream.end.wait(self.LIMIT_S), "SSE nie zauważył odwołania")
                with self.assertRaises(WebSocketDisconnect) as context:
                    for _ in range(200):
                        socket.receive_json()
                self.assertEqual(context.exception.code, 4403)
        self.assertIn("event: error", stream.lines)
        self.assertTrue(any("E_DEVICE_REVOKED" in line for line in stream.lines), stream.lines)
        self.s.wait(lambda: self.s.services.hub.subscribers_count() == 0)

    def test_notification_about_foreign_or_broken_identifier_does_not_close_streams(self) -> None:
        phone = self.s.device("android")
        with mock.patch.object(ws, "REVOCATION_CHECK_PERIOD_S", 3600.0):
            stream = phone.sse_in_background()
            self.assertTrue(stream.ready.wait(self.LIMIT_S))
            for content in (str(uuid.uuid4()), "nie-uuid", ""):
                self.s.database.sql("SELECT pg_notify('too_revoke', $1)", content, value=True)
            time.sleep(0.5)
            self.assertFalse(stream.end.is_set())
            self.s.revoke_like_console(phone.id)
            self.assertTrue(stream.end.wait(self.LIMIT_S))


def auth_device(environment, kind: str = "android"):
    from helpers import Device

    return Device(environment, kind, f"nowe-{kind}")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
