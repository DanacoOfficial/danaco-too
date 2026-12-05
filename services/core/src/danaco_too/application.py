# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Aplikacja ASGI rdzenia (Starlette): /api/health, trasy API, kanał zdarzeń WS i SSE."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from starlette.applications import Starlette
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from . import access_vault_api, api, ws
from .body_limit import LIMIT_CIALA_B, LimitCiala
from .config import Config, wczytaj_konfiguracje
from .errors import ApiError
from .integrations import api as integracje_api  # poczta, kalendarz, kontekst, telefon
from .integrations import runtime as integracje_runtime
from .revocations import NasluchOdwolan
from .services import Services, zbuduj_uslugi
from .version import WERSJA, skrot_git

dziennik = logging.getLogger("danaco_too")

FabrykaUslug = Callable[[Config], Awaitable[Services]]


async def zdrowie(request: Request) -> JSONResponse:
    """Punkt zdrowia — bez danych wrażliwych."""
    return JSONResponse({"status": "ok", "version": WERSJA, "sha": skrot_git()})


async def obsluz_blad_api(request: Request, blad: Exception) -> JSONResponse:
    assert isinstance(blad, ApiError)
    return JSONResponse({**blad.as_payload(), "status": "error"}, status_code=blad.status)


async def obsluz_http(request: Request, blad: Exception) -> JSONResponse:
    assert isinstance(blad, HTTPException)
    kod = "E_NOT_FOUND" if blad.status_code == 404 else "E_BAD_REQUEST"
    wzorzec = ApiError(kod)
    return JSONResponse({**wzorzec.as_payload(), "status": "error"}, status_code=blad.status_code)


async def obsluz_wyjatek(request: Request, blad: Exception) -> JSONResponse:
    # w dzienniku tylko klasa wyjątku i ścieżka — bez ciała żądania
    dziennik.error("nieobsłużony błąd", extra={"path": request.url.path, "error": type(blad).__name__})
    wzorzec = ApiError("E_INTERNAL")
    return JSONResponse({**wzorzec.as_payload(), "status": "error"}, status_code=wzorzec.status)


def utworz_aplikacje(konfiguracja: Config | None = None, fabryka_uslug: FabrykaUslug | None = None) -> Starlette:
    """Buduje aplikację. Bez bazy (brak pg_host/pg_dsn i fabryki) działa tylko /api/health."""
    konfiguracja = konfiguracja or wczytaj_konfiguracje()

    @asynccontextmanager
    async def cykl_zycia(aplikacja: Starlette) -> AsyncIterator[None]:
        uslugi: Services | None = None
        if fabryka_uslug is not None or konfiguracja.baza_skonfigurowana:
            uslugi = await (fabryka_uslug or zbuduj_uslugi)(konfiguracja)
            uslugi.uruchom_obserwatora()
        aplikacja.state.services = uslugi
        zadanie_integracji = integracje_runtime.uruchom(aplikacja, uslugi)
        nasluch_odwolan: NasluchOdwolan | None = None
        if uslugi is not None and konfiguracja.baza_skonfigurowana:
            # odwołanie urządzenia w innym procesie (konsola admin, drugi proces API) zamyka strumienie także tutaj
            nasluch_odwolan = NasluchOdwolan(konfiguracja, uslugi.hub)
            nasluch_odwolan.start()
        aplikacja.state.nasluch_odwolan = nasluch_odwolan
        try:
            yield
        finally:
            if nasluch_odwolan is not None:
                await nasluch_odwolan.zatrzymaj()
            await integracje_runtime.zatrzymaj(zadanie_integracji)
            if uslugi is not None:
                await uslugi.zamknij()

    return Starlette(
        routes=[
            Route("/api/health", zdrowie, methods=["GET"]),
            *api.trasy(),
            *integracje_api.trasy(),
            *access_vault_api.trasy(),  # „Dostępy”: sejf poświadczeń
            *ws.trasy(),
        ],
        lifespan=cykl_zycia,
        middleware=[
            # limit ciała przed uwierzytelnieniem: ogólny 2 MB, dla nagrań mowy wyższy z konfiguracji
            Middleware(LimitCiala, limit_b=LIMIT_CIALA_B, limity_sciezek={"/api/voice/recognize": konfiguracja.speech_max_audio_bytes}),
        ],
        exception_handlers={
            ApiError: obsluz_blad_api,
            HTTPException: obsluz_http,
            Exception: obsluz_wyjatek,
        },
    )
