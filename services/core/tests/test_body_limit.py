# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_body_limit.py
# Responsibility:   Implements test_body_limit.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Limit ciała żądania (ustalenie „Ciało żądania buforowane przed limitem”): odrzucenie przed uwierzytelnieniem po nagłówku Content-Length i w strumieniu bez nagłówka."""

import asyncio
import json
import unittest
from typing import Any

try:
    from danaco_too.application import create_app
    from danaco_too.body_limit import BODY_LIMIT_B, BodyLimit
    from danaco_too.config import load_config
    from starlette.applications import Starlette
    from starlette.middleware import Middleware
    from starlette.requests import Request
    from starlette.responses import JSONResponse
    from starlette.routing import Route
    from starlette.testclient import TestClient

    MISSING = None
except (ImportError, RuntimeError) as error:  # Na przykład brakuje starlette albo zależności rdzenia.
    MISSING = error

VOICE_LIMIT_B = 10_000_000


def build_sample_app(events: list[str]) -> "Starlette":
    """Atrapa trasy: „uwierzytelnienie” czyta całe ciało (jak devices.authenticate), dopiero potem wchodzi do handlera."""

    async def route(request: Request) -> JSONResponse:
        await request.body()
        events.append("authentication")
        return JSONResponse({"ok": True})

    return Starlette(
        routes=[Route("/api/queue", route, methods=["POST"]), Route("/api/voice/recognize", route, methods=["POST"])],
        middleware=[Middleware(BodyLimit, limit_b=BODY_LIMIT_B, path_limits={"/api/voice/recognize": VOICE_LIMIT_B})],
    )


@unittest.skipIf(MISSING is not None, f"brak zależności rdzenia: {MISSING}")
class TestHeaderContentLength(unittest.TestCase):
    def setUp(self) -> None:
        self.events: list[str] = []
        self.client = TestClient(build_sample_app(self.events))

    def test_body_over_limit_is_rejected_before_authentication(self) -> None:
        answer = self.client.post("/api/queue", content=b"x" * (BODY_LIMIT_B + 1))
        self.assertEqual(answer.status_code, 400)
        self.assertEqual(answer.json(), {"code": "E_BAD_REQUEST", "message": "Ciało żądania jest zbyt duże (limit 2 MB).", "status": "error"})
        self.assertEqual(self.events, [], "handler (uwierzytelnienie) nie powinien się wykonać")
        self.assertEqual(answer.headers["content-type"], "application/json")

    def test_body_within_limit_passes(self) -> None:
        answer = self.client.post("/api/queue", content=b"x" * BODY_LIMIT_B)
        self.assertEqual(answer.status_code, 200)
        self.assertEqual(self.events, ["authentication"])

    def test_speech_recordings_have_higher_limit(self) -> None:
        three_mb = b"x" * 3_000_000
        self.assertEqual(self.client.post("/api/voice/recognize", content=three_mb).status_code, 200)
        self.assertEqual(self.client.post("/api/queue", content=three_mb).status_code, 400)
        too_big = self.client.post("/api/voice/recognize", content=b"x" * (VOICE_LIMIT_B + 1))
        self.assertEqual((too_big.status_code, too_big.json()["code"]), (400, "E_BAD_REQUEST"))
        self.assertIn("10 MB", too_big.json()["message"])
        self.assertEqual(self.events, ["authentication"])  # Przechodzi tylko nagranie 3 MB; reszta jest odrzucona przed handlerem.

    def test_full_app_rejects_before_authentication_and_voice_limit_comes_from_config(self) -> None:
        client = TestClient(create_app(load_config({"DANACO_TOO_SPEECH_MAX_AUDIO_BYTES": "3000000"})))
        large = client.post("/api/queue", content=b"x" * (BODY_LIMIT_B + 1))
        self.assertEqual((large.status_code, large.json()["code"]), (400, "E_BAD_REQUEST"))  # To nie jest 503 braku bazy.
        small = client.post("/api/queue", json={"kind": "x"})
        self.assertEqual((small.status_code, small.json()["code"]), (503, "E_DATABASE_UNAVAILABLE"))
        voice = client.post("/api/voice/recognize", content=b"x" * 3_000_001)
        self.assertEqual((voice.status_code, voice.json()["code"]), (400, "E_BAD_REQUEST"))
        voice_ok = client.post("/api/voice/recognize", content=b"x" * 2_500_000)
        self.assertEqual((voice_ok.status_code, voice_ok.json()["code"]), (503, "E_DATABASE_UNAVAILABLE"))


@unittest.skipIf(MISSING is not None, f"brak zależności rdzenia: {MISSING}")
class TestStreamWithoutHeader(unittest.TestCase):
    """Test wywołuje ASGI wprost: chunked bez Content-Length, liczenie bajtów i przerwanie po przekroczeniu limitu."""

    def call(self, path: str, chunks: list[bytes], events: list[str]) -> tuple[list[dict[str, Any]], int]:
        app = build_sample_app(events)
        sent: list[dict[str, Any]] = []
        read_items = 0
        queue = [{"type": "http.request", "body": k, "more_body": True} for k in chunks]
        queue[-1]["more_body"] = False

        async def receive() -> dict[str, Any]:
            nonlocal read_items
            if not queue:
                await asyncio.sleep(3600)  # Klient czeka na odpowiedź.
            read_items += 1
            return queue.pop(0)

        async def send(message: dict[str, Any]) -> None:
            sent.append(message)

        scope = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "path": path,
            "raw_path": path.encode(), "query_string": b"", "root_path": "", "scheme": "http",
            "headers": [(b"transfer-encoding", b"chunked")], "client": ("127.0.0.1", 1), "server": ("testserver", 80),
        }  # fmt: skip
        asyncio.run(app(scope, receive, send))
        return sent, read_items

    def test_stream_over_limit_is_aborted_before_authentication(self) -> None:
        events: list[str] = []
        chunks = [b"x" * 1_000_000] * 6
        sent, read_items = self.call("/api/queue", chunks, events)
        self.assertEqual(sent[0]["status"], 400)
        content = json.loads(sent[1]["body"])
        self.assertEqual((content["code"], content["status"]), ("E_BAD_REQUEST", "error"))
        self.assertEqual(events, [])
        self.assertEqual(read_items, 3, "odczyt powinien stanąć na kawałku przekraczającym limit, a nie czytać całości")

    def test_stream_within_limit_passes(self) -> None:
        events: list[str] = []
        sent, _ = self.call("/api/queue", [b"x" * 1_000_000, b"y" * 1_000_000], events)
        self.assertEqual(sent[0]["status"], 200)
        self.assertEqual(events, ["authentication"])

    def test_recording_stream_has_voice_limit(self) -> None:
        events: list[str] = []
        sent, _ = self.call("/api/voice/recognize", [b"x" * 1_000_000] * 5, events)
        self.assertEqual(sent[0]["status"], 200)
        sent, read_items = self.call("/api/voice/recognize", [b"x" * 1_000_000] * 12, [])
        self.assertEqual(sent[0]["status"], 400)
        self.assertEqual(read_items, 11)

    def test_other_scope_types_are_untouched(self) -> None:
        calls: list[str] = []

        async def app(scope: Any, receive: Any, send: Any) -> None:
            calls.append(scope["type"])

        async def nothing() -> dict[str, Any]:
            return {}

        async def send(_: dict[str, Any]) -> None:
            return None

        asyncio.run(BodyLimit(app)({"type": "websocket", "path": "/ws"}, nothing, send))
        asyncio.run(BodyLimit(app)({"type": "lifespan"}, nothing, send))
        self.assertEqual(calls, ["websocket", "lifespan"])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
