# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/body_limit.py
# Responsibility:   Implements body_limit.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Limit rozmiaru ciała żądania jako czyste middleware ASGI (ustalenie „Ciało żądania buforowane przed limitem”).

Uwierzytelnienie podpisem (devices.authenticate) czyta całe ciało, żeby policzyć jego skrót, więc limit sprawdzany dopiero
w `body_json` działał za późno. Middleware stoi przed routingiem i uwierzytelnieniem:
- nagłówek `Content-Length` większy od limitu = odpowiedź błędu od razu, bez czytania ciała;
- strumień bez nagłówka (chunked) jest liczony w locie i przerywany po przekroczeniu limitu.
Odpowiedź ma format błędów API (`E_BAD_REQUEST`, status z kontraktu), bez nowego kodu błędu. Limit ogólny to 2 MB;
dla wybranych ścieżek (nagrania mowy `/api/voice/recognize`) obowiązuje wyższy, z konfiguracji.
Limity proxy (Caddy) i systemd (danaco-config) są poza repozytorium.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, MutableMapping
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .errors import ApiError

BODY_LIMIT_B = 2_000_000


class _LimitExceeded(Exception):
    """Wewnętrzny sygnał przerwania odczytu ciała (nie wychodzi poza middleware)."""


def limit_message(limit_b: int) -> str:
    return f"Ciało żądania jest zbyt duże (limit {limit_b / 1_000_000:g} MB)."


def _length_from_header(scope: Scope) -> int | None:
    for name, value in scope.get("headers", []):
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None


async def _reject(send: Send, limit_b: int) -> None:
    error = ApiError("E_BAD_REQUEST", limit_message(limit_b))
    content = json.dumps({**error.as_payload(), "status": "error"}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(content)).encode("ascii")),
        (b"connection", b"close"),  # reszta ciała nie zostanie przeczytana
    ]
    await send({"type": "http.response.start", "status": error.status, "headers": headers})
    await send({"type": "http.response.body", "body": content})


class BodyLimit:
    def __init__(self, app: ASGIApp, limit_b: int = BODY_LIMIT_B, path_limits: Mapping[str, int] | None = None) -> None:
        self.app = app
        self.limit_b = limit_b
        self.path_limits: Mapping[str, int] = path_limits or {}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = self.path_limits.get(scope.get("path", ""), self.limit_b)
        declared = _length_from_header(scope)
        if declared is not None and declared > limit:
            await _reject(send, limit)
            return

        state: MutableMapping[str, Any] = {"read": 0, "answer_started": False}

        async def counting_receive() -> Message:
            message = await receive()
            if message["type"] == "http.request":
                state["read"] += len(message.get("body", b""))
                if state["read"] > limit:
                    raise _LimitExceeded
            return message

        async def tracking_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                state["answer_started"] = True
            await send(message)

        try:
            await self.app(scope, counting_receive, tracking_send)
        except _LimitExceeded:
            if not state["answer_started"]:
                await _reject(send, limit)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
