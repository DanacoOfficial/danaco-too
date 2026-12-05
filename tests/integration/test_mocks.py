# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/test_mocks.py
# Responsibility:   Implements test_mocks.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy atrap: mock-model (strumień JSON procesu) i mock-core (HTTP, SSE, WebSocket)."""

import base64
import json
import os
import socket
import struct
import subprocess
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from mocks.mock_core import StubServer

STUB_DIRECTORY = Path(__file__).resolve().parent / "mocks"


def request(url: str, method: str = "GET", data: dict | None = None) -> tuple[int, dict]:
    content = json.dumps(data).encode() if data is not None else None
    http_request = urllib.request.Request(url, data=content, method=method)
    http_request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(http_request, timeout=5) as answer:
            return answer.status, json.loads(answer.read())
    except urllib.error.HTTPError as error:
        with error:
            return error.code, json.loads(error.read())


def client_frame(text: str) -> bytes:
    data = text.encode("utf-8")
    mask = os.urandom(4)
    encoded = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    return bytes([0x81, 0x80 | len(data)]) + mask + encoded if len(data) < 126 else (
        bytes([0x81, 0x80 | 126]) + struct.pack(">H", len(data)) + mask + encoded
    )


def read_server_frame(sock: socket.socket) -> str:
    header = sock.recv(2, socket.MSG_WAITALL)
    length = header[1] & 0x7F
    if length == 126:
        length = struct.unpack(">H", sock.recv(2, socket.MSG_WAITALL))[0]
    return sock.recv(length, socket.MSG_WAITALL).decode("utf-8")


class TestMockModel(unittest.TestCase):
    def _run(self, scenario: str) -> list[dict]:
        result = subprocess.run(
            [sys.executable, str(STUB_DIRECTORY / "mock_model.py"), "--name", scenario],
            input="question",
            capture_output=True,
            text=True,
            timeout=20,
            check=True,
        )
        return [json.loads(w) for w in result.stdout.splitlines()]

    def test_greeting_is_json_stream_without_tools(self) -> None:
        events = self._run("welcome")
        self.assertEqual(events[0]["type"], "system")
        self.assertEqual(events[0]["tools"], [])
        self.assertEqual(events[-1]["type"], "result")
        text = "".join(
            z["event"]["delta"]["text"] for z in events if z["type"] == "stream_event"
        )
        self.assertEqual(text, events[-1]["result"])

    def test_tool_use_delete_scenario(self) -> None:
        events = self._run("tool_use_delete")
        usage = [
            block
            for z in events
            if z["type"] == "assistant"
            for block in z["message"]["content"]
            if block["type"] == "tool_use"
        ]
        self.assertEqual([u["name"] for u in usage], ["delete"])

    def test_unknown_scenario_ends_with_error(self) -> None:
        result = subprocess.run(
            [sys.executable, str(STUB_DIRECTORY / "mock_model.py"), "--name", "nie-ma"],
            input="",
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        self.assertNotEqual(result.returncode, 0)


class TestMockCore(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = StubServer().start()
        cls.base = f"http://127.0.0.1:{cls.server.port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.stop()

    def test_health(self) -> None:
        code, data = request(f"{self.base}/api/health")
        self.assertEqual((code, data["status"]), (200, "ok"))
        self.assertEqual(set(data), {"status", "version", "sha"})

    def test_device_registration(self) -> None:
        code, data = request(
            f"{self.base}/pair",
            "POST",
            {"pairingCode": "ABCDE12345", "deviceName": "Telefon", "deviceType": "android", "publicKey": "a2V5"},
        )
        self.assertEqual(code, 200)
        self.assertEqual(data["type"], "device.registered")
        self.assertEqual(data["payload"]["level"], "full")

    def test_registration_with_wrong_code(self) -> None:
        code, data = request(f"{self.base}/pair", "POST", {"pairingCode": "BADCODE0000"})
        self.assertEqual(code, 403)
        self.assertEqual(data["payload"]["code"], "E_PAIRING_CODE_INVALID")
        self.assertEqual(data["status"], "error")

    def test_chat_message_command(self) -> None:
        code, data = request(
            f"{self.base}/v1/commands",
            "POST",
            {"type": "chat.message", "id": "1", "sessionId": "s", "payload": {}, "status": "ok", "timestamp": "t"},
        )
        self.assertEqual((code, data["status"]), (202, "pending"))

    def test_stream_sse(self) -> None:
        with urllib.request.urlopen(f"{self.base}/v1/events", timeout=5) as answer:
            content = answer.read().decode("utf-8")
        types = [w.split(": ", 1)[1] for w in content.splitlines() if w.startswith("event: ")]
        self.assertEqual(types, ["chat.chunk", "chat.chunk", "chat.chunk", "chat.end"])

    def test_websocket_chat(self) -> None:
        with socket.create_connection(("127.0.0.1", self.server.port), timeout=5) as sock:
            key = base64.b64encode(os.urandom(16)).decode()
            sock.sendall(
                (
                    "GET /v1/ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\n"
                    f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
                ).encode()
            )
            answer = b""
            while b"\r\n\r\n" not in answer:
                answer += sock.recv(1)
            self.assertIn(b"101", answer.split(b"\r\n")[0])
            sock.sendall(
                client_frame(
                    json.dumps(
                        {"type": "chat.message", "id": "1", "sessionId": "s", "status": "ok",
                         "timestamp": "t", "payload": {"conversationId": "c", "text": "cześć"}}
                    )
                )
            )
            types = [json.loads(read_server_frame(sock))["type"] for _ in range(4)]
            self.assertEqual(types, ["chat.chunk", "chat.chunk", "chat.chunk", "chat.end"])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
