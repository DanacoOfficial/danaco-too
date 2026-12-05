# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/voice.py
# Responsibility:   Implements voice.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Głos (decyzja „Głos: STT/TTS Google Cloud przez rdzeń”): rozpoznawanie mowy (STT, pl-PL) i synteza mowy (TTS, Opus) przez REST API Google z kluczem API.

Klucz (decyzja o kluczu: istniejący klucz Google `api/google-api.key`) rdzeń czyta z pliku
`/etc/danaco/secrets/danaco-too/google-speech.json` (konfiguracja `google_speech_key_file`; plik 0600, właściciel
konto rdzenia). Dopuszczalne kształty: obiekt JSON z polem `apiKey` (też `api_key`, `key`) albo sam klucz w pliku
tekstowym. Klucz idzie wyłącznie w nagłówku `X-Goog-Api-Key` (nie w adresie), nie trafia do dzienników, błędów ani audytu;
komunikaty błędów zawierają tylko kod odpowiedzi usługi.

Rozpoznawanie: REST `speech:recognize` jest synchroniczne (do ok. 1 minuty nagrania i 10 MB), więc strumień audio
z klienta jest zbierany w `SttSession`; surowe PCM (`LINEAR16`) jest dzielone na okna po 55 s i rozpoznawane po kolei,
pozostałe kodeki (OGG_OPUS, WEBM_OPUS) muszą zmieścić się w jednym żądaniu. W testach działa `FakeSpeech` (bez sieci).
"""

from __future__ import annotations

import base64
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import httpx

from .config import Config
from .errors import ApiError

log = logging.getLogger("danaco_too.voice")

STT_ADDRESS = "https://speech.googleapis.com/v1/speech:recognize"
TTS_ADDRESS = "https://texttospeech.googleapis.com/v1/text:synthesize"
STT_CODECS = ("LINEAR16", "OGG_OPUS", "WEBM_OPUS")
FREQUENCIES_OPUS = (8000, 12000, 16000, 24000, 48000)
PCM_WINDOW_S = 55
TTS_TEXT_LIMIT_B = 4800  # limit usługi: 5000 bajtów na żądanie
MIME_TTS = "audio/ogg"


@dataclass
class Segment:
    text: str
    confidence: float | None = None


@dataclass
class Transcript:
    text: str
    language: str
    segments: list[Segment] = field(default_factory=list)
    audio_bytes: int = 0


@dataclass
class Synthesis:
    audio: bytes
    mime_type: str = MIME_TTS
    codec: str = "opus"


class Speech(Protocol):
    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]: ...

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes: ...


def load_key(path: str) -> str:
    """Czyta klucz API z pliku; błąd nie zawiera ani klucza, ani zawartości pliku."""
    try:
        raw = Path(path).read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ApiError("E_VOICE_UNAVAILABLE", "Klucz usługi mowy nie jest dostępny.") from error
    key = raw
    if raw.startswith("{"):
        try:
            data = json.loads(raw)
        except ValueError as error:
            raise ApiError("E_VOICE_UNAVAILABLE", "Plik klucza usługi mowy ma nieprawidłowy format.") from error
        key = next((str(data[n]).strip() for n in ("apiKey", "api_key", "key") if data.get(n)), "")
    if not key or any(c.isspace() for c in key):
        raise ApiError("E_VOICE_UNAVAILABLE", "Plik klucza usługi mowy nie zawiera klucza.")
    return key


class GoogleSpeech:
    """Klient REST Google: speech:recognize i text:synthesize. `transport` pozwala podstawić atrapę HTTP w testach."""

    def __init__(self, configuration: Config, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.configuration = configuration
        self.transport = transport
        self._key: str | None = None

    def _headers(self) -> dict[str, str]:
        if self._key is None:
            self._key = load_key(self.configuration.google_speech_key_file)
        return {"X-Goog-Api-Key": self._key, "Content-Type": "application/json"}

    async def _post(self, address: str, body: dict[str, Any]) -> dict[str, Any]:
        headers = self._headers()
        try:
            async with httpx.AsyncClient(timeout=self.configuration.speech_timeout_s, transport=self.transport) as client:
                answer = await client.post(address, json=body, headers=headers)
        except httpx.HTTPError as error:
            # klasa wyjątku bez treści (adres i nagłówki nie trafiają do komunikatu)
            raise ApiError("E_VOICE_UNAVAILABLE", f"Usługa mowy nie odpowiada ({type(error).__name__}).") from None
        if answer.status_code == 400:
            raise ApiError("E_BAD_REQUEST", "Usługa mowy odrzuciła dane (format audio lub tekst).")
        if answer.status_code != 200:
            log.warning("usługa mowy zwróciła błąd", extra={"status": answer.status_code})
            raise ApiError("E_VOICE_UNAVAILABLE", f"Usługa mowy zwróciła błąd {answer.status_code}.")
        try:
            data = answer.json()
        except ValueError as error:
            raise ApiError("E_VOICE_UNAVAILABLE", "Usługa mowy zwróciła nieprawidłową odpowiedź.") from error
        return data if isinstance(data, dict) else {}

    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]:
        configuration: dict[str, Any] = {
            "encoding": encoding, "sampleRateHertz": rate, "languageCode": language,
            "enableAutomaticPunctuation": True, "audioChannelCount": 1,
        }  # fmt: skip
        data = await self._post(STT_ADDRESS, {"config": configuration, "audio": {"content": base64.b64encode(audio).decode()}})
        segments = []
        for result in data.get("results") or []:
            alternatives = result.get("alternatives") or []
            if alternatives and alternatives[0].get("transcript"):
                confidence = alternatives[0].get("confidence")
                segments.append(Segment(str(alternatives[0]["transcript"]).strip(), float(confidence) if confidence is not None else None))
        return segments

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes:
        voice_config: dict[str, Any] = {"languageCode": language}
        if voice:
            voice_config["name"] = voice
        data = await self._post(
            TTS_ADDRESS,
            {"input": {"text": text}, "voice": voice_config, "audioConfig": {"audioEncoding": "OGG_OPUS", "speakingRate": rate}},
        )
        try:
            return base64.b64decode(data["audioContent"], validate=True)
        except (KeyError, ValueError, TypeError) as error:
            raise ApiError("E_VOICE_UNAVAILABLE", "Usługa mowy nie zwróciła dźwięku.") from error


class FakeSpeech:
    """Atrapa usługi mowy (testy, środowisko próbne): STT zwraca tekst skonfigurowany, TTS — ustalony strumień Ogg/Opus."""

    HEADER_OGG = b"OggS\x00\x02" + b"\x00" * 20 + b"OpusHead"

    def __init__(self, transcript: str = "dzień dobry, to jest próba", error: ApiError | None = None) -> None:
        self.transcript = transcript
        self.error = error
        self.calls: list[tuple[str, int]] = []

    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]:
        self.calls.append(("stt", len(audio)))
        if self.error:
            raise self.error
        return [Segment(self.transcript, 0.93)] if audio else []

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes:
        self.calls.append(("tts", len(text)))
        if self.error:
            raise self.error
        return self.HEADER_OGG + text.encode("utf-8")


class SttSession:
    """Zbiera strumień audio (kawałki), po `finish()` zwraca transkrypcję pl-PL."""

    def __init__(self, speech: Speech, configuration: Config, encoding: str, rate: int, language: str | None = None) -> None:
        if encoding not in STT_CODECS:
            raise ApiError("E_BAD_REQUEST", f"Nieobsługiwany kodek audio (dostępne: {', '.join(STT_CODECS)}).")
        if not 8000 <= rate <= 48000 or (encoding != "LINEAR16" and rate not in FREQUENCIES_OPUS):
            raise ApiError("E_BAD_REQUEST", "Nieobsługiwana częstotliwość próbkowania.")
        self.speech = speech
        self.configuration = configuration
        self.encoding = encoding
        self.rate = rate
        self.language = language or configuration.stt_language
        self._chunks: list[bytes] = []
        self._size = 0

    def feed(self, chunk: bytes) -> None:
        self._size += len(chunk)
        if self._size > self.configuration.speech_max_audio_bytes:
            raise ApiError("E_BAD_REQUEST", "Nagranie jest zbyt duże.")
        self._chunks.append(chunk)

    async def finish(self) -> Transcript:
        audio = b"".join(self._chunks)
        if not audio:
            raise ApiError("E_BAD_REQUEST", "Brak danych audio.")
        if self.encoding == "LINEAR16":
            window = self.rate * 2 * PCM_WINDOW_S
            window -= window % 2
            fragments = [audio[i : i + window] for i in range(0, len(audio), window)]
        else:
            fragments = [audio]
        segments: list[Segment] = []
        for fragment in fragments:
            segments += await self.speech.recognize(fragment, self.encoding, self.rate, self.language)
        return Transcript(" ".join(s.text for s in segments).strip(), self.language, segments, len(audio))


class VoiceService:
    def __init__(self, speech: Speech, configuration: Config) -> None:
        self.speech = speech
        self.configuration = configuration

    def stt(self, encoding: str, rate: int, language: str | None = None) -> SttSession:
        return SttSession(self.speech, self.configuration, encoding, rate, language)

    async def tts(self, text: str, speaking_rate: float = 1.0, voice: str | None = None) -> Synthesis:
        text = text.strip()
        if not text or len(text.encode("utf-8")) > TTS_TEXT_LIMIT_B:
            raise ApiError("E_BAD_REQUEST", f"Tekst do syntezy musi mieć od 1 znaku do {TTS_TEXT_LIMIT_B} bajtów.")
        if not 0.25 <= speaking_rate <= 2.0:
            raise ApiError("E_BAD_REQUEST", "Tempo mowy musi mieścić się w zakresie 0,25–2,0.")
        audio = await self.speech.synthesize(text, self.configuration.stt_language, voice or self.configuration.tts_voice, speaking_rate)
        return Synthesis(audio)


def create_voice(configuration: Config) -> VoiceService | None:
    if configuration.speech_mode == "google":
        return VoiceService(GoogleSpeech(configuration), configuration)
    return None

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
