# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Trasy HTTP modułu „Dostępy” (`/api/credentials`): lista, dodanie (z potwierdzeniem krytycznym), odwołanie, sprawdzenie.

Odpowiedzi, audyt i zdarzenia nie zawierają wartości sekretnych — tylko jawny opis dostępu (rodzaj, nazwa, zakres, stan).
Audyt: access.list (read), access.add (critical), access.revoke i access.check (change); parametry = id, rodzaj, nazwa,
metoda potwierdzenia, wynik sprawdzenia.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field
from starlette.requests import Request
from starlette.routing import Route

from . import policy
from .access_vault import Sejf
from .access_vault_check import Sprawdzacz
from .api import Wynik, cialo_json, trasa
from .errors import ApiError
from .models import Device
from .schemas import _Zadanie, parsuj
from .services import Services


class CredentialCreateIn(_Zadanie):
    kind: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=120)
    secret: dict[str, Any]
    confirmation: dict[str, Any] | None = None


def _sejf(s: Services) -> Sejf:
    if s.sejf is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return s.sejf


def _sprawdzacz(s: Services) -> Sprawdzacz:
    if s.sprawdzacz is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return s.sprawdzacz


@trasa("access.list")
async def lista_dostepow(request: Request, s: Services, device: Device) -> Wynik:
    elementy = await _sejf(s).lista()
    return Wynik({"items": elementy}, params={"count": len(elementy)})


@trasa("access.add")
async def dodaj_dostep(request: Request, s: Services, device: Device) -> Wynik:
    surowe = await cialo_json(request)
    if not isinstance(surowe, dict):
        raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
    metoda = policy.wymagaj_potwierdzenia(device, "access.add", surowe, s.config.credential_confirmation_window_s)
    dane = parsuj(CredentialCreateIn, surowe)
    opis = await _sejf(s).dodaj(dane.kind, dane.name, dane.secret, f"device:{device.id}")
    s.hub.publish("access.changed", "system", opis)
    return Wynik(opis, 201, params={"credentialId": opis["id"], "kind": opis["kind"], "name": opis["name"],
                                    "confirmMethod": metoda})  # fmt: skip


@trasa("access.revoke")
async def odwolaj_dostep(request: Request, s: Services, device: Device) -> Wynik:
    opis, zmieniono = await _sejf(s).odwolaj(request.path_params["id"])
    if zmieniono:
        s.hub.publish("access.changed", "system", opis)
    return Wynik(opis, params={"credentialId": opis["id"], "kind": opis["kind"], "name": opis["name"], "changed": zmieniono})


@trasa("access.check")
async def sprawdz_dostep(request: Request, s: Services, device: Device) -> Wynik:
    wynik = await _sprawdzacz(s).sprawdz(request.path_params["id"], f"device:{device.id}")
    opis = await _sejf(s).opis(wynik["id"])
    s.hub.publish("access.changed", "system", opis)
    return Wynik(wynik, params={"credentialId": wynik["id"], "ok": wynik["ok"], "mode": wynik["mode"],
                                "reason": wynik.get("reason")})  # fmt: skip


def trasy() -> list[Route]:
    return [
        Route("/api/credentials", lista_dostepow, methods=["GET"]),
        Route("/api/credentials", dodaj_dostep, methods=["POST"]),
        Route("/api/credentials/{id}", odwolaj_dostep, methods=["DELETE"]),
        Route("/api/credentials/{id}/verify", sprawdz_dostep, methods=["POST"]),
    ]
