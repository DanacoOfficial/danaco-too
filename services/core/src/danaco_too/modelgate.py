# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Brama modelu, wariant B (decyzja „Ścieżka dostępu do modelu”): proces Code CLI bez narzędzi w trybie strumienia JSON.

Rdzeń nie wywołuje API modelu bezpośrednio. Uruchamia proces miejsca `danaco-too/{voice,classifier,drafter}`
(pusta lista narzędzi w konfiguracji miejsca), przekazuje prompt na standardowe wejście i czyta strumień JSON
(jedno zdarzenie na wiersz) — ten sam format emituje mock tests/integration/mocks/mock_model.py.

Gwarancje egzekwowane tutaj, zależne od POCHODZENIA tury (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”):
- w turze bez polecenia właściciela (owner_initiated=False — klasyfikacja/streszczenie treści osób trzecich):
  zdarzenie inicjalizacji musi mieć pustą listę `tools` (inaczej ModelPolicyError), a każde `tool_use` jest
  odrzucane i zgłaszane — rdzeń niczego nie wykonuje na podstawie takiego wyjścia;
- w turze właściciela (owner_initiated=True): model ma narzędzia, a `tool_use` jest przekazywane jako zdarzenie
  kind="tool_use" do pętli wywołań narzędzi w conversation.py — rdzeń je wykonuje i zwraca wynik modelowi;
- stderr procesu nie jest czytany ani zapisywany (mógłby zawierać treść), a prompt nie trafia do dzienników.

Prawdziwa droga (rozwiązanie polecenia przez `danaco-code-cli command <miejsce>`, konto w grupie
`danaco-code-cli`, brama 127.0.0.1:18480) wymaga założonego konta — dowód z modelem w sesji z tokenem.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

from .config import Config
from .errors import ApiError
from .policy import sprawdz_zdarzenie_modelu

# Flagi trybu strumienia dopisywane do wiersza polecenia miejsca (wariant B).
FLAGI_STRUMIENIA = ["--print", "--output-format", "stream-json", "--include-partial-messages", "--verbose"]
SRODOWISKO_DOZWOLONE = ("PATH", "HOME", "USER", "LANG", "LC_ALL")
# Limit jednego wiersza strumienia JSON: domyślne 64 KiB asyncio kończyłoby długą turę (duży wiersz `assistant`/`result`).
LIMIT_WIERSZA_B = 16 * 1024 * 1024


class ModelPolicyError(Exception):
    """Proces modelu naruszył zasady (narzędzia dostępne w sesji) — wynik odrzucony, proces zakończony."""


class ModelUnavailable(Exception):
    """Proces modelu nie wystartował, przekroczył czas albo zakończył się błędem."""


@dataclass
class ModelEvent:
    kind: str  # init | delta | final | result | rejected | error | tool_use
    text: str = ""
    data: dict[str, Any] = field(default_factory=dict)


class ModelGate(Protocol):
    def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]: ...


class CodeCliModelGate:
    """Adapter procesu Code CLI. `command` statyczne (mock, testy) albo rozwiązywane z miejsca (produkcja)."""

    def __init__(self, konfiguracja: Config, command: list[str] | None = None) -> None:
        self.konfiguracja = konfiguracja
        self.command = command if command is not None else (konfiguracja.model_command or None)

    async def _rozwiaz_polecenie(self) -> tuple[list[str], dict[str, str]]:
        """Produkcja: `danaco-code-cli command <miejsce>` zwraca program, argumenty i zmienne środowiska."""
        srodowisko = {k: os.environ[k] for k in SRODOWISKO_DOZWOLONE if k in os.environ}
        if self.command:
            return list(self.command), srodowisko
        try:
            proces = await asyncio.create_subprocess_exec(
                self.konfiguracja.code_cli_program, "command", self.konfiguracja.model_place,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, env=srodowisko,
            )  # fmt: skip
            wyjscie, _ = await asyncio.wait_for(proces.communicate(), timeout=30)
            dane = json.loads(wyjscie)
            polecenie = [dane["program"], *dane["argumenty"], *FLAGI_STRUMIENIA]
            katalog_konfiguracji = os.path.join(self.konfiguracja.data_dir or os.environ.get("HOME", ""), ".claude")
            for klucz, wartosc in (dane.get("zmienne") or {}).items():
                if not str(wartosc).startswith("<"):
                    srodowisko[klucz] = str(wartosc)
                elif klucz == "CLAUDE_CONFIG_DIR":
                    # zamiennik „<katalog konfiguracji miejsca>”: katalog danych konta programu (ten sam co HOME jednostki)
                    srodowisko[klucz] = katalog_konfiguracji
            srodowisko.setdefault("CLAUDE_CONFIG_DIR", katalog_konfiguracji)
            # Brama Code CLI: silnik dostaje adres lokalny bramy i atrapę tokenu zamiast tokenu konta modelu.
            brama = _ustawienia_bramy()
            if brama:
                srodowisko["ANTHROPIC_BASE_URL"] = brama["adres"]
                srodowisko["CLAUDE_CODE_OAUTH_TOKEN"] = brama["atrapa"]
        except (OSError, TimeoutError, ValueError, KeyError) as blad:
            raise ModelUnavailable("nie udało się rozwiązać polecenia miejsca modelu") from blad
        return polecenie, srodowisko

    async def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]:
        polecenie, srodowisko = await self._rozwiaz_polecenie()
        if resume_session and not self.command:
            polecenie += ["--resume", resume_session]
        srodowisko["DANACO_TOO_CONVERSATION"] = conversation_id
        try:
            proces = await asyncio.create_subprocess_exec(
                *polecenie, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL, env=srodowisko, limit=LIMIT_WIERSZA_B,
            )  # fmt: skip
        except OSError as blad:
            raise ModelUnavailable("proces modelu nie wystartował") from blad
        assert proces.stdin is not None and proces.stdout is not None
        try:
            try:
                proces.stdin.write(prompt.encode("utf-8"))
                await proces.stdin.drain()
            except (BrokenPipeError, ConnectionResetError):
                pass  # proces mógł zakończyć się przed odczytem promptu — wynik oceni strumień wyjścia
            finally:
                with contextlib.suppress(Exception):
                    proces.stdin.close()
            widziano_wynik = False
            async with asyncio.timeout(self.konfiguracja.model_timeout_s):
                while True:
                    try:
                        linia = await proces.stdout.readline()
                    except (ValueError, asyncio.LimitOverrunError) as blad:  # wiersz dłuższy niż LIMIT_WIERSZA_B
                        raise ModelUnavailable("wiersz strumienia modelu przekracza dozwolony rozmiar") from blad
                    if not linia:
                        break
                    zdarzenie = _parsuj_linie(linia)
                    if zdarzenie is None:
                        continue
                    for wynik in _przetlumacz(zdarzenie, owner_initiated=owner_initiated):
                        if wynik.kind == "result":
                            widziano_wynik = True
                        yield wynik
            await proces.wait()
            if not widziano_wynik:
                raise ModelUnavailable("proces modelu zakończył się bez zdarzenia wyniku")
        except TimeoutError as blad:
            raise ModelUnavailable("przekroczono czas odpowiedzi modelu") from blad
        finally:
            if proces.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    proces.kill()
                with contextlib.suppress(Exception):
                    await proces.wait()


PLIK_BRAMY = "/danaco-nexus/danaco-services/danaco-api-gateway/config/brama.json"


def _ustawienia_bramy() -> dict[str, str] | None:
    """Adres i atrapa tokenu bramy API Code CLI z pliku konfiguracji bramy (zmienna DANACO_TOO_BRAMA_PLIK zastępuje domyślną ścieżkę); brak pliku albo brama wyłączona → None."""
    try:
        with open(os.environ.get("DANACO_TOO_BRAMA_PLIK", PLIK_BRAMY), encoding="utf-8") as plik:
            dane = json.load(plik)
    except (OSError, ValueError):
        return None
    if not isinstance(dane, dict) or not dane.get("wlaczona") or not dane.get("adres") or not dane.get("atrapa"):
        return None
    return {"adres": str(dane["adres"]), "atrapa": str(dane["atrapa"])}


def _parsuj_linie(linia: bytes) -> dict[str, Any] | None:
    try:
        zdarzenie = json.loads(linia)
    except ValueError:
        return None
    return zdarzenie if isinstance(zdarzenie, dict) else None


def _przetlumacz(zdarzenie: dict[str, Any], *, owner_initiated: bool = False) -> list[ModelEvent]:
    typ = zdarzenie.get("type")
    if typ == "system" and zdarzenie.get("subtype") == "init":
        narzedzia = zdarzenie.get("tools")
        if not owner_initiated and narzedzia != []:
            # tura bez polecenia właściciela: brak narzędzi jest wymagany; brak pola `tools` też jest naruszeniem
            raise ModelPolicyError("sesja modelu ma dostępne narzędzia (oczekiwano pustej listy)")
        return [ModelEvent("init", data={"tools": list(narzedzia or []), "session_id": zdarzenie.get("session_id"),
                                         "model": zdarzenie.get("model")})]  # fmt: skip
    kontrola = sprawdz_zdarzenie_modelu(zdarzenie, owner_initiated=owner_initiated)
    if not kontrola.ok:
        return [ModelEvent("rejected", data={"reason": kontrola.powod})]
    if typ == "stream_event":
        delta = (zdarzenie.get("event") or {}).get("delta") or {}
        if delta.get("type") == "text_delta" and isinstance(delta.get("text"), str):
            return [ModelEvent("delta", text=delta["text"])]
        return []
    if typ == "assistant":
        tresc = (zdarzenie.get("message") or {}).get("content") or []
        tekst = "".join(b.get("text", "") for b in tresc if isinstance(b, dict) and b.get("type") == "text")
        wyniki: list[ModelEvent] = [ModelEvent("final", text=tekst)] if tekst else []
        if owner_initiated:
            # w turze właściciela model wykonuje polecenia: wywołania narzędzi przekazujemy do pętli rdzenia
            for b in tresc:
                if isinstance(b, dict) and b.get("type") in {"tool_use", "server_tool_use"}:
                    wyniki.append(ModelEvent("tool_use", data={
                        "id": b.get("id"), "name": b.get("name"), "input": b.get("input") or {},
                    }))  # fmt: skip
        return wyniki
    if typ == "result":
        uzycie = zdarzenie.get("usage") or {}
        return [
            ModelEvent(
                "result", text=str(zdarzenie.get("result") or ""),
                data={
                    "is_error": bool(zdarzenie.get("is_error")), "session_id": zdarzenie.get("session_id"),
                    "api_error_status": zdarzenie.get("api_error_status"), "subtype": zdarzenie.get("subtype"),
                    "cost_usd": float(zdarzenie.get("total_cost_usd") or 0),
                    "input_tokens": int(uzycie.get("input_tokens") or 0),
                    "output_tokens": int(uzycie.get("output_tokens") or 0),
                    "cache_read_tokens": int(uzycie.get("cache_read_input_tokens") or 0),
                    "cache_write_tokens": int(uzycie.get("cache_creation_input_tokens") or 0),
                },
            )
        ]  # fmt: skip
    return []


def utworz_brame(konfiguracja: Config) -> ModelGate | None:
    if konfiguracja.model_mode == "cli":
        return CodeCliModelGate(konfiguracja)
    return None


def wymagaj_bramy(brama: ModelGate | None) -> ModelGate:
    if brama is None:
        raise ApiError("E_MODEL_UNAVAILABLE", "Asystent jest wyłączony na tym serwerze (model_mode=off).")
    return brama
