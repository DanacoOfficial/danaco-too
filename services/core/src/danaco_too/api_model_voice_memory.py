# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/api_model_voice_memory.py
# Responsibility:   Implements api_model_voice_memory.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Trasy modelu, głosu i pamięci: przerwanie odpowiedzi modelu, koszt, przegląd pamięci, lista agentów, głos (STT/TTS).

Osobny moduł (rozdzielone od `api.py`), żeby równoległe prace nad rozmowami i kalendarzem nie zmieniały tych samych
plików; trasy dołącza `api.routes()`. Każda trasa przechodzi ten sam dekorator `route` (podpis, zasady, audyt).
"""

from __future__ import annotations

import base64
from datetime import timedelta
from typing import Any

from pydantic import Field
from starlette.requests import Request
from starlette.routing import Route

from .api import Result, _int_from_query, body_json, route
from .constants import MEMORY_TEXT_MAX, VOICE_NAME_MAX
from .errors import ApiError
from .memory import COLUMNS, entry_description
from .memory_review import confirm_entry, entries_for_review
from .models import Device
from .schemas import _Task, parse
from .services import Services
from .voice import VoiceService


class VoiceSpeakIn(_Task):
    text: str = Field(min_length=1, max_length=MEMORY_TEXT_MAX)
    speakingRate: float = 1.0
    voice: str | None = Field(default=None, max_length=VOICE_NAME_MAX)


def _voice(s: Services) -> VoiceService:
    if s.voice is None:
        raise ApiError("E_VOICE_UNAVAILABLE", "Obsługa mowy jest wyłączona na tym serwerze (speech_mode=off).")
    return s.voice


@route("chat.cancel")
async def interrupt_answer(request: Request, s: Services, device: Device) -> Result:
    identifier = request.path_params["id"]
    await s.conversations.get(identifier)
    interrupted = s.conversations.cancel(identifier)
    return Result({"conversationId": identifier, "cancelled": interrupted},
                 params={"cancelled": interrupted}, conversation_id=identifier)  # fmt: skip


@route("usage.summary")
async def model_cost(request: Request, s: Services, device: Device) -> Result:
    days = max(1, min(_int_from_query(request, "days", 30), 366))
    w = await s.pool.fetchrow(
        "SELECT count(*) AS calls, coalesce(sum(input_tokens), 0) AS i, coalesce(sum(output_tokens), 0) AS o,"
        " coalesce(sum(cache_read_tokens), 0) AS cr, coalesce(sum(cache_write_tokens), 0) AS cw,"
        " coalesce(sum(cost_usd), 0)::float8 AS cost FROM model_usage WHERE created_at > now() - $1::interval",
        timedelta(days=days),
    )  # fmt: skip
    data = {
        "days": days, "calls": int(w["calls"]), "inputTokens": int(w["i"]), "outputTokens": int(w["o"]),
        "cacheReadTokens": int(w["cr"]), "cacheWriteTokens": int(w["cw"]), "costUsd": round(float(w["cost"]), 6),
    }  # fmt: skip
    return Result(data, params={"days": days, "calls": data["calls"]})


@route("memory.review_list")
async def review_list(request: Request, s: Services, device: Device) -> Result:
    lines = await entries_for_review(
        s.pool, s.config.retention_long_term_review_days, _int_from_query(request, "limit", 50)
    )
    return Result({"items": [entry_description(w) for w in lines], "mode": "review"}, params={"count": len(lines)})


@route("memory.review_confirm")
async def confirm_overview(request: Request, s: Services, device: Device) -> Result:
    line = await confirm_entry(s.pool, request.path_params["id"], COLUMNS)
    return Result(entry_description(line), params={"memoryId": str(line["id"])})


@route("agents.list")
async def agent_list(request: Request, s: Services, device: Device) -> Result:
    if s.agents is None:
        raise ApiError("E_AGENT_UNAVAILABLE", "Agenci w tle są wyłączeni na tym serwerze (agents_mode=off).")
    session = request.query_params.get("session") or s.config.agents_session
    agents: list[dict[str, Any]] = await s.agents.list(session)
    return Result({"items": agents}, params={"session": session, "count": len(agents)})


@route("voice.stt")
async def recognize_speech(request: Request, s: Services, device: Device) -> Result:
    voice = _voice(s)
    codec = request.query_params.get("codec", "OGG_OPUS").upper()
    frequency = _int_from_query(request, "frequency", 16000 if codec == "LINEAR16" else 48000)
    session = voice.stt(codec, frequency)
    async for chunk in request.stream():
        if chunk:
            session.feed(chunk)
    result = await session.finish()
    confidence = result.segments[0].confidence if result.segments else None
    data: dict[str, Any] = {"text": result.text, "language": result.language, "segments": len(result.segments)}
    if confidence is not None:
        data["confidence"] = confidence
    # w audycie: kodek, rozmiar i liczba znaków — nigdy treść nagrania ani transkrypcji
    return Result(data, params={"codec": codec, "rate": frequency, "audioBytes": result.audio_bytes,
                               "chars": len(result.text)})  # fmt: skip


@route("voice.tts")
async def synthesize_speech(request: Request, s: Services, device: Device) -> Result:
    voice = _voice(s)
    data = parse(VoiceSpeakIn, await body_json(request))
    synthesis = await voice.tts(data.text, data.speakingRate, data.voice)
    return Result(
        {"audio": base64.b64encode(synthesis.audio).decode("ascii"), "mimeType": synthesis.mime_type, "bytes": len(synthesis.audio)},
        params={"chars": len(data.text), "audioBytes": len(synthesis.audio)},
    )  # fmt: skip


def routes_model_voice_memory() -> list[Route]:
    return [
        Route("/api/conversations/{id}/cancel", interrupt_answer, methods=["POST"]),
        Route("/api/cost", model_cost, methods=["GET"]),
        Route("/api/memory/review", review_list, methods=["GET"]),
        Route("/api/memory/{id}/confirm", confirm_overview, methods=["POST"]),
        Route("/api/agents", agent_list, methods=["GET"]),
        Route("/api/voice/recognize", recognize_speech, methods=["POST"]),
        Route("/api/voice/synthesize", synthesize_speech, methods=["POST"]),
    ]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
