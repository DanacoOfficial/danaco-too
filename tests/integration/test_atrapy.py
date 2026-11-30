# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy atrap: mock-model (strumień JSON procesu) i mock-core (HTTP, SSE, WebSocket)."""

import base64
import json
import os
import socket
import struct
import subprocess
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from mocks.mock_core import SerwerAtrapy

KATALOG_ATRAP = Path(__file__).resolve().parent / "mocks"


def zadanie(url: str, metoda: str = "GET", dane: dict | None = None) -> tuple[int, dict]:
    tresc = json.dumps(dane).encode() if dane is not None else None
    zadanie_http = urllib.request.Request(url, data=tresc, method=metoda)
    zadanie_http.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(zadanie_http, timeout=5) as odpowiedz:
            return odpowiedz.status, json.loads(odpowiedz.read())
    except urllib.error.HTTPError as blad:
        with blad:
            return blad.code, json.loads(blad.read())


def ramka_klienta(tekst: str) -> bytes:
    dane = tekst.encode("utf-8")
    maska = os.urandom(4)
    zakodowane = bytes(b ^ maska[i % 4] for i, b in enumerate(dane))
    return bytes([0x81, 0x80 | len(dane)]) + maska + zakodowane if len(dane) < 126 else (
        bytes([0x81, 0x80 | 126]) + struct.pack(">H", len(dane)) + maska + zakodowane
    )


def czytaj_ramke_serwera(gniazdo: socket.socket) -> str:
    naglowek = gniazdo.recv(2, socket.MSG_WAITALL)
    dlugosc = naglowek[1] & 0x7F
    if dlugosc == 126:
        dlugosc = struct.unpack(">H", gniazdo.recv(2, socket.MSG_WAITALL))[0]
    return gniazdo.recv(dlugosc, socket.MSG_WAITALL).decode("utf-8")


class TestMockModel(unittest.TestCase):
    def _uruchom(self, scenariusz: str) -> list[dict]:
        wynik = subprocess.run(
            [sys.executable, str(KATALOG_ATRAP / "mock_model.py"), "--name", scenariusz],
            input="pytanie",
            capture_output=True,
            text=True,
            timeout=20,
            check=True,
        )
        return [json.loads(w) for w in wynik.stdout.splitlines()]

    def test_powitanie_to_strumien_json_bez_narzedzi(self) -> None:
        zdarzenia = self._uruchom("powitanie")
        self.assertEqual(zdarzenia[0]["type"], "system")
        self.assertEqual(zdarzenia[0]["tools"], [])
        self.assertEqual(zdarzenia[-1]["type"], "result")
        tekst = "".join(
            z["event"]["delta"]["text"] for z in zdarzenia if z["type"] == "stream_event"
        )
        self.assertEqual(tekst, zdarzenia[-1]["result"])

    def test_scenariusz_tool_use_delete(self) -> None:
        zdarzenia = self._uruchom("tool_use_delete")
        uzycia = [
            blok
            for z in zdarzenia
            if z["type"] == "assistant"
            for blok in z["message"]["content"]
            if blok["type"] == "tool_use"
        ]
        self.assertEqual([u["name"] for u in uzycia], ["delete"])

    def test_nieznany_scenariusz_konczy_sie_bledem(self) -> None:
        wynik = subprocess.run(
            [sys.executable, str(KATALOG_ATRAP / "mock_model.py"), "--name", "nie-ma"],
            input="",
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        self.assertNotEqual(wynik.returncode, 0)


class TestMockCore(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.serwer = SerwerAtrapy().start()
        cls.baza = f"http://127.0.0.1:{cls.serwer.port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.serwer.stop()

    def test_zdrowie(self) -> None:
        kod, dane = zadanie(f"{self.baza}/api/zdrowie")
        self.assertEqual((kod, dane["status"]), (200, "ok"))
        self.assertEqual(set(dane), {"status", "version", "sha"})

    def test_rejestracja_urzadzenia(self) -> None:
        kod, dane = zadanie(
            f"{self.baza}/pair",
            "POST",
            {"pairingCode": "ABCDE12345", "deviceName": "Telefon", "deviceType": "android", "publicKey": "a2V5"},
        )
        self.assertEqual(kod, 200)
        self.assertEqual(dane["type"], "device.registered")
        self.assertEqual(dane["payload"]["level"], "full")

    def test_rejestracja_zlym_kodem(self) -> None:
        kod, dane = zadanie(f"{self.baza}/pair", "POST", {"pairingCode": "ZLYKOD0000"})
        self.assertEqual(kod, 403)
        self.assertEqual(dane["payload"]["code"], "E_PAIRING_CODE_INVALID")
        self.assertEqual(dane["status"], "error")

    def test_komenda_chat_message(self) -> None:
        kod, dane = zadanie(
            f"{self.baza}/v1/commands",
            "POST",
            {"type": "chat.message", "id": "1", "sessionId": "s", "payload": {}, "status": "ok", "timestamp": "t"},
        )
        self.assertEqual((kod, dane["status"]), (202, "pending"))

    def test_strumien_sse(self) -> None:
        with urllib.request.urlopen(f"{self.baza}/v1/events", timeout=5) as odpowiedz:
            tresc = odpowiedz.read().decode("utf-8")
        typy = [w.split(": ", 1)[1] for w in tresc.splitlines() if w.startswith("event: ")]
        self.assertEqual(typy, ["chat.chunk", "chat.chunk", "chat.chunk", "chat.end"])

    def test_websocket_chat(self) -> None:
        with socket.create_connection(("127.0.0.1", self.serwer.port), timeout=5) as gniazdo:
            klucz = base64.b64encode(os.urandom(16)).decode()
            gniazdo.sendall(
                (
                    "GET /v1/ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\n"
                    f"Connection: Upgrade\r\nSec-WebSocket-Key: {klucz}\r\nSec-WebSocket-Version: 13\r\n\r\n"
                ).encode()
            )
            odpowiedz = b""
            while b"\r\n\r\n" not in odpowiedz:
                odpowiedz += gniazdo.recv(1)
            self.assertIn(b"101", odpowiedz.split(b"\r\n")[0])
            gniazdo.sendall(
                ramka_klienta(
                    json.dumps(
                        {"type": "chat.message", "id": "1", "sessionId": "s", "status": "ok",
                         "timestamp": "t", "payload": {"conversationId": "c", "text": "cześć"}}
                    )
                )
            )
            typy = [json.loads(czytaj_ramke_serwera(gniazdo))["type"] for _ in range(4)]
            self.assertEqual(typy, ["chat.chunk", "chat.chunk", "chat.chunk", "chat.end"])


if __name__ == "__main__":
    unittest.main()
