# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/ws.py
# Responsibility:   Implements ws.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kanał zdarzeń: WebSocket /ws i zapas SSE GET /api/events (decyzje „Kanał: WebSocket + SSE/HTTP” i „Uwierzytelnienie urządzeń”).

WebSocket: po otwarciu rdzeń wysyła `auth.challenge`; klient odpowiada `auth.response` (podpis Ed25519 nad nonce
i deviceId, opcjonalnie lastEventId). Wyzwanie ponawiane jest co `reauth_interval_s` (15 minut); brak odpowiedzi
w `reauth_timeout_s` zamyka gniazdo. Po uwierzytelnieniu: `stream.ready`, ewentualne zaległe zdarzenia od
lastEventId albo E_RESUME_GAP + `system.snapshot`, potem zdarzenia na żywo, `system.heartbeat` co `heartbeat_s`.
Polecenia klienta: koperta `chat.message` (ta sama ścieżka co POST /api/commands).

SSE: nagłówki podpisu jak w REST; `Last-Event-ID` albo `?last_event_id=`; `?mode=readout` kończy strumień po
zaległych zdarzeniach (odpytywanie zamiast połączenia stałego — usługa tła MV3 bywa wstrzymywana).

Odwołanie urządzenia zamyka jego strumienie natychmiast (powiadomienie `too_revoke`, revocations.py), a dodatkowo pętle
strumieni co `REVOCATION_CHECK_PERIOD_S` sprawdzają `devices.revoked_at` (zapas na utratę powiadomienia).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

from danaco_too_contract import CONTRACT_VERSION, ContractValidationError, Envelope
from starlette.background import BackgroundTask
from starlette.requests import Request
from starlette.responses import Response, StreamingResponse
from starlette.routing import Route, WebSocketRoute
from starlette.websockets import WebSocket, WebSocketDisconnect, WebSocketState

from . import auth, policy
from .api import _audit_authentication_error, accept_message, services, snapshot
from .envelope import check_formats, timestamp
from .errors import ApiError
from .hub import ResumeGap, Subscriber
from .models import Device
from .schemas import ChatUserMessageIn, parse
from .services import Services

log = logging.getLogger("danaco_too.ws")

CLOSE_CODE_UNAUTHENTICATED = 4401
CLOSE_CODE_REVOKED = 4403
CLOSE_CODE_OVERFLOW = 4408
REVOCATION_CHECK_PERIOD_S = 30.0


async def _device_revoked(s: Services, device_id: str) -> bool:
    line = await s.devices.get(device_id)
    return line is None or line["revoked_at"] is not None


# Koperty rozsyłane przez hub są wspólne dla wszystkich gniazd i nie zmieniają się po publikacji, więc tekst JSON
# powstaje raz na zdarzenie. Pamięć podręczna trzyma ostatnie koperty z numerem seq razem z obiektem, co wyklucza
# pomyłkę przy ponownym użyciu identyfikatora obiektu.
_SERIALIZED_LIMIT = 512
_serialized: dict[int, tuple[dict[str, Any], str]] = {}


def _event_data(envelope: dict[str, Any]) -> str:
    if "seq" not in envelope:
        return json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    cached = _serialized.get(id(envelope))
    if cached is not None and cached[0] is envelope:
        return cached[1]
    text = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    if len(_serialized) >= _SERIALIZED_LIMIT:
        _serialized.pop(next(iter(_serialized)))
    _serialized[id(envelope)] = (envelope, text)
    return text


# Ta sekcja dotyczy tematu: WebSocket.


class _Connection:
    """Stan jednego gniazda obejmuje wspólną blokadę wysyłania i bieżące wyzwanie."""

    def __init__(self, socket: WebSocket, s: Services) -> None:
        self.socket = socket
        self.s = s
        self.lock = asyncio.Lock()
        self.pending_nonce: str | None = None
        self.deadline: float = 0.0
        self.device: Device | None = None
        self.last_seq: int = 0

    async def send(self, envelope: dict[str, Any]) -> None:
        async with self.lock:
            if self.socket.application_state == WebSocketState.CONNECTED:
                await self.socket.send_text(_event_data(envelope))

    async def send_error(self, error: ApiError, correlation: str | None = None) -> None:
        envelope = self.s.hub.private_envelope("error", "system", error.as_payload(), status="error")
        if correlation:
            envelope["correlationId"] = correlation
        await self.send(envelope)

    async def send_challenge(self) -> None:
        nonce = auth.new_nonce()
        self.pending_nonce = nonce
        self.deadline = time.monotonic() + self.s.config.reauth_timeout_s
        await self.send(
            self.s.hub.private_envelope(
                "auth.challenge", "system", {"nonce": nonce, "expiresInSeconds": int(self.s.config.reauth_timeout_s)}
            )
        )

    async def check_response(self, payload: dict[str, Any]) -> Device:
        """Sprawdza `auth.response` względem bieżącego wyzwania; zwraca urządzenie albo zgłasza ApiError."""
        if self.pending_nonce is None:
            raise ApiError("E_UNAUTHORIZED", "Brak oczekującego wyzwania.")
        if time.monotonic() > self.deadline:
            raise ApiError("E_UNAUTHORIZED", "Wyzwanie wygasło.")
        device_id = str(payload.get("deviceId", ""))
        signature = str(payload.get("signature", ""))
        line = await self.s.devices.get(device_id)
        if line is None:
            raise ApiError("E_UNAUTHORIZED")
        if line["revoked_at"] is not None:
            raise ApiError("E_DEVICE_REVOKED")
        if not auth.verify_signature(line["public_key"], auth.challenge_text(self.pending_nonce, device_id), signature):
            raise ApiError("E_UNAUTHORIZED", "Podpis wyzwania jest nieprawidłowy.")
        self.pending_nonce = None  # Wyzwanie jest jednorazowe.
        return Device(
            id=str(line["id"]), type=line["type"], name=line["name"], level=line["level"],
            role=line["role"], public_key=line["public_key"], revoked_at=line["revoked_at"],
        )  # fmt: skip


async def _receive_envelopes(socket: WebSocket, limit_s: float | None = None) -> dict[str, Any] | None:
    """Odbiera jedną kopertę JSON; None przy rozłączeniu lub braku w czasie limit_s."""
    try:
        if limit_s is None:
            text = await socket.receive_text()
        else:
            text = await asyncio.wait_for(socket.receive_text(), timeout=limit_s)
    except (WebSocketDisconnect, TimeoutError, RuntimeError):
        return None
    except KeyError:
        # Ramka binarna: receive_text nie znajduje pola "text" — to błędna koperta, nie rozłączenie.
        return {}
    try:
        envelope = json.loads(text)
        # Niesparowany surogat z ucieczki \u nie daje się zapisać jako UTF-8, więc taka koperta jest błędna.
        if "\\u" in text:
            json.dumps(envelope, ensure_ascii=False).encode("utf-8")
    except ValueError:
        return {}
    return envelope if isinstance(envelope, dict) else {}


async def ws_endpoint(socket: WebSocket) -> None:
    s: Services | None = getattr(socket.app.state, "services", None)
    await socket.accept()
    if s is None:
        await socket.close(code=1011)
        return
    connection = _Connection(socket, s)
    subscriber: Subscriber | None = None
    try:
        await connection.send_challenge()
        first = await _receive_envelopes(socket, s.config.reauth_timeout_s)
        try:
            if first == {}:
                # Ramka binarna albo payload nie będący obiektem JSON (przed uwierzytelnieniem) daje błąd żądania, nie traceback.
                raise ApiError("E_BAD_REQUEST", "Pierwsza ramka musi być kopertą JSON (auth.response).")
            if not first or first.get("type") != "auth.response":
                raise ApiError("E_UNAUTHORIZED", "Oczekiwano odpowiedzi na wyzwanie (auth.response).")
            payload = first.get("payload") or {}
            device = await connection.check_response(payload)
        except ApiError as error:
            await _audit_authentication_error(s, error)
            await connection.send_error(error)
            await socket.close(code=CLOSE_CODE_UNAUTHENTICATED)
            return
        connection.device = device
        subscriber = s.hub.subscribe(device.id)  # Przed odtworzeniem zaległych nie ma luki między ogonem a żywymi.
        await s.audit.record(f"device:{device.id}", "events.stream", "read", "ok", params={"transport": "ws"})
        latest = payload.get("lastEventId")
        overdue: list[dict[str, Any]] = []
        gap = False
        if isinstance(latest, int) and not isinstance(latest, bool):
            try:
                overdue = s.hub.replay_since(latest)
            except ResumeGap:
                gap = True
        await connection.send(
            s.hub.private_envelope(
                "stream.ready", "system",
                {"deviceId": device.id, "contractVersion": CONTRACT_VERSION, "lastSeq": s.hub.last_seq,
                 "resumed": bool(overdue) or (isinstance(latest, int) and not gap)},
            )
        )
        if gap:
            await connection.send_error(ApiError("E_RESUME_GAP"))
            await connection.send(s.hub.private_envelope("system.snapshot", "system", await snapshot(s)))
        for envelope in overdue:
            await connection.send(envelope)
            connection.last_seq = envelope["seq"]
        if not overdue:
            connection.last_seq = int(latest) if isinstance(latest, int) and not gap else 0

        tasks = [
            asyncio.create_task(_write_loop(connection, subscriber)),
            asyncio.create_task(_read_loop(connection)),
            asyncio.create_task(_time_loop(connection)),
        ]
        try:
            finished, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:  # Także przy anulowaniu endpointu (zamknięcie serwera): żadna pętla nie zostaje osierocona.
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
        code = 1000
        if subscriber.overflow:
            code = CLOSE_CODE_OVERFLOW
        elif subscriber.closed.is_set() or any(
            z.result() == "revoked" for z in finished if not z.cancelled() and z.exception() is None
        ):
            code = CLOSE_CODE_REVOKED
        elif any(z.result() == "reauth" for z in finished if not z.cancelled() and z.exception() is None):
            code = CLOSE_CODE_UNAUTHENTICATED
        # Gniazdo zamknięte już przez klienta: Starlette zgłasza wtedy WebSocketDisconnect, a nie RuntimeError.
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            await socket.close(code=code)
    except asyncio.CancelledError:
        raise
    except WebSocketDisconnect:
        # Klient rozłączył się w trakcie wysyłania (wyzwanie, odpowiedź błędu, stream.ready); to zwykły koniec sesji, nie błąd.
        log.debug("klient zamknął gniazdo WebSocket")
    except Exception:
        log.exception("błąd gniazda WebSocket")
        with contextlib.suppress(Exception):
            await socket.close(code=1011)
    finally:
        if subscriber is not None:
            s.hub.unsubscribe(subscriber)


async def _write_loop(connection: _Connection, subscriber: Subscriber) -> str:
    """Przenosi zdarzenia z kolejki subskrybenta do gniazda (pomija te, które już wysłano jako zaległe)."""
    closing = asyncio.create_task(subscriber.closed.wait())
    try:
        while True:
            if subscriber.closed.is_set():
                return "closed"
            try:
                # Szybka ścieżka: przy zaległych zdarzeniach pętla nie tworzy zadań na każdą kopertę (tysiące zdarzeń na sekundę).
                envelope = subscriber.queue.get_nowait()
            except asyncio.QueueEmpty:
                receipt = asyncio.create_task(subscriber.queue.get())
                try:
                    ready, _ = await asyncio.wait({receipt, closing}, return_when=asyncio.FIRST_COMPLETED)
                    if receipt not in ready:
                        return "closed"
                    envelope = receipt.result()
                finally:
                    receipt.cancel()  # Bez skutku dla zakończonego zadania; przy wyjściu albo anulowaniu nie zostaje queue.get().
            seq = envelope.get("seq")
            if seq is not None:
                if seq <= connection.last_seq:
                    continue
                connection.last_seq = seq
            await connection.send(envelope)
    finally:
        closing.cancel()


async def _read_loop(connection: _Connection) -> str:
    socket = connection.socket
    while True:
        envelope = await _receive_envelopes(socket)
        if envelope is None:
            return "disconnect"
        kind = envelope.get("type")
        identifier = envelope.get("id") if isinstance(envelope.get("id"), str) else None
        try:
            if kind == "auth.response":
                renewed = await connection.check_response(envelope.get("payload") or {})
                if connection.device is None or renewed.id != connection.device.id:
                    raise ApiError("E_UNAUTHORIZED", "Odpowiedź na wyzwanie pochodzi z innego urządzenia.")
            elif kind == "chat.message":
                await _chat_command(connection, envelope)
            elif kind == "device.action.result":
                _action_result(connection, envelope)
            else:
                raise ApiError("E_BAD_REQUEST", "Nieobsługiwany typ polecenia.")
        except ApiError as error:
            await connection.send_error(error, identifier)
            if kind == "auth.response":
                return "reauth"
        except Exception:
            log.exception("błąd obsługi polecenia WebSocket")
            await connection.send_error(ApiError("E_INTERNAL"), identifier)


async def _chat_command(connection: _Connection, raw: dict[str, Any]) -> None:
    s, device = connection.s, connection.device
    assert device is not None
    try:
        envelope = Envelope.from_dict(raw)
        check_formats(envelope.id, envelope.timestamp)
    except (ContractValidationError, ValueError) as error:
        raise ApiError("E_BAD_REQUEST", "Koperta niezgodna z kontraktem.") from error
    actor = f"device:{device.id}"
    try:
        policy.authorize(device, "chat.message")
        payload = parse(ChatUserMessageIn, envelope.payload)
        result = await accept_message(s, device, payload.conversationId, payload.text, envelope.id)
    except ApiError as error:
        await s.audit.record(actor, "chat.message", "change", f"error:{error.code}")
        raise
    await s.audit.record(
        actor, "chat.message", "change", "ok", params=result.params, conversation_id=result.conversation_id
    )  # fmt: skip
    answer = s.hub.private_envelope("chat.message", payload.conversationId, result.data, status="pending")
    answer["correlationId"] = envelope.id
    await connection.send(answer)


def _action_result(connection: _Connection, raw: dict[str, Any]) -> None:
    """Odbiera device.action.result i rozwiązuje oczekujące działanie w moście (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Wykonanie narzędzi”)."""
    device = connection.device
    assert device is not None
    if connection.s.relay is None:
        raise ApiError("E_INTEGRATION_UNAVAILABLE", "Most działań urządzeń nie jest podłączony.")
    payload = raw.get("payload")
    if not isinstance(payload, dict) or not payload.get("actionId"):
        raise ApiError("E_BAD_REQUEST", "device.action.result wymaga payload z actionId.")
    # Wynik przyjmujemy tylko od urządzenia, do którego działanie wysłano (brak podrobienia cudzego actionId).
    connection.s.relay.resolve(payload, device_id=device.id)


async def _time_loop(connection: _Connection) -> str:
    """Heartbeat jest wysyłany co heartbeat_s, a wyzwanie ponawiane co reauth_interval_s (brak odpowiedzi oznacza zamknięcie)."""
    s = connection.s
    next_challenge = time.monotonic() + s.config.reauth_interval_s
    next_revocation_check = time.monotonic() + REVOCATION_CHECK_PERIOD_S
    while True:
        await asyncio.sleep(s.config.heartbeat_s)
        now = time.monotonic()
        if connection.pending_nonce is not None and now > connection.deadline:
            return "reauth"
        if now >= next_revocation_check:
            next_revocation_check = now + REVOCATION_CHECK_PERIOD_S
            if connection.device is not None and await _device_revoked(s, connection.device.id):
                return "revoked"
        if connection.pending_nonce is None and now >= next_challenge:
            await connection.send_challenge()
            next_challenge = now + s.config.reauth_interval_s
        await connection.send(s.hub.private_envelope("system.heartbeat", "system", {"time": timestamp()}))


# Ta sekcja dotyczy tematu: SSE.


def _sse_frame(envelope: dict[str, Any]) -> bytes:
    lines = []
    if "seq" in envelope:
        lines.append(f"id: {envelope['seq']}")
    lines.append(f"event: {envelope['type']}")
    lines.append(f"data: {_event_data(envelope)}")
    return ("\n".join(lines) + "\n\n").encode("utf-8")


async def sse_events(request: Request) -> Response:
    s = services(request)
    try:
        device = await s.devices.authenticate(request)
        policy.authorize(device, "events.stream")
    except ApiError as error:
        await _audit_authentication_error(s, error)
        raise
    raw = request.headers.get("last-event-id") or request.query_params.get("last_event_id")
    latest: int | None = None
    if raw is not None:
        try:
            latest = int(raw)
        except ValueError as error:
            raise ApiError("E_BAD_REQUEST", "Last-Event-ID musi być liczbą całkowitą.") from error
    only_overdue = request.query_params.get("mode") == "readout"
    await s.audit.record(f"device:{device.id}", "events.stream", "read", "ok",
                         params={"transport": "sse", "resume": latest is not None})  # fmt: skip
    # Tryb odczytu kończy się po zaległych zdarzeniach, więc nie potrzebuje subskrypcji.
    subscriber = None if only_overdue else s.hub.subscribe(device.id)
    try:
        overdue: list[dict[str, Any]] = []
        gap = False
        if latest is not None:
            try:
                overdue = s.hub.replay_since(latest)
            except ResumeGap:
                gap = True
        initial_snapshot = await snapshot(s) if gap else None
    except BaseException:  # Błąd (albo anulowanie) przed startem generatora nie może zostawić subskrybenta w centrum zdarzeń.
        if subscriber is not None:
            s.hub.unsubscribe(subscriber)
        raise

    async def generator() -> AsyncIterator[bytes]:
        last_seq = latest if latest is not None and not gap else 0
        try:
            ready = s.hub.private_envelope(
                "stream.ready", "system",
                {"deviceId": device.id, "contractVersion": CONTRACT_VERSION, "lastSeq": s.hub.last_seq,
                 "resumed": latest is not None and not gap},
            )  # fmt: skip
            yield _sse_frame(ready)
            if gap:
                yield _sse_frame(s.hub.private_envelope("error", "system", ApiError("E_RESUME_GAP").as_payload(), "error"))
                yield _sse_frame(s.hub.private_envelope("system.snapshot", "system", initial_snapshot))
            for envelope in overdue:
                last_seq = envelope["seq"]
                yield _sse_frame(envelope)
            if subscriber is None:
                return
            closing = asyncio.create_task(subscriber.closed.wait())
            next_revocation_check = time.monotonic() + REVOCATION_CHECK_PERIOD_S
            try:
                while True:
                    receipt = asyncio.create_task(subscriber.queue.get())
                    try:
                        ready_tasks, _ = await asyncio.wait(
                            {receipt, closing}, timeout=s.config.heartbeat_s, return_when=asyncio.FIRST_COMPLETED
                        )
                        if closing in ready_tasks:
                            return
                        no_event = receipt not in ready_tasks
                        envelope = None if no_event else receipt.result()
                    finally:
                        receipt.cancel()  # Dotyczy to także zamknięcia klienta (GeneratorExit/anulowanie).
                    # Sprawdzenie odwołania niezależnie od bezczynności: przy ciągłym strumieniu zdarzeń gałąź
                    # heartbeat nigdy by się nie wykonała, a odwołane urządzenie dostawałoby dane dalej.
                    if time.monotonic() >= next_revocation_check:
                        next_revocation_check = time.monotonic() + REVOCATION_CHECK_PERIOD_S
                        if await _device_revoked(s, device.id):
                            error = ApiError("E_DEVICE_REVOKED")
                            yield _sse_frame(s.hub.private_envelope("error", "system", error.as_payload(), "error"))
                            return
                    if no_event:
                        yield b": heartbeat\n\n"
                        continue
                    seq = envelope.get("seq")
                    if seq is not None:
                        if seq <= last_seq:
                            continue
                        last_seq = seq
                    yield _sse_frame(envelope)
            finally:
                closing.cancel()
        finally:
            if subscriber is not None:
                s.hub.unsubscribe(subscriber)

    return StreamingResponse(
        generator(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        # Zapas na generator, który nigdy się nie rozpoczął (klient rozłączony przed pierwszym kawałkiem); unsubscribe jest idempotentne.
        background=BackgroundTask(s.hub.unsubscribe, subscriber) if subscriber is not None else None,
    )  # fmt: skip


def routes() -> list[Route | WebSocketRoute]:
    return [
        Route("/api/events", sse_events, methods=["GET"]),
        WebSocketRoute("/ws", ws_endpoint),
    ]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
