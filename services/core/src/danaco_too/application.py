# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/application.py
# Responsibility:   Implements application.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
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

from . import api, credential_store_api, ws
from .body_limit import BODY_LIMIT_B, BodyLimit
from .config import Config, load_config
from .errors import ApiError
from .integrations import api as integrations_api
from .integrations import runtime as integrations_runtime
from .revocations import ListenerRevocations
from .services import Services, build_services
from .version import VERSION, hash_git

log = logging.getLogger("danaco_too")

ServiceFactory = Callable[[Config], Awaitable[Services]]


async def health(request: Request) -> JSONResponse:
    """Punkt zdrowia nie zawiera danych wrażliwych."""
    return JSONResponse({"status": "ok", "version": VERSION, "sha": hash_git()})


async def handle_error_api(request: Request, error: Exception) -> JSONResponse:
    assert isinstance(error, ApiError)
    return JSONResponse({**error.as_payload(), "status": "error"}, status_code=error.status)


async def handle_http(request: Request, error: Exception) -> JSONResponse:
    assert isinstance(error, HTTPException)
    code = "E_NOT_FOUND" if error.status_code == 404 else "E_BAD_REQUEST"
    pattern = ApiError(code)
    return JSONResponse({**pattern.as_payload(), "status": "error"}, status_code=error.status_code)


async def handle_exception(request: Request, error: Exception) -> JSONResponse:
    # W dzienniku zapisujemy tylko klasę wyjątku i ścieżkę, bez ciała żądania.
    log.error("nieobsłużony błąd", extra={"path": request.url.path, "error": type(error).__name__})
    pattern = ApiError("E_INTERNAL")
    return JSONResponse({**pattern.as_payload(), "status": "error"}, status_code=pattern.status)


def create_app(configuration: Config | None = None, service_factory: ServiceFactory | None = None) -> Starlette:
    """Buduje aplikację. Bez bazy (brak pg_host/pg_dsn i fabryki) działa tylko /api/health."""
    configuration = configuration or load_config()

    @asynccontextmanager
    async def lifespan(app: Starlette) -> AsyncIterator[None]:
        services: Services | None = None
        if service_factory is not None or configuration.db_configured:
            services = await (service_factory or build_services)(configuration)
            services.start_watcher()
        app.state.services = services
        integration_task = integrations_runtime.run(app, services)
        listener_revocations: ListenerRevocations | None = None
        if services is not None and configuration.db_configured:
            # Odwołanie urządzenia w innym procesie (konsola admin, drugi proces API) zamyka strumienie także tutaj.
            listener_revocations = ListenerRevocations(configuration, services.hub)
            listener_revocations.start()
        app.state.listener_revocations = listener_revocations
        try:
            yield
        finally:
            if listener_revocations is not None:
                await listener_revocations.stop()
            await integrations_runtime.stop(integration_task)
            if services is not None:
                await services.close()

    return Starlette(
        routes=[
            Route("/api/health", health, methods=["GET"]),
            *api.routes(),
            *integrations_api.routes(),
            *credential_store_api.routes(),  # Pozycja „Dostępy” oznacza magazyn poświadczeń.
            *ws.routes(),
        ],
        lifespan=lifespan,
        middleware=[
            # Limit ciała obowiązuje przed uwierzytelnieniem: ogólny 2 MB, dla nagrań mowy wyższy z konfiguracji.
            Middleware(BodyLimit, limit_b=BODY_LIMIT_B, path_limits={"/api/voice/recognize": configuration.speech_max_audio_bytes}),
        ],
        exception_handlers={
            ApiError: handle_error_api,
            HTTPException: handle_http,
            Exception: handle_exception,
        },
    )

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
