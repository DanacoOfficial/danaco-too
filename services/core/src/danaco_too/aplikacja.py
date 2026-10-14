"""Aplikacja ASGI rdzenia (Starlette). Faza C0: tylko GET /api/zdrowie."""

from __future__ import annotations

import logging

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .wersja import WERSJA, skrot_git

dziennik = logging.getLogger("danaco_too_core")


async def zdrowie(request: Request) -> JSONResponse:
    """Punkt zdrowia — bez danych wrażliwych (granica zaufania: PC1 §1.2)."""
    return JSONResponse({"status": "ok", "version": WERSJA, "sha": skrot_git()})


def utworz_aplikacje() -> Starlette:
    return Starlette(routes=[Route("/api/zdrowie", zdrowie, methods=["GET"])])


app = utworz_aplikacje()
