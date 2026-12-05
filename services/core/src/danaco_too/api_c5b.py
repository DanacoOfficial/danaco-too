# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Trasy modelu, głosu i pamięci: przerwanie odpowiedzi modelu, koszt, przegląd pamięci, lista agentów, głos (STT/TTS).

Osobny moduł (rozdzielone od `api.py`), żeby równoległe prace nad rozmowami i kalendarzem nie zmieniały tych samych
plików; trasy dołącza `api.trasy()`. Każda trasa przechodzi ten sam dekorator `trasa` (podpis, zasady, audyt).
"""

from __future__ import annotations

import base64
from datetime import timedelta
from typing import Any

from pydantic import Field
from starlette.requests import Request
from starlette.routing import Route

from .api import Wynik, _int_z_zapytania, cialo_json, trasa
from .errors import ApiError
from .memory import KOLUMNY, opis_wpisu
from .memory_review import potwierdz_wpis, wpisy_do_przegladu
from .models import Device
from .schemas import _Zadanie, parsuj
from .services import Services
from .voice import VoiceService


class VoiceSpeakIn(_Zadanie):
    text: str = Field(min_length=1, max_length=5000)
    speakingRate: float = 1.0
    voice: str | None = Field(default=None, max_length=80)


def _glos(s: Services) -> VoiceService:
    if s.voice is None:
        raise ApiError("E_VOICE_UNAVAILABLE", "Obsługa mowy jest wyłączona na tym serwerze (speech_mode=off).")
    return s.voice


@trasa("chat.cancel")
async def przerwij_odpowiedz(request: Request, s: Services, device: Device) -> Wynik:
    identyfikator = request.path_params["id"]
    await s.conversations.get(identyfikator)
    przerwano = s.conversations.cancel(identyfikator)
    return Wynik({"conversationId": identyfikator, "cancelled": przerwano},
                 params={"cancelled": przerwano}, conversation_id=identyfikator)  # fmt: skip


@trasa("usage.summary")
async def koszt_modelu(request: Request, s: Services, device: Device) -> Wynik:
    dni = max(1, min(_int_z_zapytania(request, "dni", 30), 366))
    w = await s.pool.fetchrow(
        "SELECT count(*) AS calls, coalesce(sum(input_tokens), 0) AS i, coalesce(sum(output_tokens), 0) AS o,"
        " coalesce(sum(cache_read_tokens), 0) AS cr, coalesce(sum(cache_write_tokens), 0) AS cw,"
        " coalesce(sum(cost_usd), 0)::float8 AS cost FROM model_usage WHERE created_at > now() - $1::interval",
        timedelta(days=dni),
    )  # fmt: skip
    dane = {
        "days": dni, "calls": int(w["calls"]), "inputTokens": int(w["i"]), "outputTokens": int(w["o"]),
        "cacheReadTokens": int(w["cr"]), "cacheWriteTokens": int(w["cw"]), "costUsd": round(float(w["cost"]), 6),
    }  # fmt: skip
    return Wynik(dane, params={"days": dni, "calls": dane["calls"]})


@trasa("memory.review_list")
async def lista_przegladu(request: Request, s: Services, device: Device) -> Wynik:
    wiersze = await wpisy_do_przegladu(
        s.pool, s.config.retention_long_term_review_days, _int_z_zapytania(request, "limit", 50)
    )
    return Wynik({"items": [opis_wpisu(w) for w in wiersze], "mode": "review"}, params={"count": len(wiersze)})


@trasa("memory.review_confirm")
async def potwierdz_przeglad(request: Request, s: Services, device: Device) -> Wynik:
    wiersz = await potwierdz_wpis(s.pool, request.path_params["id"], KOLUMNY)
    return Wynik(opis_wpisu(wiersz), params={"memoryId": str(wiersz["id"])})


@trasa("agents.list")
async def lista_agentow(request: Request, s: Services, device: Device) -> Wynik:
    if s.agents is None:
        raise ApiError("E_AGENT_UNAVAILABLE", "Agenci w tle są wyłączeni na tym serwerze (agents_mode=off).")
    sesja = request.query_params.get("session") or s.config.agents_session
    agenci: list[dict[str, Any]] = await s.agents.list(sesja)
    return Wynik({"items": agenci}, params={"session": sesja, "count": len(agenci)})


@trasa("voice.stt")
async def rozpoznaj_mowe(request: Request, s: Services, device: Device) -> Wynik:
    glos = _glos(s)
    kodek = request.query_params.get("codec", "OGG_OPUS").upper()
    czestotliwosc = _int_z_zapytania(request, "frequency", 16000 if kodek == "LINEAR16" else 48000)
    sesja = glos.stt(kodek, czestotliwosc)
    async for kawalek in request.stream():
        if kawalek:
            sesja.feed(kawalek)
    wynik = await sesja.finish()
    pewnosc = wynik.segments[0].confidence if wynik.segments else None
    dane: dict[str, Any] = {"text": wynik.text, "language": wynik.language, "segments": len(wynik.segments)}
    if pewnosc is not None:
        dane["confidence"] = pewnosc
    # w audycie: kodek, rozmiar i liczba znaków — nigdy treść nagrania ani transkrypcji
    return Wynik(dane, params={"codec": kodek, "rate": czestotliwosc, "audioBytes": wynik.audio_bytes,
                               "chars": len(wynik.text)})  # fmt: skip


@trasa("voice.tts")
async def syntezuj_mowe(request: Request, s: Services, device: Device) -> Wynik:
    glos = _glos(s)
    dane = parsuj(VoiceSpeakIn, await cialo_json(request))
    synteza = await glos.tts(dane.text, dane.speakingRate, dane.voice)
    return Wynik(
        {"audio": base64.b64encode(synteza.audio).decode("ascii"), "mimeType": synteza.mime_type, "bytes": len(synteza.audio)},
        params={"chars": len(dane.text), "audioBytes": len(synteza.audio)},
    )  # fmt: skip


def trasy_c5b() -> list[Route]:
    return [
        Route("/api/conversations/{id}/cancel", przerwij_odpowiedz, methods=["POST"]),
        Route("/api/cost", koszt_modelu, methods=["GET"]),
        Route("/api/memory/review", lista_przegladu, methods=["GET"]),
        Route("/api/memory/{id}/confirm", potwierdz_przeglad, methods=["POST"]),
        Route("/api/agents", lista_agentow, methods=["GET"]),
        Route("/api/voice/recognize", rozpoznaj_mowe, methods=["POST"]),
        Route("/api/voice/synthesize", syntezuj_mowe, methods=["POST"]),
    ]
