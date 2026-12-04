# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Głos: klucz z pliku, żądania REST Google (atrapa HTTP), okna PCM, brak wycieku klucza, atrapa mowy."""

import base64
import json
import tempfile
import unittest
from pathlib import Path

try:
    import httpx
    from danaco_too.config import wczytaj_konfiguracje
    from danaco_too.errors import ApiError
    from danaco_too.voice import (
        FakeSpeech,
        GoogleSpeech,
        SttSession,
        VoiceService,
        utworz_glos,
        wczytaj_klucz,
    )

    BRAK = None
except ImportError as blad:  # środowisko bez zależności rdzenia
    BRAK = blad

KLUCZ = "AIzaSy-klucz-probny-0123456789"


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestGlos(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.katalog = tempfile.TemporaryDirectory()
        self.addCleanup(self.katalog.cleanup)
        self.plik = Path(self.katalog.name) / "google-speech.json"
        self.plik.write_text(json.dumps({"apiKey": KLUCZ}), encoding="utf-8")
        self.plik.chmod(0o600)
        self.konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_GOOGLE_SPEECH_KEY_FILE": str(self.plik), "DANACO_TOO_SPEECH_MODE": "google"})

    def test_klucz_z_json_i_z_tekstu_a_bledy_nie_zawieraja_klucza(self) -> None:
        self.assertEqual(wczytaj_klucz(str(self.plik)), KLUCZ)
        self.plik.write_text(f"{KLUCZ}\n", encoding="utf-8")
        self.assertEqual(wczytaj_klucz(str(self.plik)), KLUCZ)
        self.plik.write_text(json.dumps({"inne": "x"}), encoding="utf-8")
        with self.assertRaises(ApiError) as kontekst:
            wczytaj_klucz(str(self.plik))
        self.assertEqual(kontekst.exception.code, "E_VOICE_UNAVAILABLE")
        with self.assertRaises(ApiError):
            wczytaj_klucz(str(Path(self.katalog.name) / "nie-ma.json"))

    async def test_stt_wysyla_klucz_w_naglowku_a_nie_w_adresie(self) -> None:
        zadania: list[httpx.Request] = []

        def obsluga(zadanie: httpx.Request) -> httpx.Response:
            zadania.append(zadanie)
            return httpx.Response(200, json={"results": [{"alternatives": [{"transcript": " Dzień dobry ", "confidence": 0.91}]},
                                                         {"alternatives": [{"transcript": "wszystkim"}]}]})

        mowa = GoogleSpeech(self.konfiguracja, httpx.MockTransport(obsluga))
        sesja = SttSession(mowa, self.konfiguracja, "OGG_OPUS", 48000)
        sesja.feed(b"abc")
        sesja.feed(b"def")
        wynik = await sesja.finish()
        self.assertEqual(wynik.text, "Dzień dobry wszystkim")
        self.assertEqual(wynik.language, "pl-PL")
        self.assertEqual(len(zadania), 1)
        self.assertEqual(zadania[0].headers["x-goog-api-key"], KLUCZ)
        self.assertNotIn(KLUCZ, str(zadania[0].url))
        cialo = json.loads(zadania[0].content)
        self.assertEqual(cialo["config"]["languageCode"], "pl-PL")
        self.assertEqual(cialo["config"]["encoding"], "OGG_OPUS")
        self.assertEqual(base64.b64decode(cialo["audio"]["content"]), b"abcdef")

    async def test_pcm_jest_dzielony_na_okna_55_sekund(self) -> None:
        mowa = FakeSpeech("fragment")
        sesja = SttSession(mowa, self.konfiguracja, "LINEAR16", 16000)
        sesja.feed(b"\x00\x01" * (16000 * 120))  # 120 s mono
        wynik = await sesja.finish()
        self.assertEqual([w[0] for w in mowa.wywolania], ["stt", "stt", "stt"])  # 55 + 55 + 10 s
        self.assertEqual(wynik.text, "fragment fragment fragment")

    async def test_walidacja_kodeku_czestotliwosci_i_rozmiaru(self) -> None:
        mowa = FakeSpeech()
        with self.assertRaises(ApiError):
            SttSession(mowa, self.konfiguracja, "MP3", 16000)
        with self.assertRaises(ApiError):
            SttSession(mowa, self.konfiguracja, "OGG_OPUS", 44100)
        konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_SPEECH_MAX_AUDIO_BYTES": "10"})
        sesja = SttSession(mowa, konfiguracja, "OGG_OPUS", 48000)
        with self.assertRaises(ApiError):
            sesja.feed(b"x" * 11)
        with self.assertRaises(ApiError):
            await SttSession(mowa, self.konfiguracja, "OGG_OPUS", 48000).finish()  # brak danych

    async def test_tts_zadanie_i_odpowiedz(self) -> None:
        zadania: list[httpx.Request] = []

        def obsluga(zadanie: httpx.Request) -> httpx.Response:
            zadania.append(zadanie)
            return httpx.Response(200, json={"audioContent": base64.b64encode(b"OggS-dzwiek").decode()})

        usluga = VoiceService(GoogleSpeech(self.konfiguracja, httpx.MockTransport(obsluga)), self.konfiguracja)
        synteza = await usluga.tts("Dzień dobry", 1.1)
        self.assertEqual((synteza.audio, synteza.mime_type, synteza.codec), (b"OggS-dzwiek", "audio/ogg", "opus"))
        cialo = json.loads(zadania[0].content)
        self.assertEqual(cialo["audioConfig"]["audioEncoding"], "OGG_OPUS")
        self.assertEqual(cialo["voice"]["languageCode"], "pl-PL")
        self.assertNotIn("name", cialo["voice"])
        with self.assertRaises(ApiError):
            await usluga.tts("   ")
        with self.assertRaises(ApiError):
            await usluga.tts("x", 5.0)
        with self.assertRaises(ApiError):
            await usluga.tts("ą" * 3000)

    async def test_bledy_uslugi_nie_ujawniaja_klucza_ani_tresci(self) -> None:
        for status, kod in ((400, "E_BAD_REQUEST"), (403, "E_VOICE_UNAVAILABLE"), (500, "E_VOICE_UNAVAILABLE")):
            mowa = GoogleSpeech(self.konfiguracja, httpx.MockTransport(lambda z, s=status: httpx.Response(s, text=f"echo {KLUCZ}")))
            with self.assertRaises(ApiError) as kontekst:
                await mowa.synthesize("tajny tekst", "pl-PL", "", 1.0)
            self.assertEqual(kontekst.exception.code, kod)
            self.assertNotIn(KLUCZ, kontekst.exception.message)
            self.assertNotIn("tajny", kontekst.exception.message)

        def zerwane(zadanie: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError(f"nie można połączyć z {zadanie.url} klucz {KLUCZ}")

        with self.assertRaises(ApiError) as kontekst:
            await GoogleSpeech(self.konfiguracja, httpx.MockTransport(zerwane)).synthesize("x", "pl-PL", "", 1.0)
        self.assertNotIn(KLUCZ, kontekst.exception.message)
        self.assertNotIn("googleapis", kontekst.exception.message)

    def test_tryby_i_atrapa(self) -> None:
        self.assertIsInstance(utworz_glos(self.konfiguracja), VoiceService)
        self.assertIsNone(utworz_glos(wczytaj_konfiguracje({})))
        with self.assertRaises(ValueError):
            wczytaj_konfiguracje({"DANACO_TOO_SPEECH_MODE": "inny"})


if __name__ == "__main__":
    unittest.main()
