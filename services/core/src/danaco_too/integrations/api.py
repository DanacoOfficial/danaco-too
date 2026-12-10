# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/api.py
# Responsibility:   Implements api.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Trasy HTTP integracji (poczta, kalendarz, kontekst, telefon) — ładunki według contracts/schemas/contract.json."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import Field
from starlette.requests import Request
from starlette.routing import Route

from .. import api as core
from .. import policy
from ..api import Result, body_json, route, services
from ..constants import (
    EXTERNAL_ID_MAX,
    INSTRUCTION_MAX,
    MAIL_SUBJECT_MAX,
    PHONE_EVENTS_MAX,
    PHONE_PEER_MAX,
    PHONE_PEER_NAME_MAX,
    PHONE_TEXT_MAX,
)
from ..errors import ApiError
from ..models import Device
from ..queue import task_description
from ..schemas import _Task, parse
from ..services import Services
from .classifier import LABELS
from .wiring import Integrations, build_integrations

# Działania modułu są zgłaszane do policy (poziom, tylko urządzenia full) — osobny blok, bez zmian w policy.py.
INTEGRATION_ACTIONS: dict[str, tuple[str, bool]] = {
    "mail.list": ("read", False),
    "mail.sync": ("change", False),
    "mail.draft": ("change", False),
    "mail.draft_list": ("read", False),
    "mail.summary": ("read", False),
    "calendar.list": ("read", False),
    "calendar.sync": ("change", False),
    "calendar.propose": ("read", False),
    "context.get": ("read", False),
    "phone.event": ("change", False),
}
policy.ACTIONS.update(INTEGRATION_ACTIONS)


class MailDraftRequestIn(_Task):
    instruction: str | None = Field(default=None, max_length=INSTRUCTION_MAX)


class CalendarProposalIn(_Task):
    subject: str = Field(min_length=1, max_length=MAIL_SUBJECT_MAX)
    durationMinutes: int
    windowStart: datetime | None = None
    windowEnd: datetime | None = None
    count: int = Field(default=3, ge=1, le=10)


class PhoneEventIn(_Task):
    externalId: str = Field(min_length=1, max_length=EXTERNAL_ID_MAX)
    kind: Literal["sms", "missed_call"]
    peer: str = Field(min_length=1, max_length=PHONE_PEER_MAX)
    peerName: str | None = Field(default=None, max_length=PHONE_PEER_NAME_MAX)
    text: str | None = Field(default=None, max_length=PHONE_TEXT_MAX)
    occurredAt: datetime | None = None


class PhoneEventsRequestIn(_Task):
    events: list[PhoneEventIn] = Field(min_length=1, max_length=PHONE_EVENTS_MAX)


def integrations(request: Request) -> Integrations:
    """Integracje z `app.state.integrations` (testy podstawiają mocki) albo budowane z ustawień środowiska."""
    s: Services = services(request)
    ready = getattr(request.app.state, "integrations", None)
    if ready is None:
        ready = build_integrations(s.pool, s.queue, s.audit, s.config, s.hub, broker=s.broker)
        request.app.state.integrations = ready
    s.integrations = ready  # Obiekt jest współdzielony z narzędziami modelu (mail.list/calendar.list).
    return ready


def _limit(request: Request, default: int = 50) -> int:
    return core._int_from_query(request, "limit", default)


def _time(request: Request, name: str) -> datetime | None:
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw)
    except ValueError as error:
        raise ApiError("E_BAD_REQUEST", f"Parametr {name} musi być czasem RFC 3339.") from error


@route("mail.list")
async def mail_list(request: Request, s: Services, device: Device) -> Result:
    label = request.query_params.get("label")
    if label is not None and label not in LABELS:
        raise ApiError("E_BAD_REQUEST", "Nieznana etykieta (urgent, important, info, noise).")
    elements = await integrations(request).mail.list(
        label=label, unread_only=request.query_params.get("unread") == "1", limit=_limit(request)
    )  # fmt: skip
    return Result({"items": [_to_message_contract(e) for e in elements]})


def _to_message_contract(e: dict[str, Any]) -> dict[str, Any]:
    result = {k: v for k, v in e.items() if k not in {"from", "fromName"}}
    result["sender"] = e["from"]
    if e.get("fromName"):
        result["senderName"] = e["fromName"]
    return {k: v for k, v in result.items() if v is not None}


@route("mail.sync")
async def refresh_mail(request: Request, s: Services, device: Device) -> Result:
    line = await s.queue.enqueue("mail.sync", {}, title="Odświeżenie poczty", created_by=f"device:{device.id}", dedupe_key="mail.sync")
    return Result(task_description(line), 202, params={"jobId": int(line["id"])})


@route("mail.draft")
async def reply_draft(request: Request, s: Services, device: Device) -> Result:
    data = parse(MailDraftRequestIn, await body_json(request))
    number = core._number(request)
    draft = await integrations(request).mail.prepare_draft(number, data.instruction or "", actor=f"device:{device.id}")
    if draft.get("jobId") is not None:
        task_state = "queued" if draft["state"] == "scheduled" else "pending_approval"
        s.hub.publish("queue.changed", "system", {"jobId": draft["jobId"], "state": task_state})
    return Result(_to_draft_contract(draft), 201 if "id" in draft else 200, params={"messageId": number, "level": draft["level"]})


def _to_draft_contract(d: dict[str, Any]) -> dict[str, Any]:
    result = dict(d)
    if "to" in result:
        result["recipient"] = result.pop("to")
    return {k: v for k, v in result.items() if v is not None}


@route("mail.summary")
async def mail_summary(request: Request, s: Services, device: Device) -> Result:
    """Funkcja streszcza wątek wiadomości; klient podaje tylko numer, a treść pobiera rdzeń przez JMAP (ADR-0003)."""
    number = core._number(request)
    summary = await integrations(request).mail.summarize(number)
    return Result(_to_summary_contract(summary), params={"messageId": number, "source": summary["source"]})


def _to_summary_contract(summary: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in summary.items() if v is not None}


@route("mail.draft_list")
async def draft_list(request: Request, s: Services, device: Device) -> Result:
    drafts = await integrations(request).mail.list_drafts(_limit(request))
    return Result({"items": [_to_draft_contract(d) for d in drafts]})


@route("calendar.list")
async def calendar_list(request: Request, s: Services, device: Device) -> Result:
    elements = await integrations(request).calendar.list(_time(request, "from"), _time(request, "to"), _limit(request, 100))
    return Result({"items": elements})


@route("calendar.sync")
async def refresh_calendar(request: Request, s: Services, device: Device) -> Result:
    line = await s.queue.enqueue("calendar.sync", {}, title="Odświeżenie kalendarza", created_by=f"device:{device.id}", dedupe_key="calendar.sync")
    return Result(task_description(line), 202, params={"jobId": int(line["id"])})


@route("calendar.propose")
async def slot_proposal(request: Request, s: Services, device: Device) -> Result:
    data = parse(CalendarProposalIn, await body_json(request))
    result = await integrations(request).calendar.propose(data.subject, data.durationMinutes, data.windowStart, data.windowEnd, data.count)
    return Result(result, params={"durationMinutes": data.durationMinutes, "slots": len(result["slots"])})


@route("context.get")
async def context(request: Request, s: Services, device: Device) -> Result:
    return Result(await integrations(request).context.snapshot())


@route("phone.event")
async def phone_events(request: Request, s: Services, device: Device) -> Result:
    if device.type != "android":
        raise ApiError("E_FORBIDDEN", "Zdarzenia telefonu może przesyłać tylko urządzenie z Androidem.")
    data = parse(PhoneEventsRequestIn, await body_json(request))
    i = integrations(request)
    result = await i.phone.ingest(
        device.id,
        [{**z.model_dump(exclude_none=True), "occurredAt": z.occurredAt.isoformat() if z.occurredAt else None} for z in data.events],
    )  # fmt: skip
    if i.relay is not None:
        await i.relay.empty()
    return Result(result, 201 if result["accepted"] else 200, params={"accepted": result["accepted"], "duplicates": result["duplicates"]})


def routes() -> list[Route]:
    return [
        Route("/api/mail", mail_list, methods=["GET"]),
        Route("/api/mail/refresh", refresh_mail, methods=["POST"]),
        Route("/api/mail/drafts", draft_list, methods=["GET"]),
        Route("/api/mail/{id:int}/draft", reply_draft, methods=["POST"]),
        Route("/api/mail/{id:int}/summary", mail_summary, methods=["POST"]),
        Route("/api/calendar", calendar_list, methods=["GET"]),
        Route("/api/calendar/refresh", refresh_calendar, methods=["POST"]),
        Route("/api/calendar/proposal", slot_proposal, methods=["POST"]),
        Route("/api/context", context, methods=["GET"]),
        Route("/api/phone/events", phone_events, methods=["POST"]),
    ]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
