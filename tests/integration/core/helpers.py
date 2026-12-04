# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wspólne narzędzia testów integracyjnych rdzenia: baza próbna, aplikacja z mockami, klient podpisujący żądania.

Klaster PostgreSQL 18 z pgvector uruchamia `tests/run-integration.sh core` (gniazdo w katalogu tymczasowym, bez TCP)
i przekazuje go zmiennymi DANACO_TOO_TEST_PG_HOST / _PORT / _USER. Bez klastra testy bazy są pomijane.
"""

from __future__ import annotations

import asyncio
import json
import os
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

KORZEN = Path(__file__).resolve().parents[3]
MOCK_MODELU = KORZEN / "tests" / "integration" / "mocks" / "mock_model.py"
HOST = os.environ.get("DANACO_TOO_TEST_PG_HOST", "")
PORT = int(os.environ.get("DANACO_TOO_TEST_PG_PORT", "5432"))
UZYTKOWNIK = os.environ.get("DANACO_TOO_TEST_PG_USER", "admin")
wymagaj_bazy = unittest.skipUnless(HOST, "brak klastra PostgreSQL (uruchom tests/run-integration.sh core)")

try:
    from danaco_too import auth, migrate
    from danaco_too.application import utworz_aplikacje
    from danaco_too.config import Config, wczytaj_konfiguracje
    from danaco_too.db import utworz_pule
    from danaco_too.devices import DeviceService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import CodeCliModelGate, ModelEvent
    from danaco_too.services import zbuduj_uslugi
    from starlette.testclient import TestClient
except ImportError as blad:  # środowisko bez zależności rdzenia
    raise unittest.SkipTest(f"brak zależności rdzenia: {blad}") from blad


def konfiguracja(baza: str, **zmiany: Any) -> Config:
    env = {
        "DANACO_TOO_PG_HOST": HOST, "DANACO_TOO_PG_PORT": str(PORT), "DANACO_TOO_PG_USER": UZYTKOWNIK,
        "DANACO_TOO_PG_DATABASE": baza, "DANACO_TOO_SYNC_INTERVAL_S": "0", "DANACO_TOO_LOG_LEVEL": "WARNING",
    }  # fmt: skip
    env.update({f"DANACO_TOO_{k.upper()}": str(v) for k, v in zmiany.items()})
    return wczytaj_konfiguracje(env)


async def _polacz_administracyjnie() -> asyncpg.Connection:
    return await asyncpg.connect(host=HOST, port=PORT, user=UZYTKOWNIK, database="postgres")


class BazaTestowa:
    """Osobna baza na klasę testów: tworzona z migracjami, usuwana po testach."""

    def __init__(self, **zmiany: Any) -> None:
        self.nazwa = "too_t_" + uuid.uuid4().hex[:10]
        self.zmiany = zmiany
        self.config = konfiguracja(self.nazwa, **zmiany)

    def utworz(self, migruj: bool = True) -> Config:
        async def praca() -> None:
            polaczenie = await _polacz_administracyjnie()
            try:
                await polaczenie.execute(f'CREATE DATABASE "{self.nazwa}"')
            finally:
                await polaczenie.close()
            if migruj:
                polaczenie = await asyncpg.connect(**self.config.pg_polaczenie())
                try:
                    await migrate.migruj_w_gore(polaczenie, self.config)
                finally:
                    await polaczenie.close()

        asyncio.run(praca())
        return self.config

    def usun(self) -> None:
        async def praca() -> None:
            polaczenie = await _polacz_administracyjnie()
            try:
                await polaczenie.execute(f'DROP DATABASE IF EXISTS "{self.nazwa}" WITH (FORCE)')
            finally:
                await polaczenie.close()

        asyncio.run(praca())

    def sql(self, zapytanie: str, *argumenty: Any, jeden: bool = False, wartosc: bool = False) -> Any:
        """Zapytanie jednorazowe (nowe połączenie i pętla zdarzeń) — do sprawdzeń stanu bazy w testach."""

        async def praca() -> Any:
            polaczenie = await asyncpg.connect(**self.config.pg_polaczenie())
            try:
                await polaczenie.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")
                if wartosc:
                    return await polaczenie.fetchval(zapytanie, *argumenty)
                wiersze = await polaczenie.fetch(zapytanie, *argumenty)
                if jeden:
                    return dict(wiersze[0]) if wiersze else None
                return [dict(w) for w in wiersze]
            finally:
                await polaczenie.close()

        return asyncio.run(praca())


class PrzelaczanaBrama:
    """Brama modelu na mocku procesu Code CLI; scenariusz można zmienić w trakcie testów."""

    def __init__(self, config: Config, scenariusz: str = "powitanie") -> None:
        self.config = config
        self.scenariusz = scenariusz
        self.prompty: list[str] = []

    def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False) -> AsyncIterator[ModelEvent]:
        self.prompty.append(prompt)
        wiersz = [sys.executable, str(MOCK_MODELU), "--name", self.scenariusz]
        return CodeCliModelGate(self.config, command=wiersz).run(
            conversation_id=conversation_id, prompt=prompt, resume_session=resume_session
        )


class MockAgentow:
    """Mock adaptera agentów w tle: zapisuje wywołania, kontroluje limit 8 w sesji."""

    def __init__(self) -> None:
        self.agenci: dict[tuple[str, int], dict[str, Any]] = {}
        self.wywolania: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    async def start(self, session: str, agent_type: str, task: str, *, description: str = "", model: str = "",
                    params: dict[str, Any] | None = None) -> dict[str, Any]:  # fmt: skip
        self.wywolania.append(("start", (session, agent_type), {"params": params, "model": model}))
        numer = len([k for k in self.agenci if k[0] == session]) + 1
        info = {"sessionId": session, "number": numer, "state": "pracuje", "agentType": agent_type, "costUsd": 0.0}
        self.agenci[(session, numer)] = info
        return dict(info)

    async def result(self, session: str, number: int) -> dict[str, Any]:
        return dict(self.agenci[(session, number)])

    async def message(self, session: str, number: int, text: str, sender: str = "Danaco Too") -> dict[str, Any]:
        self.wywolania.append(("message", (session, number), {"length": len(text)}))
        return dict(self.agenci[(session, number)])

    async def stop(self, session: str, number: int) -> dict[str, Any]:
        self.wywolania.append(("stop", (session, number), {}))
        self.agenci[(session, number)]["state"] = "zatrzymany"
        return dict(self.agenci[(session, number)])

    async def list(self, session: str) -> list[dict[str, Any]]:
        return [dict(a) for (s, _), a in sorted(self.agenci.items()) if s == session]

    async def active_count(self, session: str) -> int:
        return sum(1 for (s, _), a in self.agenci.items() if s == session and a["state"] == "pracuje")


class Srodowisko:
    """Pełna aplikacja z bazą próbną, mockiem modelu i mockiem agentów, obsługiwana klientem testowym Starlette."""

    def __init__(self, scenariusz: str = "powitanie", embedder: str = "hash", agenci: bool = True, mowa: Any = None,
                 **zmiany: Any) -> None:  # fmt: skip
        self.mowa = mowa
        self.baza = BazaTestowa(embedder=embedder, **zmiany)
        self.scenariusz = scenariusz
        self.agenci = MockAgentow() if agenci else None
        self.brama: PrzelaczanaBrama | None = None
        self.klient: TestClient | None = None

    def start(self, model_mode: str = "on") -> Srodowisko:
        config = self.baza.utworz()
        self.brama = PrzelaczanaBrama(config, self.scenariusz) if model_mode == "on" else None

        async def fabryka(cfg: Config):
            return await zbuduj_uslugi(cfg, brama_modelu=self.brama, adapter_agentow=self.agenci, mowa=self.mowa)

        self.app = utworz_aplikacje(config, fabryka)
        self.klient = TestClient(self.app)
        self.klient.__enter__()
        return self

    @property
    def uslugi(self):
        return self.app.state.services

    def w_petli(self, funkcja: Callable[..., Any], *argumenty: Any) -> Any:
        """Wywołuje funkcję w wątku pętli zdarzeń aplikacji (centrum zdarzeń nie jest bezpieczne wątkowo)."""
        return self.klient.portal.call(funkcja, *argumenty)

    def stop(self) -> None:
        if self.klient is not None:
            self.klient.__exit__(None, None, None)
        self.baza.usun()

    # --- kody i urządzenia -------------------------------------------------------------------------------------

    def nowy_kod(self, wygasa_za_s: int = 600, uzyty: bool = False) -> str:
        kod = auth.nowy_kod_rejestracji()
        self.baza.sql(
            "INSERT INTO pairing_codes (code_hash, expires_at, used_at, created_by) VALUES ($1, $2, $3, 'admin:test')",
            auth.skrot_kodu(kod), datetime.now(UTC) + timedelta(seconds=wygasa_za_s), datetime.now(UTC) if uzyty else None,
        )  # fmt: skip
        return kod

    def urzadzenie(self, typ: str = "android", nazwa: str | None = None) -> Urzadzenie:
        u = Urzadzenie(self, typ, nazwa or f"test-{typ}")
        odpowiedz = u.zarejestruj(self.nowy_kod())
        assert odpowiedz.status_code == 201, odpowiedz.text
        return u

    def odwolaj_jak_konsola(self, device_id: str, by: str = "admin:test") -> None:
        """Odwołanie przez osobny DeviceService z własną pulą i własnym centrum zdarzeń (jak konsola admin albo drugi proces)."""

        async def praca() -> None:
            pula = await utworz_pule(self.baza.config)
            try:
                await DeviceService(pula, self.baza.config, EventHub()).revoke(device_id, by)
            finally:
                await pula.close()

        asyncio.run(praca())

    def czekaj(self, warunek: Callable[[], Any], limit_s: float = 15.0, krok_s: float = 0.05) -> Any:
        koniec = time.monotonic() + limit_s
        while time.monotonic() < koniec:
            wynik = warunek()
            if wynik:
                return wynik
            time.sleep(krok_s)
        raise AssertionError("warunek nie został spełniony w czasie")


class Urzadzenie:
    """Klient referencyjny: para kluczy Ed25519 i podpisywanie żądań."""

    def __init__(self, srodowisko: Srodowisko, typ: str, nazwa: str) -> None:
        self.s = srodowisko
        self.typ = typ
        self.nazwa = nazwa
        self.klucz = auth.KluczUrzadzenia()
        self.id: str | None = None

    def zarejestruj(self, kod: str, **nadpisania: Any):
        dane = {"pairingCode": kod, "deviceName": self.nazwa, "deviceType": self.typ, "publicKey": self.klucz.publiczny_b64}
        dane.update(nadpisania)
        cialo = json.dumps(dane, separators=(",", ":")).encode()
        naglowki = self.klucz.naglowki("POST", "/api/urzadzenia/rejestracja", cialo, auth.REJESTRACJA)
        odpowiedz = self.s.klient.post(
            "/api/urzadzenia/rejestracja", content=cialo, headers={**naglowki, "content-type": "application/json"}
        )
        if odpowiedz.status_code == 201:
            self.id = odpowiedz.json()["deviceId"]
        return odpowiedz

    def zadanie(self, metoda: str, sciezka: str, dane: Any = None, *, cialo: bytes | None = None,
                czas: int | None = None, nonce: str | None = None, device_id: str | None = None,
                podpisz_kluczem: auth.KluczUrzadzenia | None = None):  # fmt: skip
        surowe = cialo if cialo is not None else (b"" if dane is None else json.dumps(dane, separators=(",", ":"), ensure_ascii=False).encode())
        klucz = podpisz_kluczem or self.klucz
        naglowki = klucz.naglowki(metoda, sciezka, surowe, device_id or self.id or "", czas, nonce)
        return self.s.klient.request(metoda, sciezka, content=surowe, headers={**naglowki, "content-type": "application/json"})

    def get(self, sciezka: str, **kw: Any):
        return self.zadanie("GET", sciezka, **kw)

    def post(self, sciezka: str, dane: Any = None, **kw: Any):
        return self.zadanie("POST", sciezka, dane, **kw)

    def put(self, sciezka: str, dane: Any = None, **kw: Any):
        return self.zadanie("PUT", sciezka, dane, **kw)

    def delete(self, sciezka: str, **kw: Any):
        return self.zadanie("DELETE", sciezka, **kw)

    def potwierdzenie(self, akcja: str, cialo: dict[str, Any], **nadpisania: Any) -> dict[str, Any]:
        """Pole `confirmation` działania krytycznego (podpis kluczem urządzenia nad akcją i skrótem ciała)."""
        return self.klucz.potwierdzenie(self.id or "", akcja, cialo, **nadpisania)

    def usun_twardo(self, wpis: str, *, potwierdz: bool = True, **nadpisania: Any):
        """DELETE /api/pamiec/{id}?twarde=1; kanoniczne ciało podpisu to {"id": <id>, "twarde": true}."""
        cialo = {"confirmation": self.potwierdzenie("memory.delete_hard", {"id": wpis, "twarde": True}, **nadpisania)} if potwierdz else None
        return self.delete(f"/api/pamiec/{wpis}?twarde=1", dane=cialo)

    def odpowiedz_na_wyzwanie(self, wyzwanie: dict[str, Any], last_event_id: int | None = None, device_id: str | None = None,
                              klucz: auth.KluczUrzadzenia | None = None) -> dict[str, Any]:  # fmt: skip
        nonce = wyzwanie["payload"]["nonce"]
        identyfikator = device_id or self.id
        ladunek: dict[str, Any] = {
            "deviceId": identyfikator,
            "signature": (klucz or self.klucz).podpisz(auth.tekst_wyzwania(nonce, identyfikator)),
        }
        if last_event_id is not None:
            ladunek["lastEventId"] = last_event_id
        return {"type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "payload": ladunek,
                "status": "ok", "timestamp": "2026-10-14T00:00:00.000Z"}  # fmt: skip

    def sse_w_tle(self, sciezka: str = "/api/zdarzenia") -> StrumienSse:
        """Otwiera strumień SSE w wątku tła (żywy strumień nie kończy żądania); `koniec` ustawia się, gdy rdzeń go zamknie."""
        return StrumienSse(self, sciezka)

    def otworz_ws(self, last_event_id: int | None = None):
        """Menedżer kontekstu: otwiera /ws, przechodzi wyzwanie i zwraca (gniazdo, koperta stream.ready)."""
        return _SesjaWs(self, last_event_id)


class StrumienSse:
    """Żywy strumień SSE czytany w wątku tła: linie, sygnał gotowości (stream.ready) i sygnał zakończenia strumienia."""

    def __init__(self, urzadzenie: Urzadzenie, sciezka: str) -> None:
        self.linie: list[str] = []
        self.gotowy = threading.Event()
        self.koniec = threading.Event()
        self.blad: Exception | None = None
        self._u, self._sciezka = urzadzenie, sciezka
        self._watek = threading.Thread(target=self._czytaj, daemon=True)
        self._watek.start()

    def _czytaj(self) -> None:
        u = self._u
        try:
            naglowki = u.klucz.naglowki("GET", self._sciezka, b"", u.id or "")
            with u.s.klient.stream("GET", self._sciezka, headers=naglowki) as odpowiedz:
                for linia in odpowiedz.iter_lines():
                    self.linie.append(linia)
                    if linia == "event: stream.ready":
                        self.gotowy.set()
        except Exception as blad:  # noqa: BLE001 - błąd odczytu wątku tła trafia do asercji testu
            self.blad = blad
        finally:
            self.gotowy.set()
            self.koniec.set()


class _SesjaWs:
    def __init__(self, urzadzenie: Urzadzenie, last_event_id: int | None) -> None:
        self.u = urzadzenie
        self.last_event_id = last_event_id
        self._kontekst = None
        self.ws = None

    def __enter__(self):
        self._kontekst = self.u.s.klient.websocket_connect("/ws")
        self.ws = self._kontekst.__enter__()
        wyzwanie = self.ws.receive_json()
        assert wyzwanie["type"] == "auth.challenge", wyzwanie
        self.ws.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie, self.last_event_id))
        gotowe = self.ws.receive_json()
        assert gotowe["type"] == "stream.ready", gotowe
        return self.ws, gotowe

    def __exit__(self, *wyjatek: object) -> None:
        try:
            self._kontekst.__exit__(*wyjatek)
        except CancelledError:
            pass  # wyścig zamknięcia gniazda po stronie rdzenia z wyjściem klienta testowego Starlette (rzadki, bez skutku)


def odbierz_do(ws, typ: str, limit: int = 60) -> list[dict[str, Any]]:
    """Odbiera koperty aż do wskazanego typu (włącznie) i zwraca wszystkie, które przyszły."""
    odebrane = []
    for _ in range(limit):
        koperta = ws.receive_json()
        odebrane.append(koperta)
        if koperta["type"] == typ:
            return odebrane
    raise AssertionError(f"nie doczekano zdarzenia {typ}; odebrano: {[k['type'] for k in odebrane]}")
