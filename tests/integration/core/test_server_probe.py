# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_server_probe.py
# Responsibility:   Implements test_server_probe.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Próbna instancja rdzenia na wolnym porcie lokalnym (uvicorn jako osobny proces) + mock procesu Code CLI.

Sprawdza to, co widzi Danaco Official: start z konfiguracji środowiska, /api/health, rejestrację kodem z konsoli admin,
podpisane żądania po prawdziwym HTTP, strumień SSE na żywo, dziennik techniczny bez treści i łagodne zakończenie (SIGTERM).
"""

import http.client
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import uuid

from danaco_too import auth
from helpers import MODEL_MOCK, ROOT, TestDatabase, require_db


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@require_db
class TestProbeInstance(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.database = TestDatabase()
        cls.config = cls.database.create()
        cls.port = free_port()
        cls.environment = {
            **{k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL") if k in os.environ},
            "PYTHONPATH": f"{ROOT / 'services/core/src'}:{ROOT / 'packages/python'}", "PYTHONDONTWRITEBYTECODE": "1",
            "DANACO_TOO_HOST": "127.0.0.1", "DANACO_TOO_PORT": str(cls.port), "DANACO_TOO_LOG_LEVEL": "INFO",
            "DANACO_TOO_PG_HOST": cls.config.pg_host, "DANACO_TOO_PG_PORT": str(cls.config.pg_port),
            "DANACO_TOO_PG_USER": cls.config.pg_user, "DANACO_TOO_PG_DATABASE": cls.database.name,
            "DANACO_TOO_EMBEDDER": "hash", "DANACO_TOO_SYNC_INTERVAL_S": "0",
            "DANACO_TOO_MODEL_MODE": "cli",
            "DANACO_TOO_MODEL_COMMAND": json.dumps([sys.executable, str(MODEL_MOCK), "--name", "stream_long"]),
        }  # fmt: skip
        # Wyjście serwera trafia do pliku tymczasowego, a nie do rury: nieczytana rura zapełniłaby bufor i zablokowała serwer (ustalenie „Nieczytany stdout=PIPE serwera”).
        cls.log = tempfile.TemporaryFile(mode="w+", encoding="utf-8")  # noqa: SIM115 - zamykany w tearDownClass
        cls.process = subprocess.Popen(
            [sys.executable, "-m", "danaco_too"], env=cls.environment, stdout=cls.log, stderr=subprocess.STDOUT
        )
        cls.address = f"http://127.0.0.1:{cls.port}"
        end = time.monotonic() + 30
        while time.monotonic() < end:
            if cls.process.poll() is not None:
                raise AssertionError("rdzeń zakończył się przy starcie: " + cls.server_output())
            try:
                with urllib.request.urlopen(f"{cls.address}/api/health", timeout=1):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise AssertionError("rdzeń nie odpowiada na /api/health")

    @classmethod
    def server_output(cls) -> str:
        """Dotychczasowe wyjście serwera (stdout i stderr) z pliku tymczasowego."""
        cls.log.flush()
        cls.log.seek(0)
        return cls.log.read()

    @classmethod
    def tearDownClass(cls) -> None:
        if cls.process.poll() is None:
            cls.process.send_signal(signal.SIGTERM)
            try:
                cls.process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                cls.process.kill()
        cls.log.close()
        cls.database.remove()

    # --- pomocnicze ------------------------------------------------------------------------------------------

    def request(self, key: auth.DeviceKey, device_id: str, method: str, path: str, data=None):
        body = b"" if data is None else json.dumps(data, separators=(",", ":")).encode()
        headers = key.headers(method, path, body, device_id)
        task = urllib.request.Request(f"{self.address}{path}", data=body or None, method=method,
                                         headers={**headers, "Content-Type": "application/json"})  # fmt: skip
        try:
            with urllib.request.urlopen(task, timeout=15) as answer:
                return answer.status, json.loads(answer.read() or b"{}")
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read() or b"{}")

    def register(self) -> tuple[auth.DeviceKey, str]:
        console = subprocess.run(
            [sys.executable, "-m", "danaco_too.admin", "pair"], env=self.environment, capture_output=True, text=True, timeout=60, check=False
        )
        self.assertEqual(console.returncode, 0, console.stderr)
        code = console.stdout.split("Kod rejestracji: ")[1].split()[0]
        key = auth.DeviceKey()
        data = {"pairingCode": code, "deviceName": "próbne", "deviceType": "windows", "publicKey": key.public_b64}
        status, answer = self.request(key, auth.REGISTRATION, "POST", "/api/devices/registration", data)
        self.assertEqual(status, 201, answer)
        return key, answer["deviceId"]

    # --- testy ------------------------------------------------------------------------------------------------

    def test_health_and_unknown_paths(self) -> None:
        with urllib.request.urlopen(f"{self.address}/api/health", timeout=5) as answer:
            data = json.loads(answer.read())
        self.assertEqual((data["status"], data["version"]), ("ok", "0.2.0"))
        with self.assertRaises(urllib.error.HTTPError) as context:
            urllib.request.urlopen(f"{self.address}/api/nie-ma", timeout=5)
        self.assertEqual(context.exception.code, 404)
        with self.assertRaises(urllib.error.HTTPError) as context:
            urllib.request.urlopen(f"{self.address}/api/conversations", timeout=5)  # bez podpisu
        self.assertEqual(context.exception.code, 401)

    def test_full_client_path_registration_message_live_sse_stream(self) -> None:
        key, device_id = self.register()
        status, conversation = self.request(key, device_id, "POST", "/api/conversations", {"title": "próba"})
        self.assertEqual(status, 201)
        conversation_id = conversation["conversationId"]

        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        connection.request("GET", "/api/events", headers=key.headers("GET", "/api/events", b"", device_id))
        answer = connection.getresponse()
        self.assertEqual(answer.status, 200)
        self.assertTrue(answer.getheader("Content-Type").startswith("text/event-stream"))

        def next_event() -> tuple[str, dict]:
            name, data = None, None
            while True:
                line = answer.readline().decode("utf-8").rstrip("\n")
                if line.startswith("event: "):
                    name = line[7:]
                elif line.startswith("data: "):
                    data = json.loads(line[6:])
                elif line == "" and name:
                    return name, data

        try:
            self.assertEqual(next_event()[0], "stream.ready")
            status, accepted = self.request(key, device_id, "POST", f"/api/conversations/{conversation_id}/messages",
                                            {"text": "SECRET-CONTENT-SERVER-TRIAL", "clientId": "p-1"})  # fmt: skip
            self.assertEqual(status, 202, accepted)
            fragments = []
            while True:
                name, envelope = next_event()
                if name == "chat.chunk":
                    fragments.append(envelope["payload"]["text"])
                if name == "chat.end":
                    break
            self.assertEqual("".join(fragments), "abcdefgh")
            self.assertGreaterEqual(len(fragments), 3)
        finally:
            connection.close()
        status, history = self.request(key, device_id, "GET", f"/api/conversations/{conversation_id}/messages")
        self.assertEqual([m["role"] for m in history["items"]], ["user", "assistant"])
        audit_count = self.database.sql("SELECT count(*) FROM audit_log WHERE conversation_id = $1", uuid.UUID(conversation_id), value=True)
        self.assertGreaterEqual(audit_count, 2)  # dowód z planu: ≥ 2 wpisy audytu na rozmowę

    def test_zzz_technical_log_contains_no_content_and_shutdown_is_graceful(self) -> None:
        """Ostatni test klasy (kolejność alfabetyczna): SIGTERM, czysty kod wyjścia, zwolniony port, dziennik JSON."""
        self.process.send_signal(signal.SIGTERM)
        code = self.process.wait(timeout=30)
        # uvicorn po łagodnym zamknięciu ponownie podnosi przechwycony sygnał, więc kod bywa 0 albo −SIGTERM;
        # systemd traktuje SIGTERM wysłany przez siebie jako zakończenie prawidłowe
        self.assertIn(code, (0, -signal.SIGTERM))
        output = self.server_output()
        self.assertIn("Application shutdown complete", output)  # wyłączenie aplikacji (zamknięcie puli bazy) wykonane
        self.assertNotIn("SECRET-CONTENT-SERVER-TRIAL", output)
        lines = [w for w in output.splitlines() if w.strip()]
        self.assertTrue(lines)
        for line in lines:
            if line.startswith("{"):
                json.loads(line)  # dziennik techniczny to JSON jeden obiekt na wiersz
        with socket.socket() as sock:
            sock.settimeout(1)
            self.assertNotEqual(sock.connect_ex(("127.0.0.1", self.port)), 0, "port nadal zajęty po zakończeniu")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
