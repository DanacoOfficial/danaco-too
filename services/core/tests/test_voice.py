# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_voice.py
# Responsibility:   Implements test_voice.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Głos: klucz z pliku, żądania REST Google (atrapa HTTP), okna PCM, brak wycieku klucza, atrapa mowy."""

import base64
import json
import tempfile
import unittest
from pathlib import Path

try:
    import httpx
    from danaco_too.config import load_config
    from danaco_too.errors import ApiError
    from danaco_too.voice import (
        FakeSpeech,
        GoogleSpeech,
        SttSession,
        VoiceService,
        create_voice,
        load_key,
    )

    MISSING = None
except ImportError as error:  # środowisko bez zależności rdzenia
    MISSING = error

PROBE_VALUE = "AIzaSy-key-trial-0123456789"


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestVoice(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.file = Path(self.directory.name) / "google-speech.json"
        self.file.write_text(json.dumps({"apiKey": PROBE_VALUE}), encoding="utf-8")
        self.file.chmod(0o600)
        self.configuration = load_config({"DANACO_TOO_GOOGLE_SPEECH_KEY_FILE": str(self.file), "DANACO_TOO_SPEECH_MODE": "google"})

    def test_key_from_json_and_text_and_errors_do_not_contain_key(self) -> None:
        self.assertEqual(load_key(str(self.file)), PROBE_VALUE)
        self.file.write_text(f"{PROBE_VALUE}\n", encoding="utf-8")
        self.assertEqual(load_key(str(self.file)), PROBE_VALUE)
        self.file.write_text(json.dumps({"other": "x"}), encoding="utf-8")
        with self.assertRaises(ApiError) as context:
            load_key(str(self.file))
        self.assertEqual(context.exception.code, "E_VOICE_UNAVAILABLE")
        with self.assertRaises(ApiError):
            load_key(str(Path(self.directory.name) / "nie-ma.json"))

    async def test_stt_sends_key_in_header_not_in_address(self) -> None:
        tasks: list[httpx.Request] = []

        def handler(task: httpx.Request) -> httpx.Response:
            tasks.append(task)
            return httpx.Response(200, json={"results": [{"alternatives": [{"transcript": " Dzień dobry ", "confidence": 0.91}]},
                                                         {"alternatives": [{"transcript": "wszystkim"}]}]})

        speech = GoogleSpeech(self.configuration, httpx.MockTransport(handler))
        session = SttSession(speech, self.configuration, "OGG_OPUS", 48000)
        session.feed(b"abc")
        session.feed(b"def")
        result = await session.finish()
        self.assertEqual(result.text, "Dzień dobry wszystkim")
        self.assertEqual(result.language, "pl-PL")
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0].headers["x-goog-api-key"], PROBE_VALUE)
        self.assertNotIn(PROBE_VALUE, str(tasks[0].url))
        body = json.loads(tasks[0].content)
        self.assertEqual(body["config"]["languageCode"], "pl-PL")
        self.assertEqual(body["config"]["encoding"], "OGG_OPUS")
        self.assertEqual(base64.b64decode(body["audio"]["content"]), b"abcdef")

    async def test_pcm_is_split_into_55_second_windows(self) -> None:
        speech = FakeSpeech("fragment")
        session = SttSession(speech, self.configuration, "LINEAR16", 16000)
        session.feed(b"\x00\x01" * (16000 * 120))  # 120 s mono
        result = await session.finish()
        self.assertEqual([w[0] for w in speech.calls], ["stt", "stt", "stt"])  # 55 + 55 + 10 s
        self.assertEqual(result.text, "fragment fragment fragment")

    async def test_codec_frequency_and_size_validation(self) -> None:
        speech = FakeSpeech()
        with self.assertRaises(ApiError):
            SttSession(speech, self.configuration, "MP3", 16000)
        with self.assertRaises(ApiError):
            SttSession(speech, self.configuration, "OGG_OPUS", 44100)
        configuration = load_config({"DANACO_TOO_SPEECH_MAX_AUDIO_BYTES": "10"})
        session = SttSession(speech, configuration, "OGG_OPUS", 48000)
        with self.assertRaises(ApiError):
            session.feed(b"x" * 11)
        with self.assertRaises(ApiError):
            await SttSession(speech, self.configuration, "OGG_OPUS", 48000).finish()  # brak danych

    async def test_tts_request_and_response(self) -> None:
        tasks: list[httpx.Request] = []

        def handler(task: httpx.Request) -> httpx.Response:
            tasks.append(task)
            return httpx.Response(200, json={"audioContent": base64.b64encode(b"OggS-sound").decode()})

        service = VoiceService(GoogleSpeech(self.configuration, httpx.MockTransport(handler)), self.configuration)
        synthesis = await service.tts("Dzień dobry", 1.1)
        self.assertEqual((synthesis.audio, synthesis.mime_type, synthesis.codec), (b"OggS-sound", "audio/ogg", "opus"))
        body = json.loads(tasks[0].content)
        self.assertEqual(body["audioConfig"]["audioEncoding"], "OGG_OPUS")
        self.assertEqual(body["voice"]["languageCode"], "pl-PL")
        self.assertNotIn("name", body["voice"])
        with self.assertRaises(ApiError):
            await service.tts("   ")
        with self.assertRaises(ApiError):
            await service.tts("x", 5.0)
        with self.assertRaises(ApiError):
            await service.tts("ą" * 3000)

    async def test_service_errors_do_not_reveal_key_or_content(self) -> None:
        for status, code in ((400, "E_BAD_REQUEST"), (403, "E_VOICE_UNAVAILABLE"), (500, "E_VOICE_UNAVAILABLE")):
            speech = GoogleSpeech(self.configuration, httpx.MockTransport(lambda z, s=status: httpx.Response(s, text=f"echo {PROBE_VALUE}")))
            with self.assertRaises(ApiError) as context:
                await speech.synthesize("tajny tekst", "pl-PL", "", 1.0)
            self.assertEqual(context.exception.code, code)
            self.assertNotIn(PROBE_VALUE, context.exception.message)
            self.assertNotIn("secret", context.exception.message)

        def dropped(task: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError(f"nie można połączyć z {task.url} klucz {PROBE_VALUE}")

        with self.assertRaises(ApiError) as context:
            await GoogleSpeech(self.configuration, httpx.MockTransport(dropped)).synthesize("x", "pl-PL", "", 1.0)
        self.assertNotIn(PROBE_VALUE, context.exception.message)
        self.assertNotIn("googleapis", context.exception.message)

    def test_modes_and_stub(self) -> None:
        self.assertIsInstance(create_voice(self.configuration), VoiceService)
        self.assertIsNone(create_voice(load_config({})))
        with self.assertRaises(ValueError):
            load_config({"DANACO_TOO_SPEECH_MODE": "other"})


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
