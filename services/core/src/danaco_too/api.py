# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/api.py
# Responsibility:   Implements api.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Trasy HTTP rdzenia `/api/...` (nazwy po polsku, ładunki według contracts/schemas/contract.json).

Każda trasa (poza /api/health i rejestracją) wymaga podpisu urządzenia (decyzja „Uwierzytelnienie urządzeń”), przechodzi kontrolę zasad
(policy) i zostawia wpis w dzienniku audytowym (kto, co, kiedy, skutek — bez treści).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from danaco_too_contract import CONTRACT_VERSION, ContractValidationError, Envelope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import auth, policy
from . import decisions as decisions_module
from .agents import TEAM_PARAMS, AgentAdapter
from .body_limit import BODY_LIMIT_B, limit_message
from .conversation import conversation_description, message_description
from .db import iso
from .devices import device_description
from .envelope import check_formats
from .errors import ApiError
from .memory import entry_description
from .models import Device
from .orders import load_orders
from .queue import task_description
from .schemas import (
    AgentMessageIn,
    AgentStartIn,
    AutonomyUpdateIn,
    ChatUserMessageIn,
    ConversationCreateIn,
    DeviceRegistrationIn,
    JobCreateIn,
    KeyRotationIn,
    MemoryUpdateIn,
    MemoryWriteIn,
    SendMessageIn,
    parse,
)
from .services import Services

log = logging.getLogger("danaco_too.api")



@dataclass
class Result:
    data: Any  # Pole zawiera słownik albo funkcję (id wpisu audytu), która zwraca słownik.
    status: int = 200
    params: Any = None
    conversation_id: str | None = None
    undo: bool = False
    audit_action: str | None = None


def services(request: Any) -> Services:
    services_ = getattr(request.app.state, "services", None)
    if services_ is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return services_


async def body_json(request: Request) -> Any:
    """Ciało żądania jako JSON; czytane strumieniowo z licznikiem (limit pilnuje też middleware `limit_body`)."""
    if hasattr(request, "_body"):  # Już przeczytane (na przykład przez uwierzytelnienie), a limit sprawdziło middleware.
        raw = request._body
        if len(raw) > BODY_LIMIT_B:
            raise ApiError("E_BAD_REQUEST", limit_message(BODY_LIMIT_B))
    else:
        chunks: list[bytes] = []
        read_at = 0
        async for chunk in request.stream():
            read_at += len(chunk)
            if read_at > BODY_LIMIT_B:
                raise ApiError("E_BAD_REQUEST", limit_message(BODY_LIMIT_B))
            chunks.append(chunk)
        raw = b"".join(chunks)
        request._body = raw  # Jak Request.body(): kolejne odczyty (podpis żądania) dostają to samo ciało.
    try:
        data = json.loads(raw or b"{}")
    except ValueError as error:
        raise ApiError("E_BAD_REQUEST", "Ciało żądania nie jest poprawnym JSON.") from error
    # Ucieczka \u w JSON może dać niesparowany surogat, którego nie da się zapisać w bazie jako UTF-8.
    if b"\\u" in raw:
        try:
            json.dumps(data, ensure_ascii=False).encode("utf-8")
        except UnicodeEncodeError as error:
            raise ApiError("E_BAD_REQUEST", "Ciało żądania zawiera niepoprawny znak Unicode.") from error
    return data


def _int_from_query(request: Request, name: str, default: int) -> int:
    raw = request.query_params.get(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError as error:
        raise ApiError("E_BAD_REQUEST", f"Parametr {name} musi być liczbą całkowitą.") from error


Handler = Callable[[Request, Services, Device], Awaitable[Result]]


def route(action: str) -> Callable[[Handler], Callable[[Request], Awaitable[Response]]]:
    """Dekorator wykonuje uwierzytelnienie podpisem, kontrolę zasad i audyt (także odmów i błędów)."""

    def decorator(fn: Handler) -> Callable[[Request], Awaitable[Response]]:
        async def endpoint(request: Request) -> Response:
            s = services(request)
            try:
                device = await s.devices.authenticate(request)
            except ApiError as error:
                await _audit_authentication_error(s, error)
                raise
            actor = f"device:{device.id}"
            try:
                level = policy.authorize(device, action)
            except ApiError as error:
                await s.audit.record(actor, action, "read", f"denied:{error.code}")
                raise
            try:
                if level == "critical":
                    await _require_critical_confirmation(request, s, device, action)
                result = await fn(request, s, device)
            except ApiError as error:
                await s.audit.record(actor, action, level, f"error:{error.code}", params=error.details or None)
                raise
            audit_action = result.audit_action or action
            audit_id, _ = await s.audit.record(
                actor, audit_action, policy.action_level(audit_action), "ok", params=result.params,
                conversation_id=result.conversation_id, with_undo=result.undo,
            )  # fmt: skip
            data = result.data(audit_id) if callable(result.data) else result.data
            return JSONResponse(data, status_code=result.status)

        endpoint.__name__ = f"trasa_{action.replace('.', '_')}"
        return endpoint

    return decorator


async def _require_critical_confirmation(request: Request, s: Services, device: Device, action: str) -> None:
    """Działanie krytyczne wymaga pola `confirmation` w ciele JSON, podpisanego kluczem urządzenia (policy.wymagaj_potwierdzenia)."""
    body = await body_json(request)
    if not isinstance(body, dict):
        raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
    policy.require_confirmation(device, action, body, s.config.credential_confirmation_window_s)


async def _audit_authentication_error(s: Services, error: ApiError) -> None:
    """Nieudane uwierzytelnienie: wpis `auth.failed` jest ograniczony do jednego na sekundę (bez adresu i nagłówków).

    Pominięte w tym czasie błędy trafiają do licznika zbiorczego (`suppressed`) następnego wpisu.
    """
    now = time.monotonic()
    if now - s.last_authentication_error >= 1.0:
        s.last_authentication_error = now
        skipped, s.devices.skipped_authentication_errors = s.devices.skipped_authentication_errors, 0
        await s.audit.record("anonymous", "auth.failed", "read", error.code, plane="system",
                             params={"suppressed": skipped} if skipped else None)  # fmt: skip
    else:
        s.devices.skipped_authentication_errors += 1


async def _audit_registration_error(s: Services, error: ApiError, device_kind: str) -> None:
    """Nieudana rejestracja: wpis `device.register error:*` jest ograniczony do jednego na sekundę (jak `auth.failed`)."""
    devices = s.devices
    now = time.monotonic()
    if now - devices.last_registration_error >= 1.0:
        devices.last_registration_error = now
        skipped, devices.skipped_registration_errors = devices.skipped_registration_errors, 0
        params: dict[str, Any] = {"deviceType": device_kind}
        if skipped:
            params["suppressed"] = skipped
        await s.audit.record("anonymous", "device.register", "change", f"error:{error.code}", plane="system", params=params)
    else:
        devices.skipped_registration_errors += 1


# Ta sekcja dotyczy tematu: zdrowie jest w aplikacji; poniżej trasy z uwierzytelnieniem.


async def device_registration(request: Request) -> Response:
    """Trasa POST /api/devices/registration przyjmuje kod jednorazowy i dowód posiadania klucza (podpis żądania)."""
    s = services(request)
    data = parse(DeviceRegistrationIn, await body_json(request))
    auth.decode_public_key(data.publicKey)  # Zły format klucza = E_BAD_REQUEST, zanim sprawdzimy podpis.
    try:
        # Limit nieudanych kodów sprawdzany PRZED weryfikacją podpisu i zużyciem nonce: zablokowany klient nie zapisuje w bazie.
        if s.devices.code_limiter.locked() and not await s.devices.code_active(data.pairingCode):
            raise ApiError("E_RATE_LIMITED")
        await s.devices.authenticate_registration(request, data.publicKey)
        device = await s.devices.register(
            data.pairingCode, data.deviceName, data.deviceType, data.publicKey, data.attestation
        )  # fmt: skip
    except ApiError as error:
        await _audit_registration_error(s, error, data.deviceType)
        raise
    answer = {"deviceId": str(device["id"]), "level": device["level"], "contractVersion": CONTRACT_VERSION}
    await s.audit.record(
        f"device:{device['id']}", "device.register", "change", "ok",
        params={"deviceType": data.deviceType, "attestationChain": len(data.attestation or [])},
    )  # fmt: skip
    s.hub.publish("device.registered", "system", answer)
    return JSONResponse(answer, status_code=201)


@route("device.pair_start")
async def pairing(request: Request, s: Services, device: Device) -> Result:
    code, expires = await s.devices.create_pairing_code(f"device:{device.id}")
    return Result({"code": code, "expiresAt": iso(expires)}, 201)


@route("device.list")
async def device_list(request: Request, s: Services, device: Device) -> Result:
    return Result({"items": [device_description(w) for w in await s.devices.list()]})


@route("device.key_rotate")
async def refresh_key(request: Request, s: Services, device: Device) -> Result:
    data = parse(KeyRotationIn, await body_json(request))
    line = await s.devices.rotate_key(device, data.newPublicKey, data.proof)
    answer = {"deviceId": str(line["id"]), "level": line["level"], "contractVersion": CONTRACT_VERSION}
    return Result(answer)


@route("device.revoke")
async def revoke_device(request: Request, s: Services, device: Device) -> Result:
    target = request.path_params["id"]
    line = await s.devices.revoke(target, f"device:{device.id}")
    return Result(device_description(line), params={"deviceId": target})


@route("device.result")
async def action_result(request: Request, s: Services, device: Device) -> Result:
    # Odesłanie wyniku narzędzia urządzenia przez kanał SSE (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): klienci bez WebSocketu (rozszerzenie)
    # oddają wynik tą trasą. relay.resolve przyjmuje wynik tylko od urządzenia, do którego działanie wysłano
    # (device_id z uwierzytelnionego żądania), więc obce urządzenie nie podrobi cudzego actionId.
    if s.relay is None:
        raise ApiError("E_INTEGRATION_UNAVAILABLE", "Most działań urządzeń nie jest podłączony.")
    payload = await body_json(request)
    if not isinstance(payload, dict) or not payload.get("actionId"):
        raise ApiError("E_BAD_REQUEST", "device.result wymaga payload z actionId.")
    s.relay.resolve(payload, device_id=device.id)
    return Result({})


# Ta sekcja dotyczy tematu: rozmowy.


@route("conversation.create")
async def create_conversation(request: Request, s: Services, device: Device) -> Result:
    data = parse(ConversationCreateIn, await body_json(request))
    line = await s.conversations.create(device.id, data.title)
    return Result(conversation_description(line), 201, conversation_id=str(line["id"]))


@route("conversation.list")
async def conversation_list(request: Request, s: Services, device: Device) -> Result:
    lines = await s.conversations.list(_int_from_query(request, "limit", 50))
    return Result({"items": [conversation_description(w) for w in lines]})


@route("conversation.history")
async def conversation_history(request: Request, s: Services, device: Device) -> Result:
    conversation_id = request.path_params["id"]
    lines, more = await s.conversations.history(
        conversation_id, _int_from_query(request, "after", 0), _int_from_query(request, "limit", 50)
    )
    return Result(
        {"conversationId": conversation_id, "items": [message_description(w) for w in lines], "hasMore": more},
        conversation_id=conversation_id,
    )  # fmt: skip


async def accept_message(s: Services, device: Device, conversation_id: str, text: str, client_id: str | None) -> Result:
    """Ścieżka jest wspólna dla REST i WebSocket: zapisuje wiadomość i startuje turę modelu."""
    line, duplicate = await s.conversations.send(conversation_id, device.id, text, client_id)
    return Result(
        {"conversationId": conversation_id, "messageId": str(line["id"]), "duplicate": duplicate}, 202,
        params={"duplicate": duplicate, "length": len(text)}, conversation_id=conversation_id, audit_action="chat.message",
    )  # fmt: skip


@route("chat.message")
async def send_message(request: Request, s: Services, device: Device) -> Result:
    data = parse(SendMessageIn, await body_json(request))
    return await accept_message(s, device, request.path_params["id"], data.text, data.clientId or str(uuid.uuid4()))


@route("chat.message")
async def command_envelope(request: Request, s: Services, device: Device) -> Result:
    """Trasa POST /api/commands jest zapasem HTTP dla kanału WebSocket: przyjmuje kopertę z kontraktu (klucz idempotencji = id)."""
    raw = await body_json(request)
    try:
        envelope = Envelope.from_dict(raw)
        check_formats(envelope.id, envelope.timestamp)
    except (ContractValidationError, ValueError) as error:
        raise ApiError("E_BAD_REQUEST", "Koperta niezgodna z kontraktem.") from error
    if envelope.type != "chat.message":
        raise ApiError("E_BAD_REQUEST", "Nieobsługiwany typ polecenia (dostępne: chat.message).")
    payload = parse(ChatUserMessageIn, envelope.payload)
    return await accept_message(s, device, payload.conversationId, payload.text, envelope.id)


# Ta sekcja dotyczy tematu: pamięć.


@route("memory.write")
async def save_memory(request: Request, s: Services, device: Device) -> Result:
    data = parse(MemoryWriteIn, await body_json(request))
    line = await s.memory.write(data.kind, data.text, data.source, data.confidence, data.retentionClass)
    return Result(entry_description(line), 201, params={"memoryId": str(line["id"]), "kind": data.kind})


@route("memory.update")
async def change_memory(request: Request, s: Services, device: Device) -> Result:
    data = parse(MemoryUpdateIn, await body_json(request))
    line = await s.memory.update(request.path_params["id"], data.text, data.confidence, data.kind)
    return Result(entry_description(line), params={"memoryId": str(line["id"])})


@route("memory.search")
async def search_memory(request: Request, s: Services, device: Device) -> Result:
    query = request.query_params.get("q", "")
    raw_distance = request.query_params.get("maxDistance")
    try:
        max_distance = float(raw_distance) if raw_distance is not None else None
    except ValueError as error:
        raise ApiError("E_BAD_REQUEST", "Parametr maxDistance musi być liczbą.") from error
    lines, mode = await s.memory.search(query, _int_from_query(request, "limit", 10), max_distance)
    return Result({"items": [entry_description(w) for w in lines], "mode": mode}, params={"hits": len(lines), "mode": mode})


@route("memory.delete")
async def remove_memory(request: Request, s: Services, device: Device) -> Result:
    hard = request.query_params.get("hard") in {"1", "true"}
    action = "memory.delete_hard" if hard else "memory.delete"
    if hard:
        policy.authorize(device, action)
        # Nieodwracalne usunięcie wymaga `confirmation` w ciele DELETE, podpisanego nad kanonicznym ciałem {"id": <id>, "hard": true}.
        body = await body_json(request)
        if not isinstance(body, dict):
            raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
        canonical = {"id": request.path_params["id"], "hard": True, "confirmation": body.get("confirmation")}
        policy.require_confirmation(device, action, canonical, s.config.credential_confirmation_window_s)
    line = await s.memory.delete(request.path_params["id"], hard=hard)
    identifier = str(line["id"])

    def data(audit_id: int) -> dict[str, Any]:
        result: dict[str, Any] = {"id": identifier, "hard": hard}
        if not hard:
            result["undoAuditId"] = audit_id
        return result

    return Result(data, params={"memoryId": identifier, "hard": hard}, undo=not hard, audit_action=action)


# Ta sekcja dotyczy tematu: kolejka.


@route("queue.list")
async def queue_list(request: Request, s: Services, device: Device) -> Result:
    lines = await s.queue.list(request.query_params.get("status"), _int_from_query(request, "limit", 50))
    return Result({"items": [task_description(w) for w in lines]})


# Rodzaje zadań obsługiwane przez workera (obslugi_domyslne, obslugi_integracji, obslugi_wykonawcze, planista) i ich rodziny:
# klient nie zleca ich przez POST /api/queue. Wyjątkiem są odświeżenia poczty i kalendarza (bez ładunku, bez skutków ubocznych).
SYSTEM_TASK_PREFIXES = ("exec.", "mail.", "calendar.", "sms.", "phone.", "integrations.", "memory.", "retention.",
                              "agents.", "credential.")  # fmt: skip
TASK_KINDS_ALLOWED_FROM_API = frozenset({"mail.sync", "calendar.sync"})


def reserved_kind(kind: str) -> bool:
    name = kind.strip().lower()
    return name.startswith(SYSTEM_TASK_PREFIXES) and name not in TASK_KINDS_ALLOWED_FROM_API


@route("queue.enqueue")
async def add_task(request: Request, s: Services, device: Device) -> Result:
    data = parse(JobCreateIn, await body_json(request))
    if reserved_kind(data.kind):
        # Rodzaje systemowe zakłada tylko rdzeń (integracje, planista); wpis audytu zawiera rodzaj, ale nie ładunek.
        raise ApiError("E_FORBIDDEN", "Ten rodzaj zadania nie może być zlecony przez API.", details={"kind": data.kind[:80]})
    line = await s.queue.enqueue(
        data.kind, data.payload, title=data.title, delay_s=data.delaySeconds, max_attempts=data.maxAttempts,
        requires_approval=data.requiresApproval, created_by=f"device:{device.id}",
    )  # fmt: skip
    description = task_description(line)
    s.hub.publish("queue.changed", "system", {"jobId": description["id"], "state": description["state"]})
    if description["state"] == "pending_approval":
        s.hub.publish("notify.created", "system", {"kind": "job", "title": data.title or data.kind, "refId": str(description["id"])})
    return Result(description, 201, params={"jobId": description["id"], "kind": data.kind, "requiresApproval": data.requiresApproval})


@route("queue.approve")
async def approve_task(request: Request, s: Services, device: Device) -> Result:
    number = _number(request)
    description = task_description(await s.queue.approve(number, f"device:{device.id}"))
    s.hub.publish("queue.changed", "system", {"jobId": number, "state": description["state"]})
    return Result(description, params={"jobId": number})


@route("queue.reject")
async def reject_task(request: Request, s: Services, device: Device) -> Result:
    number = _number(request)
    description = task_description(await s.queue.reject(number, f"device:{device.id}"))
    s.hub.publish("queue.changed", "system", {"jobId": number, "state": description["state"]})
    return Result(description, params={"jobId": number})


INT64_MAX = 2**63 - 1


def _number(request: Request) -> int:
    """Zwraca identyfikator liczbowy ze ścieżki; wartość spoza zakresu kolumny bigint daje E_NOT_FOUND."""
    try:
        number = int(request.path_params["id"])
    except ValueError as error:
        raise ApiError("E_NOT_FOUND") from error
    if not 0 <= number <= INT64_MAX:
        raise ApiError("E_NOT_FOUND")
    return number


# Ta sekcja dotyczy tematu: decyzje i zlecenia.


@route("decisions.list")
async def decision_list(request: Request, s: Services, device: Device) -> Result:
    state = request.query_params.get("status")
    if state is not None and state not in {"pending", "resolved", "withdrawn"}:
        raise ApiError("E_BAD_REQUEST", "Nieznany stan decyzji.")
    lines = await decisions_module.items(s.pool, state)
    return Result({"items": [decisions_module.decision_description(w) for w in lines]})


@route("decisions.refresh")
async def refresh_decisions(request: Request, s: Services, device: Device) -> Result:
    result = await s.sync_decisions()
    lines = await decisions_module.items(s.pool)
    return Result(
        {"items": [decisions_module.decision_description(w) for w in lines]},
        params={"files": result.files, "invalid": result.invalid, "new": result.new_count},
    )  # fmt: skip


@route("decisions.show")
async def show_in_session(request: Request, s: Services, device: Device) -> Result:
    identifier = request.path_params["id"]
    line = await s.pool.fetchrow("UPDATE decisions SET shown_at = now() WHERE id = $1 RETURNING *", identifier)
    if line is None:
        raise ApiError("E_NOT_FOUND")
    data = {
        "id": line["id"], "account": line["account"], "sessionId": line["session_id"],
        "place": line["place"], "pointNr": line["point_nr"],
        "instruction": decisions_module.resolution_instruction(line),
    }  # fmt: skip
    return Result({k: v for k, v in data.items() if v is not None}, params={"decisionId": identifier})


@route("orders.list")
async def order_list(request: Request, s: Services, device: Device) -> Result:
    orders = await asyncio.to_thread(load_orders, s.config.orders_dir)
    return Result({"items": orders}, params={"count": len(orders)})


# Ta sekcja dotyczy tematu: agenci w tle.


def _adapter(s: Services) -> AgentAdapter:
    if s.agents is None:
        raise ApiError("E_AGENT_UNAVAILABLE", "Agenci w tle są wyłączeni na tym serwerze (agents_mode=off).")
    return s.agents


def _agent_number(request: Request) -> int:
    number = int(request.path_params["number"])
    if number > INT64_MAX:
        raise ApiError("E_NOT_FOUND")
    return number


@route("agents.start")
async def start_agent(request: Request, s: Services, device: Device) -> Result:
    adapter = _adapter(s)
    data = parse(AgentStartIn, await body_json(request))
    session = data.sessionId or s.config.agents_session
    if await adapter.active_count(session) >= s.config.agent_limit_per_session:
        raise ApiError("E_CONFLICT", f"Osiągnięto limit {s.config.agent_limit_per_session} agentów działających jednocześnie w sesji.")
    params = {
        "role": data.role, "effort": data.effort, "max_turns": data.maxTurns, "budget_usd": data.budgetUsd,
        "write_scope": data.writeScope, "worktree": data.worktree,
    }  # fmt: skip
    assert set(params) == set(TEAM_PARAMS)
    info = await adapter.start(session, data.agentType, data.task, description=data.description, model=data.model,
                               params=params)  # fmt: skip
    s.hub.publish("notify.created", "system", {"kind": "agent", "title": "Uruchomiono agenta",
                                                "refId": f"{info['sessionId']}:{info['number']}"})  # fmt: skip
    return Result(info, 201, params={"agentType": data.agentType, "role": data.role, "effort": data.effort,
                                    "maxTurns": data.maxTurns, "budgetUsd": data.budgetUsd,
                                    "number": info["number"]})  # fmt: skip


@route("agents.status")
async def agent_state(request: Request, s: Services, device: Device) -> Result:
    info = await _adapter(s).result(request.path_params["session"], _agent_number(request))
    return Result(info, params={"session": info["sessionId"], "number": info["number"]})


@route("agents.message")
async def message_to_agent(request: Request, s: Services, device: Device) -> Result:
    data = parse(AgentMessageIn, await body_json(request))
    info = await _adapter(s).message(request.path_params["session"], _agent_number(request), data.text)
    return Result(info, params={"session": info["sessionId"], "number": info["number"], "length": len(data.text)})


@route("agents.stop")
async def stop_agent(request: Request, s: Services, device: Device) -> Result:
    info = await _adapter(s).stop(request.path_params["session"], _agent_number(request))
    return Result(info, params={"session": info["sessionId"], "number": info["number"]})


# Ta sekcja dotyczy tematu: autonomia, audyt, stan.


@route("autonomy.list")
async def autonomy_list(request: Request, s: Services, device: Device) -> Result:
    lines = await s.pool.fetch("SELECT * FROM autonomy_settings ORDER BY category")
    default = next((int(w["level"]) for w in lines if w["category"] == "*"), s.config.default_autonomy)
    elements = [
        {"category": w["category"], "level": min(int(w["level"]), int(w["locked_max_level"])),
         "lockedMaxLevel": int(w["locked_max_level"]), "description": w["description"]}
        for w in lines if w["category"] != "*"
    ]  # fmt: skip
    return Result({"defaultLevel": default, "items": elements})


@route("autonomy.update")
async def change_autonomy(request: Request, s: Services, device: Device) -> Result:
    category = request.path_params["category"]
    data = parse(AutonomyUpdateIn, await body_json(request))
    setting = await s.pool.fetchrow("SELECT * FROM autonomy_settings WHERE category = $1", category)
    policy.check_autonomy_change(category, data.level, setting, device)
    line = await s.pool.fetchrow(
        "UPDATE autonomy_settings SET level = $2, updated_at = now(), updated_by = $3 WHERE category = $1 RETURNING *",
        category, data.level, f"device:{device.id}",
    )  # fmt: skip
    answer = {"category": category, "level": int(line["level"]), "lockedMaxLevel": int(line["locked_max_level"]),
                 "description": line["description"]}  # fmt: skip
    return Result(answer, params={"category": category, "level": data.level})


@route("audit.list")
async def audit_list(request: Request, s: Services, device: Device) -> Result:
    before = _int_from_query(request, "before", 0) or None
    prefix = request.query_params.get("action")
    if prefix is not None and not all(c.isalnum() or c in "._" for c in prefix):
        raise ApiError("E_BAD_REQUEST", "Parametr akcja zawiera niedozwolone znaki.")
    entries = await s.audit.list(_int_from_query(request, "limit", 50), before, prefix)
    return Result({"items": entries})


@route("audit.undo")
async def undo(request: Request, s: Services, device: Device) -> Result:
    """Funkcja cofa działanie z tokenem cofnięcia: usuwa wpis pamięci (miękko) w ciągu 7 dni."""
    number = _number(request)
    entry = await s.pool.fetchrow(
        "SELECT action, params_redacted, undo_token, ts FROM audit_log WHERE id = $1", number
    )
    if entry is None or entry["undo_token"] is None:
        raise ApiError("E_NOT_FOUND", "Wpis nie istnieje albo nie można go cofnąć.")
    if entry["action"] != "memory.delete":
        raise ApiError("E_CONFLICT", "Tego działania nie można cofnąć.")
    undone = await s.pool.fetchval(
        "SELECT 1 FROM audit_log WHERE action = 'audit.undo' AND params_redacted->>'auditId' = $1", str(number)
    )
    if undone:
        raise ApiError("E_CONFLICT", "To działanie zostało już cofnięte.")
    line = await s.memory.restore(entry["params_redacted"]["memoryId"])
    return Result(entry_description(line), params={"auditId": str(number), "memoryId": str(line["id"])})


@route("system.snapshot")
async def core_state(request: Request, s: Services, device: Device) -> Result:
    return Result(await snapshot(s))


async def snapshot(s: Services) -> dict[str, Any]:
    """Stan rdzenia (system.snapshot): po E_RESUME_GAP klient pobiera go zamiast ciągłego ogona zdarzeń."""
    numbers = await s.pool.fetchrow(
        "SELECT (SELECT count(*) FROM decisions WHERE state = 'pending') AS decisions,"
        " (SELECT count(*) FROM jobs WHERE state = 'pending_approval') AS tasks,"
        " (SELECT count(*) FROM conversations) AS conversations"
    )
    orders = await asyncio.to_thread(load_orders, s.config.orders_dir)
    working = sum(1 for z in orders if z.get("state") in {"running", "queued", "pracuje", "uruchamianie"})
    result: dict[str, Any] = {
        "lastSeq": s.hub.last_seq, "pendingDecisions": int(numbers["decisions"]), "pendingJobs": int(numbers["tasks"]),
        "activeAgents": working, "conversations": int(numbers["conversations"]),
    }  # fmt: skip
    if s.model_accounts is not None:
        result["modelAccounts"] = await asyncio.to_thread(s.model_accounts.snapshot)
    return result


def routes() -> list[Route]:
    from .api_model_voice_memory import (
        routes_model_voice_memory,  # Import w funkcji: moduł korzysta z dekoratora `route` z tego pliku.
    )

    return [
        *routes_model_voice_memory(),
        Route("/api/devices/registration", device_registration, methods=["POST"]),
        Route("/api/devices/pairing", pairing, methods=["POST"]),
        Route("/api/devices/key", refresh_key, methods=["POST"]),
        Route("/api/devices/{id}/revoke", revoke_device, methods=["POST"]),
        Route("/api/devices/action-result", action_result, methods=["POST"]),
        Route("/api/devices", device_list, methods=["GET"]),
        Route("/api/conversations", create_conversation, methods=["POST"]),
        Route("/api/conversations", conversation_list, methods=["GET"]),
        Route("/api/conversations/{id}/messages", send_message, methods=["POST"]),
        Route("/api/conversations/{id}/messages", conversation_history, methods=["GET"]),
        Route("/api/commands", command_envelope, methods=["POST"]),
        Route("/api/memory", save_memory, methods=["POST"]),
        Route("/api/memory/search", search_memory, methods=["GET"]),
        Route("/api/memory/{id}", change_memory, methods=["PUT"]),
        Route("/api/memory/{id}", remove_memory, methods=["DELETE"]),
        Route("/api/queue", queue_list, methods=["GET"]),
        Route("/api/queue", add_task, methods=["POST"]),
        Route("/api/queue/{id}/approve", approve_task, methods=["POST"]),
        Route("/api/queue/{id}/reject", reject_task, methods=["POST"]),
        Route("/api/decisions", decision_list, methods=["GET"]),
        Route("/api/decisions/refresh", refresh_decisions, methods=["POST"]),
        Route("/api/decisions/{id}/show-in-session", show_in_session, methods=["POST"]),
        Route("/api/work-orders", order_list, methods=["GET"]),
        Route("/api/agents", start_agent, methods=["POST"]),
        Route("/api/agents/{session}/{number:int}", agent_state, methods=["GET"]),
        Route("/api/agents/{session}/{number:int}/message", message_to_agent, methods=["POST"]),
        Route("/api/agents/{session}/{number:int}/stop", stop_agent, methods=["POST"]),
        Route("/api/autonomy", autonomy_list, methods=["GET"]),
        Route("/api/autonomy/{category}", change_autonomy, methods=["PUT"]),
        Route("/api/audit", audit_list, methods=["GET"]),
        Route("/api/audit/{id:int}/undo", undo, methods=["POST"]),
        Route("/api/status", core_state, methods=["GET"]),
    ]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
