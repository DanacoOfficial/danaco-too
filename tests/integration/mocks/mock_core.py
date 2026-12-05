#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/mocks/mock_core.py
# Responsibility:   Implements mock_core.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Atrapa rdzenia: minimalny serwer HTTP/WebSocket (tylko stdlib) z trasami, których używają klienty.

Trasy (jak w rdzeniu, decyzja „Kanał: WebSocket + SSE/HTTP”):
    GET  /api/health  , następnie {"status":"ok","version":"<stała atrapy, niezależna od wersji kontraktu i wydania>","sha":"mock"}
    POST /pair         , następnie rejestracja urządzenia (koperta device.register, następnie device.registered)
    POST /v1/commands  , następnie przyjęcie komendy (chat.message, następnie 202 + status pending)
    GET  /v1/events    , następnie strumień SSE: chat.chunk ×3 i chat.end
    GET  /v1/ws        , następnie WebSocket: na chat.message odsyła chat.chunk ×3 i chat.end

Odpowiedzi są kopertami zgodnymi z contracts/schemas/contract.json. Uruchomienie ręczne:
    python mock_core.py --port 18491
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import struct
import threading
import uuid
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FRAGMENTS = ["Dzień ", "dobry, ", "Danaco Official."]
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
BAD_CODE = "BADCODE0000"


def marker() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def envelope(kind: str, session: str, payload: dict, status: str = "ok") -> dict:
    return {
        "type": kind,
        "id": str(uuid.uuid4()),
        "sessionId": session,
        "payload": payload,
        "status": status,
        "timestamp": marker(),
    }


def error_envelope(code: str, description: str, session: str = "mock") -> dict:
    return envelope("error", session, {"code": code, "message": description}, status="error")


def answer_events(session: str, conversation: str) -> list[dict]:
    result = [
        envelope("chat.chunk", session, {"conversationId": conversation, "index": i, "text": text})
        for i, text in enumerate(FRAGMENTS)
    ]
    result.append(
        envelope(
            "chat.end",
            session,
            {"conversationId": conversation, "reason": "complete", "chunks": len(FRAGMENTS)},
        )
    )
    return result


def text_frame(text: str) -> bytes:
    data = text.encode("utf-8")
    header = bytearray([0x81])
    if len(data) < 126:
        header.append(len(data))
    elif len(data) < 65536:
        header += bytes([126]) + struct.pack(">H", len(data))
    else:
        header += bytes([127]) + struct.pack(">Q", len(data))
    return bytes(header) + data


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "MockCore/0.1"

    def log_message(self, format: str, *args) -> None:  # To jest sygnatura z biblioteki standardowej.
        return  # W testach panuje cisza.

    # Poniższe testy dotyczą tematu: pomocnicze.
    def _json(self, code: int, record: dict) -> None:
        content = json.dumps(record, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def _content_json(self) -> dict | None:
        length = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            return None

    # Poniższe testy dotyczą tematu: trasy.
    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            self._json(200, {"status": "ok", "version": "0.2.0", "sha": "mock"})
        elif path == "/v1/events":
            self._sse()
        elif path == "/v1/ws":
            self._websocket()
        else:
            self._json(404, error_envelope("E_NOT_FOUND", "Nie znaleziono żądanego zasobu."))

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        data = self._content_json()
        if data is None:
            self._json(400, error_envelope("E_BAD_REQUEST", "Nieprawidłowe żądanie: zły format JSON."))
        elif path == "/pair":
            self._registration(data)
        elif path == "/v1/commands":
            self._command(data)
        else:
            self._json(404, error_envelope("E_NOT_FOUND", "Nie znaleziono żądanego zasobu."))

    def _registration(self, data: dict) -> None:
        payload = data.get("payload", data)
        code = payload.get("pairingCode")
        if not code or code == BAD_CODE:
            self._json(
                403,
                error_envelope("E_PAIRING_CODE_INVALID", "Kod rejestracji jest nieprawidłowy lub został już użyty."),
            )
            return
        kind = payload.get("deviceType")
        level = "browser" if kind == "browser" else "full"
        self._json(
            200,
            envelope(
                "device.registered",
                data.get("sessionId", "mock"),
                {"deviceId": str(uuid.uuid4()), "level": level, "contractVersion": "0.5.0"},
            ),
        )

    def _command(self, data: dict) -> None:
        if data.get("type") != "chat.message":
            self._json(400, error_envelope("E_BAD_REQUEST", "Nieprawidłowe żądanie: nieobsługiwany typ komendy."))
            return
        self._json(202, envelope("chat.message", data.get("sessionId", "mock"), {}, status="pending"))

    def _sse(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        for event in answer_events("mock", "mock-conversation"):
            line = f"event: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
            self.wfile.write(line.encode("utf-8"))
            self.wfile.flush()
        self.close_connection = True

    def _websocket(self) -> None:
        key = self.headers.get("Sec-WebSocket-Key")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not key:
            self._json(400, error_envelope("E_BAD_REQUEST", "Nieprawidłowe żądanie: oczekiwano WebSocket."))
            return
        acceptance = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", acceptance)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        try:
            while True:
                opcode, content = self._read_frame()
                if opcode is None or opcode == 0x8:
                    self.wfile.write(b"\x88\x00")
                    return
                if opcode == 0x9:  # Na ping odpowiadamy pongiem.
                    self.wfile.write(bytes([0x8A, len(content)]) + content)
                    continue
                if opcode != 0x1:
                    continue
                try:
                    message = json.loads(content.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    self.wfile.write(text_frame(json.dumps(error_envelope("E_BAD_REQUEST", "Nieprawidłowe żądanie: zły format JSON."))))
                    continue
                if message.get("type") == "chat.message":
                    conversation = message.get("payload", {}).get("conversationId", "mock-conversation")
                    for event in answer_events(message.get("sessionId", "mock"), conversation):
                        self.wfile.write(text_frame(json.dumps(event, ensure_ascii=False)))
                else:
                    self.wfile.write(text_frame(json.dumps(error_envelope("E_BAD_REQUEST", "Nieprawidłowe żądanie: nieobsługiwany typ komendy."))))
                self.wfile.flush()
        except (ConnectionError, OSError):
            return

    def _read_frame(self) -> tuple[int | None, bytes]:
        header = self.rfile.read(2)
        if len(header) < 2:
            return None, b""
        opcode = header[0] & 0x0F
        masked = header[1] & 0x80
        length = header[1] & 0x7F
        if length == 126:
            length = struct.unpack(">H", self.rfile.read(2))[0]
        elif length == 127:
            length = struct.unpack(">Q", self.rfile.read(8))[0]
        mask = self.rfile.read(4) if masked else b""
        content = bytearray(self.rfile.read(length))
        if mask:
            for i in range(len(content)):
                content[i] ^= mask[i % 4]
        return opcode, bytes(content)


class StubServer:
    """Serwer w osobnym wątku; port 0 = system wybiera wolny port."""

    def __init__(self, host: str = "127.0.0.1", port: int = 0) -> None:
        self.server = ThreadingHTTPServer((host, port), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    @property
    def port(self) -> int:
        return self.server.server_address[1]

    def start(self) -> StubServer:
        self.thread.start()
        return self

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)


def main() -> int:
    parser = argparse.ArgumentParser(description="Atrapa rdzenia Danaco Too (HTTP/WS)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18491)
    args = parser.parse_args()
    server = StubServer(args.host, args.port)
    print(f"mock-core nasłuchuje na {args.host}:{server.port}", flush=True)
    try:
        server.server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
