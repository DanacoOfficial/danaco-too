# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Limit rozmiaru ciała żądania jako czyste middleware ASGI (ustalenie „Ciało żądania buforowane przed limitem”).

Uwierzytelnienie podpisem (devices.authenticate) czyta całe ciało, żeby policzyć jego skrót, więc limit sprawdzany dopiero
w `cialo_json` działał za późno. Middleware stoi przed routingiem i uwierzytelnieniem:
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

LIMIT_CIALA_B = 2_000_000


class _PrzekroczonoLimit(Exception):
    """Wewnętrzny sygnał przerwania odczytu ciała (nie wychodzi poza middleware)."""


def komunikat_limitu(limit_b: int) -> str:
    return f"Ciało żądania jest zbyt duże (limit {limit_b / 1_000_000:g} MB)."


def _dlugosc_z_naglowka(scope: Scope) -> int | None:
    for nazwa, wartosc in scope.get("headers", []):
        if nazwa == b"content-length":
            try:
                return int(wartosc)
            except ValueError:
                return None
    return None


async def _odrzuc(send: Send, limit_b: int) -> None:
    blad = ApiError("E_BAD_REQUEST", komunikat_limitu(limit_b))
    tresc = json.dumps({**blad.as_payload(), "status": "error"}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    naglowki = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(tresc)).encode("ascii")),
        (b"connection", b"close"),  # reszta ciała nie zostanie przeczytana
    ]
    await send({"type": "http.response.start", "status": blad.status, "headers": naglowki})
    await send({"type": "http.response.body", "body": tresc})


class LimitCiala:
    def __init__(self, app: ASGIApp, limit_b: int = LIMIT_CIALA_B, limity_sciezek: Mapping[str, int] | None = None) -> None:
        self.app = app
        self.limit_b = limit_b
        self.limity_sciezek: Mapping[str, int] = limity_sciezek or {}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = self.limity_sciezek.get(scope.get("path", ""), self.limit_b)
        zadeklarowana = _dlugosc_z_naglowka(scope)
        if zadeklarowana is not None and zadeklarowana > limit:
            await _odrzuc(send, limit)
            return

        stan: MutableMapping[str, Any] = {"odczytano": 0, "odpowiedz_rozpoczeta": False}

        async def odbierz() -> Message:
            wiadomosc = await receive()
            if wiadomosc["type"] == "http.request":
                stan["odczytano"] += len(wiadomosc.get("body", b""))
                if stan["odczytano"] > limit:
                    raise _PrzekroczonoLimit
            return wiadomosc

        async def wyslij(wiadomosc: Message) -> None:
            if wiadomosc["type"] == "http.response.start":
                stan["odpowiedz_rozpoczeta"] = True
            await send(wiadomosc)

        try:
            await self.app(scope, odbierz, wyslij)
        except _PrzekroczonoLimit:
            if not stan["odpowiedz_rozpoczeta"]:
                await _odrzuc(send, limit)
