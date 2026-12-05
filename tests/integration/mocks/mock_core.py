#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Atrapa rdzenia: minimalny serwer HTTP/WebSocket (tylko stdlib) z trasami, których używają klienty.

Trasy (jak w rdzeniu, decyzja „Kanał: WebSocket + SSE/HTTP”):
    GET  /api/health   → {"status":"ok","version":"<stała atrapy, niezależna od wersji kontraktu i wydania>","sha":"mock"}
    POST /pair          → rejestracja urządzenia (koperta device.register → device.registered)
    POST /v1/commands   → przyjęcie komendy (chat.message → 202 + status pending)
    GET  /v1/events     → strumień SSE: chat.chunk ×3 i chat.end
    GET  /v1/ws         → WebSocket: na chat.message odsyła chat.chunk ×3 i chat.end

Odpowiedzi są kopertami zgodnymi z contracts/schemas/contract.json. Uruchomienie ręczne:
    python mock_core.py --port 18491
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import struct
import threading
import uuid
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FRAGMENTY = ["Dzień ", "dobry, ", "Danaco Official."]
GUID_WS = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
ZLY_KOD = "ZLYKOD0000"


def znacznik() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def koperta(typ: str, sesja: str, payload: dict, status: str = "ok") -> dict:
    return {
        "type": typ,
        "id": str(uuid.uuid4()),
        "sessionId": sesja,
        "payload": payload,
        "status": status,
        "timestamp": znacznik(),
    }


def koperta_bledu(kod: str, opis: str, sesja: str = "mock") -> dict:
    return koperta("error", sesja, {"code": kod, "message": opis}, status="error")


def zdarzenia_odpowiedzi(sesja: str, rozmowa: str) -> list[dict]:
    wynik = [
        koperta("chat.chunk", sesja, {"conversationId": rozmowa, "index": i, "text": tekst})
        for i, tekst in enumerate(FRAGMENTY)
    ]
    wynik.append(
        koperta(
            "chat.end",
            sesja,
            {"conversationId": rozmowa, "reason": "complete", "chunks": len(FRAGMENTY)},
        )
    )
    return wynik


def ramka_tekstowa(tekst: str) -> bytes:
    dane = tekst.encode("utf-8")
    naglowek = bytearray([0x81])
    if len(dane) < 126:
        naglowek.append(len(dane))
    elif len(dane) < 65536:
        naglowek += bytes([126]) + struct.pack(">H", len(dane))
    else:
        naglowek += bytes([127]) + struct.pack(">Q", len(dane))
    return bytes(naglowek) + dane


class Obsluga(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "MockCore/0.1"

    def log_message(self, format: str, *args) -> None:  # sygnatura z biblioteki standardowej
        return  # cisza w testach

    # --- pomocnicze ---
    def _json(self, kod: int, obiekt: dict) -> None:
        tresc = json.dumps(obiekt, ensure_ascii=False).encode("utf-8")
        self.send_response(kod)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(tresc)))
        self.end_headers()
        self.wfile.write(tresc)

    def _tresc_json(self) -> dict | None:
        dlugosc = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(dlugosc) or b"{}")
        except json.JSONDecodeError:
            return None

    # --- trasy ---
    def do_GET(self) -> None:
        sciezka = self.path.split("?", 1)[0]
        if sciezka == "/api/health":
            self._json(200, {"status": "ok", "version": "0.2.0", "sha": "mock"})
        elif sciezka == "/v1/events":
            self._sse()
        elif sciezka == "/v1/ws":
            self._websocket()
        else:
            self._json(404, koperta_bledu("E_NOT_FOUND", "Nie znaleziono żądanego zasobu."))

    def do_POST(self) -> None:
        sciezka = self.path.split("?", 1)[0]
        dane = self._tresc_json()
        if dane is None:
            self._json(400, koperta_bledu("E_BAD_REQUEST", "Nieprawidłowe żądanie: zły format JSON."))
        elif sciezka == "/pair":
            self._rejestracja(dane)
        elif sciezka == "/v1/commands":
            self._komenda(dane)
        else:
            self._json(404, koperta_bledu("E_NOT_FOUND", "Nie znaleziono żądanego zasobu."))

    def _rejestracja(self, dane: dict) -> None:
        ladunek = dane.get("payload", dane)
        kod = ladunek.get("pairingCode")
        if not kod or kod == ZLY_KOD:
            self._json(
                403,
                koperta_bledu("E_PAIRING_CODE_INVALID", "Kod rejestracji jest nieprawidłowy lub został już użyty."),
            )
            return
        typ = ladunek.get("deviceType")
        poziom = "browser" if typ == "browser" else "full"
        self._json(
            200,
            koperta(
                "device.registered",
                dane.get("sessionId", "mock"),
                {"deviceId": str(uuid.uuid4()), "level": poziom, "contractVersion": "0.3.0"},
            ),
        )

    def _komenda(self, dane: dict) -> None:
        if dane.get("type") != "chat.message":
            self._json(400, koperta_bledu("E_BAD_REQUEST", "Nieprawidłowe żądanie: nieobsługiwany typ komendy."))
            return
        self._json(202, koperta("chat.message", dane.get("sessionId", "mock"), {}, status="pending"))

    def _sse(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        for zdarzenie in zdarzenia_odpowiedzi("mock", "mock-rozmowa"):
            wiersz = f"event: {zdarzenie['type']}\ndata: {json.dumps(zdarzenie, ensure_ascii=False)}\n\n"
            self.wfile.write(wiersz.encode("utf-8"))
            self.wfile.flush()
        self.close_connection = True

    def _websocket(self) -> None:
        klucz = self.headers.get("Sec-WebSocket-Key")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not klucz:
            self._json(400, koperta_bledu("E_BAD_REQUEST", "Nieprawidłowe żądanie: oczekiwano WebSocket."))
            return
        akceptacja = base64.b64encode(hashlib.sha1((klucz + GUID_WS).encode()).digest()).decode()
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", akceptacja)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        try:
            while True:
                opkod, tresc = self._czytaj_ramke()
                if opkod is None or opkod == 0x8:
                    self.wfile.write(b"\x88\x00")
                    return
                if opkod == 0x9:  # ping → pong
                    self.wfile.write(bytes([0x8A, len(tresc)]) + tresc)
                    continue
                if opkod != 0x1:
                    continue
                try:
                    wiadomosc = json.loads(tresc.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    self.wfile.write(ramka_tekstowa(json.dumps(koperta_bledu("E_BAD_REQUEST", "Nieprawidłowe żądanie: zły format JSON."))))
                    continue
                if wiadomosc.get("type") == "chat.message":
                    rozmowa = wiadomosc.get("payload", {}).get("conversationId", "mock-rozmowa")
                    for zdarzenie in zdarzenia_odpowiedzi(wiadomosc.get("sessionId", "mock"), rozmowa):
                        self.wfile.write(ramka_tekstowa(json.dumps(zdarzenie, ensure_ascii=False)))
                else:
                    self.wfile.write(ramka_tekstowa(json.dumps(koperta_bledu("E_BAD_REQUEST", "Nieprawidłowe żądanie: nieobsługiwany typ komendy."))))
                self.wfile.flush()
        except (ConnectionError, OSError):
            return

    def _czytaj_ramke(self) -> tuple[int | None, bytes]:
        naglowek = self.rfile.read(2)
        if len(naglowek) < 2:
            return None, b""
        opkod = naglowek[0] & 0x0F
        zamaskowana = naglowek[1] & 0x80
        dlugosc = naglowek[1] & 0x7F
        if dlugosc == 126:
            dlugosc = struct.unpack(">H", self.rfile.read(2))[0]
        elif dlugosc == 127:
            dlugosc = struct.unpack(">Q", self.rfile.read(8))[0]
        maska = self.rfile.read(4) if zamaskowana else b""
        tresc = bytearray(self.rfile.read(dlugosc))
        if maska:
            for i in range(len(tresc)):
                tresc[i] ^= maska[i % 4]
        return opkod, bytes(tresc)


class SerwerAtrapy:
    """Serwer w osobnym wątku; port 0 = system wybiera wolny port."""

    def __init__(self, host: str = "127.0.0.1", port: int = 0) -> None:
        self.serwer = ThreadingHTTPServer((host, port), Obsluga)
        self.serwer.daemon_threads = True
        self.watek = threading.Thread(target=self.serwer.serve_forever, daemon=True)

    @property
    def port(self) -> int:
        return self.serwer.server_address[1]

    def start(self) -> SerwerAtrapy:
        self.watek.start()
        return self

    def stop(self) -> None:
        self.serwer.shutdown()
        self.serwer.server_close()
        self.watek.join(timeout=5)


def main() -> int:
    parser = argparse.ArgumentParser(description="Atrapa rdzenia Danaco Too (HTTP/WS)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18491)
    argumenty = parser.parse_args()
    serwer = SerwerAtrapy(argumenty.host, argumenty.port)
    print(f"mock-core nasłuchuje na {argumenty.host}:{serwer.port}", flush=True)
    try:
        serwer.serwer.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
