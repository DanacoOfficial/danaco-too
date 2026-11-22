# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Trasy HTTP integracji (poczta, kalendarz, kontekst, telefon) — ładunki wg contracts/contract.json."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import Field
from starlette.requests import Request
from starlette.routing import Route

from .. import api as rdzen
from .. import policy
from ..api import Wynik, cialo_json, trasa, uslugi
from ..errors import ApiError
from ..modele import Device
from ..queue import opis_zadania
from ..schemas import _Zadanie, parsuj
from ..services import Services
from .classifier import ETYKIETY
from .wiring import Integrations, zbuduj_integracje

# Działania modułu zgłaszane do policy (poziom, tylko urządzenia full) — osobny blok, bez zmian w policy.py.
DZIALANIA_INTEGRACJI: dict[str, tuple[str, bool]] = {
    "mail.list": ("read", False),
    "mail.sync": ("change", False),
    "mail.draft": ("change", False),
    "mail.draft_list": ("read", False),
    "calendar.list": ("read", False),
    "calendar.sync": ("change", False),
    "calendar.propose": ("read", False),
    "context.get": ("read", False),
    "phone.event": ("change", False),
}
policy.DZIALANIA.update(DZIALANIA_INTEGRACJI)


class MailDraftRequestIn(_Zadanie):
    instruction: str | None = Field(default=None, max_length=300)


class CalendarProposalIn(_Zadanie):
    subject: str = Field(min_length=1, max_length=200)
    durationMinutes: int
    windowStart: datetime | None = None
    windowEnd: datetime | None = None
    count: int = Field(default=3, ge=1, le=10)


class PhoneEventIn(_Zadanie):
    externalId: str = Field(min_length=1, max_length=120)
    kind: Literal["sms", "missed_call"]
    peer: str = Field(min_length=1, max_length=120)
    peerName: str | None = Field(default=None, max_length=120)
    text: str | None = Field(default=None, max_length=5000)
    occurredAt: datetime | None = None


class PhoneEventsRequestIn(_Zadanie):
    events: list[PhoneEventIn] = Field(min_length=1, max_length=50)


def integracje(request: Request) -> Integrations:
    """Integracje z `app.state.integrations` (testy podstawiają atrapy) albo budowane z ustawień środowiska."""
    s: Services = uslugi(request)
    gotowe = getattr(request.app.state, "integrations", None)
    if gotowe is None:
        gotowe = zbuduj_integracje(s.pool, s.queue, s.audit, s.config, s.hub, broker=s.broker)
        request.app.state.integrations = gotowe
    s.integrations = gotowe  # współdzielone z narzędziami modelu (mail.list/calendar.list)
    return gotowe


def _limit(request: Request, domyslnie: int = 50) -> int:
    return rdzen._int_z_zapytania(request, "limit", domyslnie)


def _czas(request: Request, nazwa: str) -> datetime | None:
    surowy = request.query_params.get(nazwa)
    if not surowy:
        return None
    try:
        return datetime.fromisoformat(surowy)
    except ValueError as blad:
        raise ApiError("E_BAD_REQUEST", f"Parametr {nazwa} musi być czasem RFC 3339.") from blad


@trasa("mail.list")
async def lista_poczty(request: Request, s: Services, device: Device) -> Wynik:
    etykieta = request.query_params.get("etykieta")
    if etykieta is not None and etykieta not in ETYKIETY:
        raise ApiError("E_BAD_REQUEST", "Nieznana etykieta (urgent, important, info, noise).")
    elementy = await integracje(request).mail.list(
        label=etykieta, unread_only=request.query_params.get("nieprzeczytane") == "1", limit=_limit(request)
    )  # fmt: skip
    return Wynik({"items": [_na_kontrakt_wiadomosci(e) for e in elementy]})


def _na_kontrakt_wiadomosci(e: dict[str, Any]) -> dict[str, Any]:
    wynik = {k: v for k, v in e.items() if k not in {"from", "fromName"}}
    wynik["sender"] = e["from"]
    if e.get("fromName"):
        wynik["senderName"] = e["fromName"]
    return {k: v for k, v in wynik.items() if v is not None}


@trasa("mail.sync")
async def odswiez_poczte(request: Request, s: Services, device: Device) -> Wynik:
    wiersz = await s.queue.enqueue("mail.sync", {}, title="Odświeżenie poczty", created_by=f"device:{device.id}", dedupe_key="mail.sync")
    return Wynik(opis_zadania(wiersz), 202, params={"jobId": int(wiersz["id"])})


@trasa("mail.draft")
async def szkic_odpowiedzi(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(MailDraftRequestIn, await cialo_json(request))
    numer = rdzen._numer(request)
    szkic = await integracje(request).mail.prepare_draft(numer, dane.instruction or "", actor=f"device:{device.id}")
    if szkic.get("jobId") is not None:
        stan_zadania = "queued" if szkic["state"] == "scheduled" else "pending_approval"
        s.hub.publish("queue.changed", "system", {"jobId": szkic["jobId"], "state": stan_zadania})
    return Wynik(_na_kontrakt_szkicu(szkic), 201 if "id" in szkic else 200, params={"messageId": numer, "level": szkic["level"]})


def _na_kontrakt_szkicu(d: dict[str, Any]) -> dict[str, Any]:
    wynik = dict(d)
    if "to" in wynik:
        wynik["recipient"] = wynik.pop("to")
    return {k: v for k, v in wynik.items() if v is not None}


@trasa("mail.draft_list")
async def lista_szkicow(request: Request, s: Services, device: Device) -> Wynik:
    szkice = await integracje(request).mail.list_drafts(_limit(request))
    return Wynik({"items": [_na_kontrakt_szkicu(d) for d in szkice]})


@trasa("calendar.list")
async def lista_kalendarza(request: Request, s: Services, device: Device) -> Wynik:
    elementy = await integracje(request).calendar.list(_czas(request, "od"), _czas(request, "do"), _limit(request, 100))
    return Wynik({"items": elementy})


@trasa("calendar.sync")
async def odswiez_kalendarz(request: Request, s: Services, device: Device) -> Wynik:
    wiersz = await s.queue.enqueue("calendar.sync", {}, title="Odświeżenie kalendarza", created_by=f"device:{device.id}", dedupe_key="calendar.sync")
    return Wynik(opis_zadania(wiersz), 202, params={"jobId": int(wiersz["id"])})


@trasa("calendar.propose")
async def propozycja_terminu(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(CalendarProposalIn, await cialo_json(request))
    wynik = await integracje(request).calendar.propose(dane.subject, dane.durationMinutes, dane.windowStart, dane.windowEnd, dane.count)
    return Wynik(wynik, params={"durationMinutes": dane.durationMinutes, "slots": len(wynik["slots"])})


@trasa("context.get")
async def kontekst(request: Request, s: Services, device: Device) -> Wynik:
    return Wynik(await integracje(request).context.snapshot())


@trasa("phone.event")
async def zdarzenia_telefonu(request: Request, s: Services, device: Device) -> Wynik:
    if device.type != "android":
        raise ApiError("E_FORBIDDEN", "Zdarzenia telefonu może przesyłać tylko urządzenie z Androidem.")
    dane = parsuj(PhoneEventsRequestIn, await cialo_json(request))
    i = integracje(request)
    wynik = await i.phone.ingest(
        device.id,
        [{**z.model_dump(exclude_none=True), "occurredAt": z.occurredAt.isoformat() if z.occurredAt else None} for z in dane.events],
    )  # fmt: skip
    if i.relay is not None:
        await i.relay.oproznij()
    return Wynik(wynik, 201 if wynik["accepted"] else 200, params={"accepted": wynik["accepted"], "duplicates": wynik["duplicates"]})


def trasy() -> list[Route]:
    return [
        Route("/api/poczta", lista_poczty, methods=["GET"]),
        Route("/api/poczta/odswiez", odswiez_poczte, methods=["POST"]),
        Route("/api/poczta/szkice", lista_szkicow, methods=["GET"]),
        Route("/api/poczta/{id:int}/szkic", szkic_odpowiedzi, methods=["POST"]),
        Route("/api/kalendarz", lista_kalendarza, methods=["GET"]),
        Route("/api/kalendarz/odswiez", odswiez_kalendarz, methods=["POST"]),
        Route("/api/kalendarz/propozycja", propozycja_terminu, methods=["POST"]),
        Route("/api/kontekst", kontekst, methods=["GET"]),
        Route("/api/telefon/zdarzenia", zdarzenia_telefonu, methods=["POST"]),
    ]
