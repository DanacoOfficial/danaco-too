# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/conversation.py
# Responsibility:   Implements conversation.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Rozmowy: zapis wiadomości, tury z procesem modelu, strumień odpowiedzi (chat.chunk / chat.end).

Jedna tura naraz na rozmowę (blokada na rozmowę). Wiadomość użytkownika jest poleceniem właściciela (tura
owner_initiated): model ma narzędzia i je wywołuje, a rdzeń wykonuje je w pętli (model → rdzeń wykonuje → wynik →
model). Narzędzia działają WYŁĄCZNIE w turach rozpoczętych poleceniem właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”); automatyczne
przetwarzanie treści osób trzecich odbywa się bez narzędzi w innych ścieżkach (klasyfikator, szkice).
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import asyncpg

from .audit import AuditLog
from .config import Config
from .constants import PAGE_SIZE
from .db import iso
from .errors import ApiError
from .hub import EventHub
from .modelgate import ModelGate, ModelPolicyError, ModelUnavailable, require_gate
from .tools import ToolExecutor

log = logging.getLogger("danaco_too.conversation")

MESSAGES_LIMIT = 20_000  # prompt = tekst użytkownika; instrukcje systemowe zawiera miejsce modelu
MAX_TOOL_CALLS = 8  # limit iteracji pętli wywołań narzędzi w jednej turze właściciela


def conversation_description(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "conversationId": str(w["id"]), "title": w["title"], "createdAt": iso(w["created_at"]),
        "updatedAt": iso(w["updated_at"]),
    }  # fmt: skip


def message_description(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "messageId": str(w["id"]), "seq": int(w["seq"]), "role": w["role"], "text": w["content"],
        "status": w["status"], "createdAt": iso(w["created_at"]),
    }  # fmt: skip


class ConversationService:
    def __init__(
        self, pool: asyncpg.Pool, configuration: Config, hub: EventHub, audit: AuditLog, gate: ModelGate | None,
        tools: ToolExecutor | None = None,
    ) -> None:  # fmt: skip
        self.pool = pool
        self.configuration = configuration
        self.hub = hub
        self.audit = audit
        self.gate = gate
        # wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”); używany WYŁĄCZNIE w turach właściciela (chat.message z urządzenia)
        self.tools = tools
        self._locks: dict[str, asyncio.Lock] = {}
        self._tasks: set[asyncio.Task[None]] = set()
        # rozmowa → tura, która zdobyła blokadę (trwa proces modelu) i tury czekające na blokadę; obie grupy da się przerwać
        self._active: dict[str, asyncio.Task[None]] = {}
        self._pending: dict[str, set[asyncio.Task[None]]] = {}
        # zadania przerwane przez użytkownika (cancel); znacznik jest per zadanie, więc zamknięcie usługi
        # (shutdown anuluje zadania bez znacznika) nie jest brane za przerwanie użytkownika
        self._interrupted: set[asyncio.Task[None]] = set()
        # wywoływane po zakończonej turze: (conversation_id, tekst użytkownika, odpowiedź); błąd nie psuje tury
        self.after_turn: Callable[[str, str, str], Awaitable[None]] | None = None

    # --- rozmowy i historia ---------------------------------------------------------------------------------

    async def create(self, device_id: str, title: str | None) -> asyncpg.Record:
        return await self.pool.fetchrow(
            "INSERT INTO conversations (device_id, title) VALUES ($1, $2) RETURNING *",
            uuid.UUID(device_id), title.strip()[:120] if title else None,
        )  # fmt: skip

    async def list(self, limit: int = PAGE_SIZE) -> list[asyncpg.Record]:
        return await self.pool.fetch("SELECT * FROM conversations ORDER BY updated_at DESC LIMIT $1", max(1, min(limit, 200)))

    async def get(self, conversation_id: str) -> asyncpg.Record:
        try:
            identifier = uuid.UUID(conversation_id)
        except ValueError as error:
            raise ApiError("E_NOT_FOUND") from error
        line = await self.pool.fetchrow("SELECT * FROM conversations WHERE id = $1", identifier)
        if line is None:
            raise ApiError("E_NOT_FOUND")
        return line

    async def history(self, conversation_id: str, after: int = 0, limit: int = PAGE_SIZE) -> tuple[list[asyncpg.Record], bool]:
        await self.get(conversation_id)
        limit = max(1, min(limit, 200))
        lines = await self.pool.fetch(
            "SELECT * FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq LIMIT $3",
            uuid.UUID(conversation_id), after, limit + 1,
        )  # fmt: skip
        return lines[:limit], len(lines) > limit

    # --- wysłanie wiadomości ----------------------------------------------------------------------------------

    async def send(self, conversation_id: str, device_id: str, text: str, client_id: str | None) -> tuple[asyncpg.Record, bool]:
        """Zapisuje wiadomość użytkownika (idempotentnie po client_id) i uruchamia turę modelu w tle."""
        conversation = await self.get(conversation_id)
        content = text.strip()
        if not content or len(content) > MESSAGES_LIMIT:
            raise ApiError("E_BAD_REQUEST", f"Wiadomość musi mieć od 1 do {MESSAGES_LIMIT} znaków.")
        require_gate(self.gate)  # bez dostępu do modelu wiadomość nie jest przyjmowana (brak cichej utraty)
        conversation_id = conversation["id"]
        try:
            line = await self.pool.fetchrow(
                "INSERT INTO messages (conversation_id, role, content, client_id, device_id)"
                " VALUES ($1, 'user', $2, $3, $4) RETURNING *",
                conversation_id, content, client_id, uuid.UUID(device_id),
            )  # fmt: skip
        except asyncpg.UniqueViolationError:
            existing = await self.pool.fetchrow(
                "SELECT * FROM messages WHERE conversation_id = $1 AND client_id = $2", conversation_id, client_id
            )
            return existing, True
        await self.pool.execute("UPDATE conversations SET updated_at = now() WHERE id = $1", conversation_id)
        self._run_turn(str(conversation_id), content, client_id, device_id)
        return line, False

    def _run_turn(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> asyncio.Task[None]:
        task = asyncio.create_task(self._turn(conversation_id, prompt, client_id, device_id))
        self._tasks.add(task)
        self._pending.setdefault(conversation_id, set()).add(task)  # do czasu zdobycia blokady rozmowy
        task.add_done_callback(lambda z, k=conversation_id: self._finish_task(k, z))
        return task

    def _finish_task(self, conversation_id: str, task: asyncio.Task[None]) -> None:
        self._tasks.discard(task)
        self._interrupted.discard(task)
        if self._active.get(conversation_id) is task:
            del self._active[conversation_id]
        pending = self._pending.get(conversation_id)
        if pending is not None:
            pending.discard(task)
            if not pending:
                del self._pending[conversation_id]

    def cancel(self, conversation_id: str) -> bool:
        """Przerywa turę aktywną (proces modelu jest zabijany) i tury czekające na blokadę rozmowy.

        Zwraca False, gdy nic nie trwa. Każda przerwana tura sama zamyka swoją odpowiedź (`chat.end` z reason=interrupted).
        """
        candidates = list(self._pending.get(conversation_id, ()))
        active = self._active.get(conversation_id)
        if active is not None:
            candidates.append(active)
        interrupted = False
        for task in candidates:
            if task.done() or task in self._interrupted:
                continue
            self._interrupted.add(task)
            task.cancel()
            interrupted = True
        return interrupted

    async def wait_idle(self) -> None:
        """Czeka na zakończenie trwających tur (testy i zamykanie usługi)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def shutdown(self) -> None:
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*list(self._tasks), return_exceptions=True)

    # --- tura ---------------------------------------------------------------------------------------------------

    async def _turn(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> None:
        task = asyncio.current_task()
        assert task is not None
        lock = self._locks.setdefault(conversation_id, asyncio.Lock())
        try:
            async with lock:  # tura czekająca na blokadę też da się przerwać (CancelledError już tutaj)
                self._active[conversation_id] = task
                pending = self._pending.get(conversation_id)
                if pending is not None:
                    pending.discard(task)
                await self._execute_turn(conversation_id, prompt, client_id, device_id)
        except asyncio.CancelledError:
            if task not in self._interrupted:
                raise  # zamknięcie usługi
            # przerwanie przez użytkownika poza pętlą strumienia (czekanie na blokadę, start procesu modelu):
            # zamknij odpowiedź tak samo jak przerwanie w trakcie strumienia
            self._interrupted.discard(task)
            task.uncancel()
            await self.audit.record(f"device:{device_id}", "model.call", "change", "interrupted",
                                    params={"place": self.configuration.model_place, "chunks": 0},
                                    conversation_id=conversation_id)  # fmt: skip
            self.hub.publish("chat.end", conversation_id,
                             {"conversationId": conversation_id, "reason": "interrupted", "chunks": 0},
                             correlation_id=client_id)  # fmt: skip
        except Exception:
            log.exception("błąd tury rozmowy", extra={"conversation": conversation_id})
            self._error(conversation_id, client_id, "E_INTERNAL")
            self.hub.publish("chat.end", conversation_id,
                             {"conversationId": conversation_id, "reason": "failed", "chunks": 0})  # fmt: skip

    def _error(self, conversation_id: str, client_id: str | None, code: str) -> None:
        error = ApiError(code)
        self.hub.publish("error", conversation_id, error.as_payload(), status="error", correlation_id=client_id)

    async def _execute_turn(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> None:
        gate = require_gate(self.gate)
        conversation = await self.get(conversation_id)
        fragments: list[str] = []
        index = 0
        reason = "complete"
        result: dict[str, Any] = {}
        tools_audit: list[str] | None = None
        tools_used: list[str] = []
        rejected: str | None = None
        error_code: str | None = None
        # tura właściciela: model ma narzędzia (owner_initiated=True); pętla wywołań: model → rdzeń wykonuje → wynik → model
        model_session = conversation["model_session_id"]
        current_prompt = prompt
        try:
            iteration = 0
            while True:
                calls: list[dict[str, Any]] = []
                deltas_in_run = False
                async for event in gate.run(
                    conversation_id=conversation_id, prompt=current_prompt,
                    resume_session=model_session, owner_initiated=True,
                ):  # fmt: skip
                    if event.kind == "init":
                        tools_audit = list(event.data.get("tools", []))
                    elif event.kind == "delta":
                        deltas_in_run = True
                        fragments.append(event.text)
                        self.hub.publish(
                            "chat.chunk", conversation_id,
                            {"conversationId": conversation_id, "index": index, "text": event.text},
                            correlation_id=client_id,
                        )  # fmt: skip
                        index += 1
                    elif event.kind == "final" and not deltas_in_run and event.text:
                        # odpowiedź bez strumienia fragmentów: jeden fragment z tekstem końcowym
                        fragments.append(event.text)
                        self.hub.publish(
                            "chat.chunk", conversation_id,
                            {"conversationId": conversation_id, "index": index, "text": event.text},
                            correlation_id=client_id,
                        )  # fmt: skip
                        index += 1
                    elif event.kind == "tool_use":
                        calls.append(event.data)
                    elif event.kind == "rejected":
                        rejected = str(event.data.get("reason"))
                    elif event.kind == "result":
                        result = event.data
                        if result.get("session_id"):
                            model_session = str(result["session_id"])
                if not calls or self.tools is None:
                    break
                iteration += 1
                if iteration > MAX_TOOL_CALLS:
                    log.warning("przekroczono limit wywołań narzędzi w turze", extra={"conversation": conversation_id})
                    break
                tool_results: list[dict[str, Any]] = []
                for w in calls:
                    tools_used.append(str(w.get("name")))
                    try:
                        outcome = await self.tools.execute(
                            str(w.get("name")), w.get("input") or {},
                            actor=f"device:{device_id}", conversation_id=conversation_id, device_id=device_id,
                        )  # fmt: skip
                        tool_results.append({"toolUseId": w.get("id"), "name": w.get("name"), "ok": True, "result": outcome})
                    except ApiError as error:
                        tool_results.append({"toolUseId": w.get("id"), "name": w.get("name"), "ok": False, "error": error.code})
                current_prompt = json.dumps({"tool_results": tool_results}, ensure_ascii=False)
        except asyncio.CancelledError:
            task = asyncio.current_task()
            if task is None or task not in self._interrupted:
                raise  # zamknięcie usługi, nie decyzja użytkownika
            self._interrupted.discard(task)
            task.uncancel()
            reason = "interrupted"
        except ModelPolicyError:
            error_code, reason = "E_MODEL_UNAVAILABLE", "failed"
            rejected = "tools_available"
        except ModelUnavailable:
            error_code, reason = "E_MODEL_UNAVAILABLE", "failed"
        if not error_code and result.get("is_error"):
            error_code, reason = "E_MODEL_UNAVAILABLE", "failed"
        if rejected and not error_code:
            error_code, reason = "E_EXTERNAL_ORIGIN_BLOCKED", "failed"

        text = "".join(fragments)
        status = {"complete": "complete", "interrupted": "interrupted"}.get(reason, "failed")
        message_id = None
        if text or error_code is None:
            line = await self.pool.fetchrow(
                "INSERT INTO messages (conversation_id, role, content, status) VALUES ($1,'assistant',$2,$3)"
                " RETURNING id",
                uuid.UUID(conversation_id), text, status,
            )  # fmt: skip
            message_id = line["id"]
        if result:
            await self.pool.execute(
                "INSERT INTO model_usage (conversation_id, message_id, model_label, input_tokens, output_tokens,"
                " cache_read_tokens, cache_write_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
                uuid.UUID(conversation_id), message_id, self.configuration.model_label,
                result.get("input_tokens", 0), result.get("output_tokens", 0), result.get("cache_read_tokens", 0),
                result.get("cache_write_tokens", 0), result.get("cost_usd", 0.0),
            )  # fmt: skip
            if result.get("session_id"):
                await self.pool.execute(
                    "UPDATE conversations SET model_session_id = $2, updated_at = now() WHERE id = $1",
                    uuid.UUID(conversation_id), str(result["session_id"]),
                )  # fmt: skip
        # audyt wywołania modelu: lista narzędzi z inicjalizacji (dowód: tools == []), bez treści
        await self.audit.record(
            f"device:{device_id}", "model.call", "change",
            "interrupted" if reason == "interrupted" else ("ok" if error_code is None else f"error:{error_code}"),
            params={
                "place": self.configuration.model_place, "label": self.configuration.model_label,
                "tools": tools_audit, "tool_calls": tools_used, "chunks": index, "rejected": rejected,
            },
            conversation_id=conversation_id,
        )  # fmt: skip
        if error_code:
            self._error(conversation_id, client_id, error_code)
        if reason == "complete" and text and self.after_turn is not None:
            try:
                await self.after_turn(conversation_id, prompt, text)
            except Exception:  # noqa: BLE001 - zapis do pamięci nie może zepsuć odpowiedzi
                log.warning("zapis tury do pamięci nie powiódł się", extra={"conversation": conversation_id})
        self.hub.publish(
            "chat.end", conversation_id, {"conversationId": conversation_id, "reason": reason, "chunks": index},
            correlation_id=client_id,
        )  # fmt: skip

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
