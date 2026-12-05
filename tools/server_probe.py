# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/server_probe.py
# Responsibility:   Implements server_probe.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Prawdziwy proces rdzenia (uvicorn) na bazie próbnej — wspólne narzędzie testów bezpieczeństwa i wydajności.

Wymaga klastra PostgreSQL z `tools/test-cluster.sh` (zmienne DANACO_TOO_TEST_PG_*) oraz zależności rdzenia
(+ `websockets` dla gniazda /ws w uvicorn). Proces ma własną bazę (tworzoną z migracjami i usuwaną po teście).

    with ProbeServer(model_scenario="welcome") as server:
        client = server.client()           # zarejestrowane urządzenie typu full, podpisuje żądania Ed25519
        answer = client.get("/api/status")
        print(server.rss_mb(), server.log())
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Self

import httpx
from config import (
    LOOPBACK_ADDRESS,
    PROBE_REQUEST_TIMEOUT_S,
    database_for_tests,
    loopback_url,
    system_environment,
)
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT / "tests" / "integration" / "core", ROOT / "services" / "core" / "src", ROOT / "packages" / "python"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from danaco_too import auth
from helpers import MODEL_MOCK, TestDatabase


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind((LOOPBACK_ADDRESS, 0))
        return int(sock.getsockname()[1])


class HttpClient:
    """Urządzenie referencyjne dla prawdziwego serwera: podpisuje żądania jak klienty."""

    def __init__(self, address: str, kind: str = "windows", name: str = "trial") -> None:
        self.address = address
        self.kind = kind
        self.name = name
        self.key = auth.DeviceKey()
        self.id: str | None = None
        self.http = httpx.Client(base_url=address, timeout=PROBE_REQUEST_TIMEOUT_S)

    def register(self, code: str) -> httpx.Response:
        data = {"pairingCode": code, "deviceName": self.name, "deviceType": self.kind, "publicKey": self.key.public_b64}
        body = json.dumps(data, separators=(",", ":")).encode()
        headers = self.key.headers("POST", "/api/devices/registration", body, auth.REGISTRATION)
        answer = self.http.post("/api/devices/registration", content=body,
                                   headers={**headers, "content-type": "application/json"})  # fmt: skip
        if answer.status_code == 201:
            self.id = answer.json()["deviceId"]
        return answer

    def private_key_hex(self) -> str:
        """Funkcja zwraca klucz prywatny urządzenia (32 bajty, hex) — do przekazania procesom nadawców obciążenia."""
        return self.key.privateKey.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption()).hex()

    def headers(self, method: str, target: str, body: bytes) -> dict[str, str]:
        return {**self.key.headers(method, target, body, self.id or ""), "content-type": "application/json"}

    def request(self, method: str, target: str, data: Any = None) -> httpx.Response:
        body = b"" if data is None else json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
        return self.http.request(method, target, content=body, headers=self.headers(method, target, body))

    def get(self, target: str) -> httpx.Response:
        return self.request("GET", target)

    def post(self, target: str, data: Any = None) -> httpx.Response:
        return self.request("POST", target, data)


class ProbeServer:
    def __init__(self, model_scenario: str | None = "welcome", log_level: str = "INFO", **configuration: Any) -> None:
        self.database = TestDatabase(**configuration)
        self.model_scenario = model_scenario
        self.log_level = log_level
        self.port = free_port()
        self.address = loopback_url(self.port)
        self.process: subprocess.Popen[bytes] | None = None
        self._log_file = Path(tempfile.mkdtemp(prefix="too-server-", dir=tempfile.gettempdir())) / "server.log"
        self.start_time_s = 0.0

    def __enter__(self) -> Self:
        self.database.create()
        host, port, user = database_for_tests()
        if not host:
            raise RuntimeError("brak klastra próbnego PostgreSQL (DANACO_TOO_TEST_PG_HOST; uruchom tools/test-cluster.sh)")
        environment = system_environment(("PATH", "HOME", "LANG", "TMPDIR"))
        environment.update({
            "DANACO_TOO_PG_HOST": host,
            "DANACO_TOO_PG_PORT": str(port),
            "DANACO_TOO_PG_USER": user,
            "DANACO_TOO_PG_DATABASE": self.database.name, "DANACO_TOO_PORT": str(self.port),
            "DANACO_TOO_LOG_LEVEL": self.log_level, "DANACO_TOO_SYNC_INTERVAL_S": "0", "DANACO_TOO_EMBEDDER": "hash",
            "PYTHONPATH": os.pathsep.join(str(p) for p in (ROOT / "services" / "core" / "src", ROOT / "packages" / "python")),
            "PYTHONDONTWRITEBYTECODE": "1",
        })  # fmt: skip
        if self.model_scenario:
            environment["DANACO_TOO_MODEL_MODE"] = "cli"
            environment["DANACO_TOO_MODEL_COMMAND"] = json.dumps([sys.executable, str(MODEL_MOCK), "--name", self.model_scenario])
        file = self._log_file.open("wb")
        start = time.monotonic()
        # Nosemgrep: dangerous-subprocess-use-audit -- stała lista argumentów (interpreter testowy), bez powłoki i bez danych zewnętrznych.
        self.process = subprocess.Popen([sys.executable, "-m", "danaco_too"], env=environment, stdout=file, stderr=subprocess.STDOUT)
        end = start + 40
        while time.monotonic() < end:
            if self.process.poll() is not None:
                raise RuntimeError(f"serwer próbny zakończył się kodem {self.process.returncode}:\n{self.log()[-2000:]}")
            try:
                if httpx.get(f"{self.address}/api/health", timeout=1).status_code == 200:
                    self.start_time_s = time.monotonic() - start
                    return self
            except httpx.HTTPError:
                time.sleep(0.05)
        raise RuntimeError("serwer próbny nie wystartował w 40 s")

    def __exit__(self, *exception: object) -> None:
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(10)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.database.remove()

    def client(self, kind: str = "windows", name: str = "trial") -> HttpClient:
        code = auth.new_registration_code()
        from datetime import UTC, datetime, timedelta

        self.database.sql("INSERT INTO pairing_codes (code_hash, expires_at, created_by) VALUES ($1, $2, 'admin:test')",
                      auth.code_hash(code), datetime.now(UTC) + timedelta(seconds=600))  # fmt: skip
        client = HttpClient(self.address, kind, name)
        answer = client.register(code)
        assert answer.status_code == 201, answer.text
        return client

    def log(self) -> str:
        return self._log_file.read_text(encoding="utf-8", errors="replace") if self._log_file.exists() else ""

    def rss_mb(self) -> float:
        """Funkcja zwraca rezydentną pamięć procesu rdzenia (VmRSS z /proc) w MB."""
        assert self.process is not None
        for line in Path(f"/proc/{self.process.pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) / 1024
        return 0.0

    def cpu_s(self) -> float:
        """Funkcja zwraca skumulowany czas procesora procesu rdzenia (utime + stime z /proc) w sekundach."""
        assert self.process is not None
        fields = Path(f"/proc/{self.process.pid}/stat").read_text().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")

    def peak_rss_mb(self) -> float:
        assert self.process is not None
        for line in Path(f"/proc/{self.process.pid}/status").read_text().splitlines():
            if line.startswith("VmHWM:"):
                return int(line.split()[1]) / 1024
        return 0.0

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
