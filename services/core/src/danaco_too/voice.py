# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

dziennik = logging.getLogger("danaco_too.voice")

ADRES_STT = "https://speech.googleapis.com/v1/speech:recognize"
ADRES_TTS = "https://texttospeech.googleapis.com/v1/text:synthesize"
KODEKI_STT = ("LINEAR16", "OGG_OPUS", "WEBM_OPUS")
CZESTOTLIWOSCI_OPUS = (8000, 12000, 16000, 24000, 48000)
OKNO_PCM_S = 55
LIMIT_TEKSTU_TTS_B = 4800  # limit usługi: 5000 bajtów na żądanie
MIME_TTS = "audio/ogg"


@dataclass
class Segment:
    text: str
    confidence: float | None = None


@dataclass
class Transkrypcja:
    text: str
    language: str
    segments: list[Segment] = field(default_factory=list)
    audio_bytes: int = 0


@dataclass
class Synteza:
    audio: bytes
    mime_type: str = MIME_TTS
    codec: str = "opus"


class Mowa(Protocol):
    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]: ...

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes: ...


def wczytaj_klucz(sciezka: str) -> str:
    """Czyta klucz API z pliku; błąd nie zawiera ani klucza, ani zawartości pliku."""
    try:
        surowe = Path(sciezka).read_text(encoding="utf-8").strip()
    except OSError as blad:
        raise ApiError("E_VOICE_UNAVAILABLE", "Klucz usługi mowy nie jest dostępny.") from blad
    klucz = surowe
    if surowe.startswith("{"):
        try:
            dane = json.loads(surowe)
        except ValueError as blad:
            raise ApiError("E_VOICE_UNAVAILABLE", "Plik klucza usługi mowy ma nieprawidłowy format.") from blad
        klucz = next((str(dane[n]).strip() for n in ("apiKey", "api_key", "key") if dane.get(n)), "")
    if not klucz or any(c.isspace() for c in klucz):
        raise ApiError("E_VOICE_UNAVAILABLE", "Plik klucza usługi mowy nie zawiera klucza.")
    return klucz


class GoogleSpeech:
    """Klient REST Google: speech:recognize i text:synthesize. `transport` pozwala podstawić atrapę HTTP w testach."""

    def __init__(self, konfiguracja: Config, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.konfiguracja = konfiguracja
        self.transport = transport
        self._klucz: str | None = None

    def _naglowki(self) -> dict[str, str]:
        if self._klucz is None:
            self._klucz = wczytaj_klucz(self.konfiguracja.google_speech_key_file)
        return {"X-Goog-Api-Key": self._klucz, "Content-Type": "application/json"}

    async def _post(self, adres: str, cialo: dict[str, Any]) -> dict[str, Any]:
        naglowki = self._naglowki()
        try:
            async with httpx.AsyncClient(timeout=self.konfiguracja.speech_timeout_s, transport=self.transport) as klient:
                odpowiedz = await klient.post(adres, json=cialo, headers=naglowki)
        except httpx.HTTPError as blad:
            # klasa wyjątku bez treści (adres i nagłówki nie trafiają do komunikatu)
            raise ApiError("E_VOICE_UNAVAILABLE", f"Usługa mowy nie odpowiada ({type(blad).__name__}).") from None
        if odpowiedz.status_code == 400:
            raise ApiError("E_BAD_REQUEST", "Usługa mowy odrzuciła dane (format audio lub tekst).")
        if odpowiedz.status_code != 200:
            dziennik.warning("usługa mowy zwróciła błąd", extra={"status": odpowiedz.status_code})
            raise ApiError("E_VOICE_UNAVAILABLE", f"Usługa mowy zwróciła błąd {odpowiedz.status_code}.")
        try:
            dane = odpowiedz.json()
        except ValueError as blad:
            raise ApiError("E_VOICE_UNAVAILABLE", "Usługa mowy zwróciła nieprawidłową odpowiedź.") from blad
        return dane if isinstance(dane, dict) else {}

    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]:
        konfiguracja: dict[str, Any] = {
            "encoding": encoding, "sampleRateHertz": rate, "languageCode": language,
            "enableAutomaticPunctuation": True, "audioChannelCount": 1,
        }  # fmt: skip
        dane = await self._post(ADRES_STT, {"config": konfiguracja, "audio": {"content": base64.b64encode(audio).decode()}})
        segmenty = []
        for wynik in dane.get("results") or []:
            alternatywy = wynik.get("alternatives") or []
            if alternatywy and alternatywy[0].get("transcript"):
                pewnosc = alternatywy[0].get("confidence")
                segmenty.append(Segment(str(alternatywy[0]["transcript"]).strip(), float(pewnosc) if pewnosc is not None else None))
        return segmenty

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes:
        glos: dict[str, Any] = {"languageCode": language}
        if voice:
            glos["name"] = voice
        dane = await self._post(
            ADRES_TTS,
            {"input": {"text": text}, "voice": glos, "audioConfig": {"audioEncoding": "OGG_OPUS", "speakingRate": rate}},
        )
        try:
            return base64.b64decode(dane["audioContent"], validate=True)
        except (KeyError, ValueError, TypeError) as blad:
            raise ApiError("E_VOICE_UNAVAILABLE", "Usługa mowy nie zwróciła dźwięku.") from blad


class FakeSpeech:
    """Atrapa usługi mowy (testy, środowisko próbne): STT zwraca tekst skonfigurowany, TTS — ustalony strumień Ogg/Opus."""

    NAGLOWEK_OGG = b"OggS\x00\x02" + b"\x00" * 20 + b"OpusHead"

    def __init__(self, transkrypcja: str = "dzień dobry, to jest próba", blad: ApiError | None = None) -> None:
        self.transkrypcja = transkrypcja
        self.blad = blad
        self.wywolania: list[tuple[str, int]] = []

    async def recognize(self, audio: bytes, encoding: str, rate: int, language: str) -> list[Segment]:
        self.wywolania.append(("stt", len(audio)))
        if self.blad:
            raise self.blad
        return [Segment(self.transkrypcja, 0.93)] if audio else []

    async def synthesize(self, text: str, language: str, voice: str, rate: float) -> bytes:
        self.wywolania.append(("tts", len(text)))
        if self.blad:
            raise self.blad
        return self.NAGLOWEK_OGG + text.encode("utf-8")


class SttSession:
    """Zbiera strumień audio (kawałki), po `finish()` zwraca transkrypcję pl-PL."""

    def __init__(self, mowa: Mowa, konfiguracja: Config, encoding: str, rate: int, language: str | None = None) -> None:
        if encoding not in KODEKI_STT:
            raise ApiError("E_BAD_REQUEST", f"Nieobsługiwany kodek audio (dostępne: {', '.join(KODEKI_STT)}).")
        if not 8000 <= rate <= 48000 or (encoding != "LINEAR16" and rate not in CZESTOTLIWOSCI_OPUS):
            raise ApiError("E_BAD_REQUEST", "Nieobsługiwana częstotliwość próbkowania.")
        self.mowa = mowa
        self.konfiguracja = konfiguracja
        self.encoding = encoding
        self.rate = rate
        self.language = language or konfiguracja.stt_language
        self._kawalki: list[bytes] = []
        self._rozmiar = 0

    def feed(self, kawalek: bytes) -> None:
        self._rozmiar += len(kawalek)
        if self._rozmiar > self.konfiguracja.speech_max_audio_bytes:
            raise ApiError("E_BAD_REQUEST", "Nagranie jest zbyt duże.")
        self._kawalki.append(kawalek)

    async def finish(self) -> Transkrypcja:
        audio = b"".join(self._kawalki)
        if not audio:
            raise ApiError("E_BAD_REQUEST", "Brak danych audio.")
        if self.encoding == "LINEAR16":
            okno = self.rate * 2 * OKNO_PCM_S
            okno -= okno % 2
            fragmenty = [audio[i : i + okno] for i in range(0, len(audio), okno)]
        else:
            fragmenty = [audio]
        segmenty: list[Segment] = []
        for fragment in fragmenty:
            segmenty += await self.mowa.recognize(fragment, self.encoding, self.rate, self.language)
        return Transkrypcja(" ".join(s.text for s in segmenty).strip(), self.language, segmenty, len(audio))


class VoiceService:
    def __init__(self, mowa: Mowa, konfiguracja: Config) -> None:
        self.mowa = mowa
        self.konfiguracja = konfiguracja

    def stt(self, encoding: str, rate: int, language: str | None = None) -> SttSession:
        return SttSession(self.mowa, self.konfiguracja, encoding, rate, language)

    async def tts(self, text: str, speaking_rate: float = 1.0, voice: str | None = None) -> Synteza:
        tekst = text.strip()
        if not tekst or len(tekst.encode("utf-8")) > LIMIT_TEKSTU_TTS_B:
            raise ApiError("E_BAD_REQUEST", f"Tekst do syntezy musi mieć od 1 znaku do {LIMIT_TEKSTU_TTS_B} bajtów.")
        if not 0.25 <= speaking_rate <= 2.0:
            raise ApiError("E_BAD_REQUEST", "Tempo mowy musi mieścić się w zakresie 0,25–2,0.")
        audio = await self.mowa.synthesize(tekst, self.konfiguracja.stt_language, voice or self.konfiguracja.tts_voice, speaking_rate)
        return Synteza(audio)


def utworz_glos(konfiguracja: Config) -> VoiceService | None:
    if konfiguracja.speech_mode == "google":
        return VoiceService(GoogleSpeech(konfiguracja), konfiguracja)
    return None
