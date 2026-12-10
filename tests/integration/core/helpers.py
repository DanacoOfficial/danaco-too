# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/helpers.py
# Responsibility:   Implements helpers.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Wspólne narzędzia testów integracyjnych rdzenia: baza próbna, aplikacja z mockami, klient podpisujący żądania.

Klaster PostgreSQL 18 z pgvector uruchamia `tests/run-integration.sh core` (gniazdo w katalogu tymczasowym, bez TCP)
i przekazuje go zmiennymi DANACO_TOO_TEST_PG_HOST / _PORT / _USER. Bez klastra testy bazy są pomijane.
"""

from __future__ import annotations

import asyncio
import json
import socket
import sys
import threading
import time
import unittest
import uuid
from collections.abc import AsyncIterator, Callable
from concurrent.futures import CancelledError
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import asyncpg
import httpx

ROOT = Path(__file__).resolve().parents[3]
LIVE_START_LIMIT_S = 10.0
MODEL_MOCK = ROOT / "tests" / "integration" / "mocks" / "mock_model.py"
sys.path.insert(0, str(ROOT / "tools"))
from config import (  # noqa: F401 - używane przez testy importujące z helpers
    LOOPBACK_ADDRESS,
    database_for_tests,
    system_environment,
)

HOST, PORT, USER = database_for_tests()
require_db = unittest.skipUnless(HOST, "brak klastra PostgreSQL (uruchom tests/run-integration.sh core)")

try:
    from danaco_too import auth, migrate
    from danaco_too.application import create_app
    from danaco_too.config import Config, load_config
    from danaco_too.db import create_pool
    from danaco_too.devices import DeviceService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import CodeCliModelGate, ModelEvent
    from danaco_too.services import build_services
    from starlette.testclient import TestClient
except ImportError as error:  # Środowisko nie ma zależności rdzenia.
    raise unittest.SkipTest(f"brak zależności rdzenia: {error}") from error


def configuration(database: str, **changes: Any) -> Config:
    env = {
        "DANACO_TOO_PG_HOST": HOST, "DANACO_TOO_PG_PORT": str(PORT), "DANACO_TOO_PG_USER": USER,
        "DANACO_TOO_PG_DATABASE": database, "DANACO_TOO_SYNC_INTERVAL_S": "0", "DANACO_TOO_LOG_LEVEL": "WARNING",
    }  # fmt: skip
    env.update({f"DANACO_TOO_{k.upper()}": str(v) for k, v in changes.items()})
    return load_config(env)


async def _connect_as_admin() -> asyncpg.Connection:
    return await asyncpg.connect(host=HOST, port=PORT, user=USER, database="postgres")


class TestDatabase:
    """Osobna baza przypada na klasę testów: jest tworzona z migracjami i usuwana po testach."""

    def __init__(self, **changes: Any) -> None:
        self.name = "too_t_" + uuid.uuid4().hex[:10]
        self.changes = changes
        self.config = configuration(self.name, **changes)

    def create(self, with_migrations: bool = True) -> Config:
        async def work() -> None:
            connection = await _connect_as_admin()
            try:
                await connection.execute(f'CREATE DATABASE "{self.name}"')
            finally:
                await connection.close()
            if with_migrations:
                connection = await asyncpg.connect(**self.config.pg_connection())
                try:
                    await migrate.migrate_up(connection, self.config)
                finally:
                    await connection.close()

        asyncio.run(work())
        return self.config

    def remove(self) -> None:
        async def work() -> None:
            connection = await _connect_as_admin()
            try:
                await connection.execute(f'DROP DATABASE IF EXISTS "{self.name}" WITH (FORCE)')
            finally:
                await connection.close()

        asyncio.run(work())

    def sql(self, query: str, *args: Any, one: bool = False, value: bool = False) -> Any:
        """Funkcja wykonuje zapytanie jednorazowe (nowe połączenie i pętla zdarzeń) — do sprawdzeń stanu bazy w testach."""

        async def work() -> Any:
            connection = await asyncpg.connect(**self.config.pg_connection())
            try:
                await connection.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")
                if value:
                    return await connection.fetchval(query, *args)
                lines = await connection.fetch(query, *args)
                if one:
                    return dict(lines[0]) if lines else None
                return [dict(w) for w in lines]
            finally:
                await connection.close()

        return asyncio.run(work())


class SwitchableGate:
    """Brama modelu na mocku procesu Code CLI; scenariusz można zmienić w trakcie testów."""

    def __init__(self, config: Config, scenario: str = "welcome") -> None:
        self.config = config
        self.scenario = scenario
        self.prompts: list[str] = []

    def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False) -> AsyncIterator[ModelEvent]:
        self.prompts.append(prompt)
        line = [sys.executable, str(MODEL_MOCK), "--name", self.scenario]
        return CodeCliModelGate(self.config, command=line).run(
            conversation_id=conversation_id, prompt=prompt, resume_session=resume_session
        )


class MockAgents:
    """Mock adaptera agentów w tle: zapisuje wywołania, kontroluje limit 8 w sesji."""

    def __init__(self) -> None:
        self.agents: dict[tuple[str, int], dict[str, Any]] = {}
        self.calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    async def start(self, session: str, agent_type: str, task: str, *, description: str = "", model: str = "",
                    params: dict[str, Any] | None = None) -> dict[str, Any]:  # fmt: skip
        self.calls.append(("start", (session, agent_type), {"params": params, "model": model}))
        number = len([k for k in self.agents if k[0] == session]) + 1
        info = {"sessionId": session, "number": number, "state": "pracuje", "agentType": agent_type, "costUsd": 0.0}
        self.agents[(session, number)] = info
        return dict(info)

    async def result(self, session: str, number: int) -> dict[str, Any]:
        return dict(self.agents[(session, number)])

    async def message(self, session: str, number: int, text: str, sender: str = "Danaco Too") -> dict[str, Any]:
        self.calls.append(("message", (session, number), {"length": len(text)}))
        return dict(self.agents[(session, number)])

    async def stop(self, session: str, number: int) -> dict[str, Any]:
        self.calls.append(("stop", (session, number), {}))
        self.agents[(session, number)]["state"] = "zatrzymany"
        return dict(self.agents[(session, number)])

    async def list(self, session: str) -> list[dict[str, Any]]:
        return [dict(a) for (s, _), a in sorted(self.agents.items()) if s == session]

    async def active_count(self, session: str) -> int:
        return sum(1 for (s, _), a in self.agents.items() if s == session and a["state"] == "pracuje")


class Environment:
    """To jest pełna aplikacja z bazą próbną, mockiem modelu i mockiem agentów, obsługiwana klientem testowym Starlette."""

    def __init__(self, scenario: str = "welcome", embedder: str = "hash", agents: bool = True, speech: Any = None,
                 **changes: Any) -> None:  # fmt: skip
        self.speech = speech
        self.database = TestDatabase(embedder=embedder, **changes)
        self.scenario = scenario
        self.agents = MockAgents() if agents else None
        self.gate: SwitchableGate | None = None
        self.client: TestClient | None = None
        self._live: Any = None
        self._live_task: Any = None
        self._live_client: httpx.Client | None = None

    def start(self, model_mode: str = "on") -> Environment:
        config = self.database.create()
        self.gate = SwitchableGate(config, self.scenario) if model_mode == "on" else None

        async def factory(cfg: Config):
            return await build_services(cfg, model_gate=self.gate, adapter_agents=self.agents, speech=self.speech)

        self.app = create_app(config, factory)
        self.client = TestClient(self.app)
        self.client.__enter__()
        return self

    @property
    def services(self):
        return self.app.state.services

    def in_loop(self, fn: Callable[..., Any], *args: Any) -> Any:
        """Wywołuje funkcję w wątku pętli zdarzeń aplikacji (centrum zdarzeń nie jest bezpieczne wątkowo)."""
        return self.client.portal.call(fn, *args)

    @property
    def live_client(self) -> httpx.Client:
        """Klient HTTP łączy się z prawdziwym serwerem uvicorn w pętli aplikacji.

        TestClient Starlette zwraca odpowiedź dopiero po zakończeniu aplikacji, więc nie czyta strumienia na żywo (SSE).
        Serwer działa w tej samej pętli co usługi aplikacji (pula bazy i centrum zdarzeń nie przechodzą między pętlami).
        """
        if self._live_client is None:
            self.serve()
        return self._live_client

    def serve(self, port: int = 0) -> str:
        """Metoda uruchamia prawdziwy serwer uvicorn na podanym porcie (0 oznacza wolny port) i zwraca jego adres.

        Stały port służy scenariuszom urządzeń: emulator widzi port serwera przekazany przez strefę maszyn jako 10.0.2.2:<port>.
        """
        if self._live_client is None:
            import uvicorn

            if port == 0:
                with socket.socket() as sock:
                    sock.bind((LOOPBACK_ADDRESS, 0))
                    port = sock.getsockname()[1]
            configuration = uvicorn.Config(self.app, host=LOOPBACK_ADDRESS, port=port, lifespan="off", log_config=None, access_log=False)
            self._live = uvicorn.Server(configuration)
            self._live_task = self.client.portal.start_task_soon(self._live.serve)
            self.wait(lambda: self._live.started, LIVE_START_LIMIT_S)
            self._live_client = httpx.Client(base_url=f"http://{LOOPBACK_ADDRESS}:{port}", timeout=None)
        return str(self._live_client.base_url).rstrip("/")

    def stop(self) -> None:
        if self._live_client is not None:
            self._live_client.close()
            self._live.should_exit = True
            self._live_task.result(LIVE_START_LIMIT_S)
            self._live_client = None
        if self.client is not None:
            self.client.__exit__(None, None, None)
        self.database.remove()

    # Poniższe testy dotyczą tematu: kody i urządzenia.

    def new_code(self, expires_in_s: int = 600, used: bool = False) -> str:
        code = auth.new_registration_code()
        self.database.sql(
            "INSERT INTO pairing_codes (code_hash, expires_at, used_at, created_by) VALUES ($1, $2, $3, 'admin:test')",
            auth.code_hash(code), datetime.now(UTC) + timedelta(seconds=expires_in_s), datetime.now(UTC) if used else None,
        )  # fmt: skip
        return code

    def device(self, kind: str = "android", name: str | None = None) -> Device:
        u = Device(self, kind, name or f"test-{kind}")
        answer = u.register(self.new_code())
        assert answer.status_code == 201, answer.text
        return u

    def revoke_like_console(self, device_id: str, by: str = "admin:test") -> None:
        """Odwołanie następuje przez osobny DeviceService z własną pulą i własnym centrum zdarzeń (jak konsola admin albo drugi proces)."""

        async def work() -> None:
            pool = await create_pool(self.database.config)
            try:
                await DeviceService(pool, self.database.config, EventHub()).revoke(device_id, by)
            finally:
                await pool.close()

        asyncio.run(work())

    def wait(self, condition: Callable[[], Any], limit_s: float = 15.0, step_s: float = 0.05) -> Any:
        end = time.monotonic() + limit_s
        while time.monotonic() < end:
            result = condition()
            if result:
                return result
            time.sleep(step_s)
        raise AssertionError("warunek nie został spełniony w czasie")


class Device:
    """Klient referencyjny: para kluczy Ed25519 i podpisywanie żądań."""

    def __init__(self, environment: Environment, kind: str, name: str) -> None:
        self.s = environment
        self.kind = kind
        self.name = name
        self.key = auth.DeviceKey()
        self.id: str | None = None

    def register(self, code: str, **overrides: Any):
        data = {"pairingCode": code, "deviceName": self.name, "deviceType": self.kind, "publicKey": self.key.public_b64}
        data.update(overrides)
        body = json.dumps(data, separators=(",", ":")).encode()
        headers = self.key.headers("POST", "/api/devices/registration", body, auth.REGISTRATION)
        answer = self.s.client.post(
            "/api/devices/registration", content=body, headers={**headers, "content-type": "application/json"}
        )
        if answer.status_code == 201:
            self.id = answer.json()["deviceId"]
        return answer

    def request(self, method: str, path: str, data: Any = None, *, body: bytes | None = None,
                time: int | None = None, nonce: str | None = None, device_id: str | None = None,
                sign_with_key: auth.DeviceKey | None = None):  # fmt: skip
        raw = body if body is not None else (b"" if data is None else json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode())
        key = sign_with_key or self.key
        headers = key.headers(method, path, raw, device_id or self.id or "", time, nonce)
        return self.s.client.request(method, path, content=raw, headers={**headers, "content-type": "application/json"})

    def get(self, path: str, **kw: Any):
        return self.request("GET", path, **kw)

    def post(self, path: str, data: Any = None, **kw: Any):
        return self.request("POST", path, data, **kw)

    def put(self, path: str, data: Any = None, **kw: Any):
        return self.request("PUT", path, data, **kw)

    def delete(self, path: str, **kw: Any):
        return self.request("DELETE", path, **kw)

    def confirmation(self, action: str, body: dict[str, Any], **overrides: Any) -> dict[str, Any]:
        """Funkcja zwraca pole `confirmation` działania krytycznego (podpis kluczem urządzenia nad akcją i skrótem ciała)."""
        return self.key.confirmation(self.id or "", action, body, **overrides)

    def hard_delete(self, entry: str, *, confirm: bool = True, **overrides: Any):
        """DELETE /api/memory/{id}?hard=1; kanoniczne ciało podpisu to {"id": <id>, "hard": true}."""
        body = {"confirmation": self.confirmation("memory.delete_hard", {"id": entry, "hard": True}, **overrides)} if confirm else None
        return self.delete(f"/api/memory/{entry}?hard=1", data=body)

    def answer_challenge(self, challenge: dict[str, Any], last_event_id: int | None = None, device_id: str | None = None,
                              key: auth.DeviceKey | None = None) -> dict[str, Any]:  # fmt: skip
        nonce = challenge["payload"]["nonce"]
        identifier = device_id or self.id
        payload: dict[str, Any] = {
            "deviceId": identifier,
            "signature": (key or self.key).sign(auth.challenge_text(nonce, identifier)),
        }
        if last_event_id is not None:
            payload["lastEventId"] = last_event_id
        return {"type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "payload": payload,
                "status": "ok", "timestamp": "2026-10-14T00:00:00.000Z"}  # fmt: skip

    def sse_in_background(self, path: str = "/api/events") -> StreamSse:
        """Otwiera strumień SSE w wątku tła (żywy strumień nie kończy żądania); `end` ustawia się, gdy rdzeń go zamknie."""
        return StreamSse(self, path)

    def open_ws(self, last_event_id: int | None = None):
        """Menedżer kontekstu: otwiera /ws, przechodzi wyzwanie i zwraca (gniazdo, koperta stream.ready)."""
        return _WsSession(self, last_event_id)


class StreamSse:
    """Klasa czyta żywy strumień SSE w wątku tła: linie, sygnał gotowości (stream.ready) i sygnał zakończenia strumienia."""

    def __init__(self, device: Device, path: str) -> None:
        self.lines: list[str] = []
        self.ready = threading.Event()
        self.end = threading.Event()
        self.error: Exception | None = None
        self._u, self._path = device, path
        self._thread = threading.Thread(target=self._read, daemon=True)
        self._thread.start()

    def _read(self) -> None:
        u = self._u
        try:
            headers = u.key.headers("GET", self._path, b"", u.id or "")
            with u.s.live_client.stream("GET", self._path, headers=headers) as answer:
                for line in answer.iter_lines():
                    self.lines.append(line)
                    if line == "event: stream.ready":
                        self.ready.set()
        except Exception as error:  # noqa: BLE001 - błąd odczytu wątku tła trafia do asercji testu
            self.error = error
        finally:
            self.ready.set()
            self.end.set()


class _WsSession:
    def __init__(self, device: Device, last_event_id: int | None) -> None:
        self.u = device
        self.last_event_id = last_event_id
        self._context = None
        self.ws = None

    def __enter__(self):
        self._context = self.u.s.client.websocket_connect("/ws")
        self.ws = self._context.__enter__()
        challenge = self.ws.receive_json()
        assert challenge["type"] == "auth.challenge", challenge
        self.ws.send_json(self.u.answer_challenge(challenge, self.last_event_id))
        ready = self.ws.receive_json()
        assert ready["type"] == "stream.ready", ready
        return self.ws, ready

    def __exit__(self, *exception: object) -> None:
        try:
            self._context.__exit__(*exception)
        except CancelledError:
            pass  # To jest wyścig zamknięcia gniazda po stronie rdzenia z wyjściem klienta testowego Starlette (rzadki, bez skutku).


def receive_until(ws, kind: str, limit: int = 60) -> list[dict[str, Any]]:
    """Odbiera koperty aż do wskazanego typu (włącznie) i zwraca wszystkie, które przyszły."""
    received = []
    for _ in range(limit):
        envelope = ws.receive_json()
        received.append(envelope)
        if envelope["type"] == kind:
            return received
    raise AssertionError(f"nie doczekano zdarzenia {kind}; odebrano: {[k['type'] for k in received]}")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
