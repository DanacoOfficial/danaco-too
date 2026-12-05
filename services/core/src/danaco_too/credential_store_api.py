# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/credential_store_api.py
# Responsibility:   Implements credential_store_api.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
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
from .api import Result, body_json, route
from .constants import ACCESS_KIND_MAX, ACCESS_NAME_MAX
from .credential_store import Vault
from .credential_store_check import Checker
from .errors import ApiError
from .models import Device
from .schemas import _Task, parse
from .services import Services


class CredentialCreateIn(_Task):
    kind: str = Field(min_length=1, max_length=ACCESS_KIND_MAX)
    name: str = Field(min_length=1, max_length=ACCESS_NAME_MAX)
    secret: dict[str, Any]
    confirmation: dict[str, Any] | None = None


def _vault(s: Services) -> Vault:
    if s.vault is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return s.vault


def _checker(s: Services) -> Checker:
    if s.checker is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return s.checker


@route("access.list")
async def access_list(request: Request, s: Services, device: Device) -> Result:
    elements = await _vault(s).items()
    return Result({"items": elements}, params={"count": len(elements)})


@route("access.add")
async def add_access(request: Request, s: Services, device: Device) -> Result:
    raw = await body_json(request)
    if not isinstance(raw, dict):
        raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
    method = policy.require_confirmation(device, "access.add", raw, s.config.credential_confirmation_window_s)
    data = parse(CredentialCreateIn, raw)
    description = await _vault(s).add(data.kind, data.name, data.secret, f"device:{device.id}")
    s.hub.publish("access.changed", "system", description)
    return Result(description, 201, params={"accessId": description["id"], "kind": description["kind"], "name": description["name"],
                                    "confirmMethod": method})  # fmt: skip


@route("access.revoke")
async def revoke_access(request: Request, s: Services, device: Device) -> Result:
    description, was_changed = await _vault(s).revoke(request.path_params["id"])
    if was_changed:
        s.hub.publish("access.changed", "system", description)
    return Result(description, params={"accessId": description["id"], "kind": description["kind"], "name": description["name"], "changed": was_changed})


@route("access.check")
async def check_access(request: Request, s: Services, device: Device) -> Result:
    result = await _checker(s).check(request.path_params["id"], f"device:{device.id}")
    description = await _vault(s).description(result["id"])
    s.hub.publish("access.changed", "system", description)
    return Result(result, params={"accessId": result["id"], "ok": result["ok"], "mode": result["mode"],
                                "reason": result.get("reason")})  # fmt: skip


def routes() -> list[Route]:
    return [
        Route("/api/credentials", access_list, methods=["GET"]),
        Route("/api/credentials", add_access, methods=["POST"]),
        Route("/api/credentials/{id}", revoke_access, methods=["DELETE"]),
        Route("/api/credentials/{id}/verify", check_access, methods=["POST"]),
    ]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
