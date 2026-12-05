# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_model_voice_memory.py
# Responsibility:   Implements test_model_voice_memory.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Model, głos, pamięć i agenci: rozmowa end-to-end z zapisem w pamięci, przerwanie i koszt, przegląd pamięci (worker), głos, lista agentów."""

import asyncio
import base64
import time
import unittest
import uuid

import asyncpg
from danaco_too.config import load_config  # noqa: F401 - import sprawdza środowisko
from danaco_too.db import init_connections
from danaco_too.memory_review import TASK_KIND, schedule_review
from danaco_too.queue import JobQueue
from danaco_too.voice import FakeSpeech
from danaco_too.worker import Worker, default_handlers
from helpers import Environment, receive_until, require_db


def run_worker(s: Environment) -> int:
    """To jest osobny proces logiczny: własna pętla i pula, tak jak `python -m danaco_too.worker`."""

    # Upłynął czas do zaplanowanego uruchomienia (zadanie planuje się samo za dobę).
    s.database.sql("UPDATE jobs SET run_at = now() WHERE kind = $1 AND state = 'queued'", TASK_KIND)

    async def work() -> int:
        pool = await asyncpg.create_pool(min_size=1, max_size=2, init=init_connections, **s.database.config.pg_connection())
        try:
            await schedule_review(JobQueue(pool))
            return await Worker(pool, default_handlers(pool, s.database.config)).run_until_empty()
        finally:
            await pool.close()

    return asyncio.run(work())


def audit_actions(s: Environment) -> list[str]:
    return [w["action"] for w in s.database.sql("SELECT action FROM audit_log ORDER BY id")]


@require_db
class TestConversationMemoryCost(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(embedder="hash", heartbeat_s=1).start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def conversation(self) -> str:
        return self.u.post("/api/conversations", {"title": "Rozmowa próbna"}).json()["conversationId"]

    def test_message_model_stream_memory_write_and_cost(self) -> None:
        self.s.gate.scenario = "stream_long"
        conversation = self.conversation()
        with self.u.open_ws() as (ws, _ready):
            accepted = self.u.post(f"/api/conversations/{conversation}/messages", {"text": "Kiedy płatność za faktury?", "clientId": "model-1"})
            self.assertEqual(accepted.status_code, 202, accepted.text)
            envelopes = receive_until(ws, "chat.end")
        fragments = [k["payload"]["text"] for k in envelopes if k["type"] == "chat.chunk"]
        self.assertEqual("".join(fragments), "abcdefgh")
        self.assertGreaterEqual(len(fragments), 8)
        self.assertEqual(envelopes[-1]["payload"]["reason"], "complete")
        # Zapis w pamięci tworzy wpis krótkotrwały z osadzeniem, odnajdywany wyszukiwaniem semantycznym.
        entry = self.s.wait(lambda: self.s.database.sql(
            "SELECT * FROM memory_items WHERE conversation_id = $1", uuid.UUID(conversation), one=True))  # fmt: skip
        self.assertEqual((entry["kind"], entry["source"], entry["embedding_model"]), ("short_term", "conversation", "hash"))
        self.assertIn("Kiedy płatność za faktury?", entry["content"])
        result = self.u.get("/api/memory/search?q=p%C5%82atno%C5%9B%C4%87%20Invoices&maxDistance=1.5").json()
        self.assertEqual(result["mode"], "semantic")
        self.assertIn(str(entry["id"]), [w["id"] for w in result["items"]])
        # Koszt pochodzi z usage.
        cost = self.u.get("/api/cost?days=1").json()
        self.assertGreaterEqual(cost["calls"], 1)
        self.assertGreaterEqual(cost["inputTokens"], 20)
        self.assertGreaterEqual(cost["cacheReadTokens"], 5)
        self.assertGreaterEqual(cost["costUsd"], 0.0123)
        actions = audit_actions(self.s)
        for expected in ("chat.message", "model.call", "memory.capture", "usage.summary", "memory.search"):
            self.assertIn(expected, actions)

    def test_interrupting_ongoing_answer_ends_stream_and_process(self) -> None:
        self.s.gate.scenario = "suspended"  # Po inicjalizacji proces czeka 5 s.
        conversation = self.conversation()
        with self.u.open_ws() as (ws, _ready):
            before = len(self.s.gate.prompts)
            self.assertEqual(self.u.post(f"/api/conversations/{conversation}/messages", {"text": "długie pytanie"}).status_code, 202)
            self.s.wait(lambda: len(self.s.gate.prompts) > before)
            time.sleep(0.7)  # Proces modelu zdążył wystartować i czeka na wynik.
            answer = self.s.wait(lambda: self._interrupt(conversation), limit_s=10)
            self.assertTrue(answer["cancelled"])
            end = receive_until(ws, "chat.end")[-1]
        self.assertEqual(end["payload"]["reason"], "interrupted")
        status = self.s.wait(lambda: self.s.database.sql(
            "SELECT status FROM messages WHERE conversation_id = $1 AND role = 'assistant'", uuid.UUID(conversation), value=True))  # fmt: skip
        self.assertEqual(status, "interrupted")
        audit = self.s.database.sql(
            "SELECT result FROM audit_log WHERE action = 'model.call' AND conversation_id = $1", uuid.UUID(conversation), one=True)  # fmt: skip
        self.assertEqual(audit["result"], "interrupted")
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE conversation_id = $1", uuid.UUID(conversation), value=True), 0)
        # Ponowne przerwanie nic nie robi, a po przerwaniu rozmowa przyjmuje następną wiadomość.
        self.assertFalse(self.u.post(f"/api/conversations/{conversation}/cancel").json()["cancelled"])
        self.s.gate.scenario = "welcome"
        self.assertEqual(self.u.post(f"/api/conversations/{conversation}/messages", {"text": "jeszcze raz"}).status_code, 202)
        self.s.wait(lambda: self.s.database.sql(
            "SELECT 1 FROM messages WHERE conversation_id = $1 AND status = 'complete' AND role = 'assistant'", uuid.UUID(conversation), value=True))  # fmt: skip

    def _interrupt(self, conversation: str):
        answer = self.u.post(f"/api/conversations/{conversation}/cancel")
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json() if answer.json()["cancelled"] else None

    def test_interrupting_unknown_conversation_and_answer_time(self) -> None:
        self.assertEqual(self.u.post(f"/api/conversations/{uuid.uuid4()}/cancel").status_code, 404)
        self.assertEqual(self.u.get("/api/cost?days=x").status_code, 400)


@require_db
class TestOverviewMemory(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(embedder="hash").start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def save(self, text: str, kind: str = "long_term") -> str:
        answer = self.u.post("/api/memory", {"kind": kind, "text": text, "source": "test"})
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()["id"]

    def test_review_every_90_days_notification_confirmation_and_rescheduling(self) -> None:
        old = self.save("Stały klient prosi o fakturę zbiorczą")
        old2 = self.save("Biuro zamknięte w pierwszy piątek miesiąca")
        fresh = self.save("Nowy numer telefonu księgowej")
        short = self.save("Notatka krótkotrwała", kind="short_term")
        self.s.database.sql("UPDATE memory_items SET updated_at = now() - interval '100 days' WHERE id = ANY($1::uuid[])",
                        [uuid.UUID(old), uuid.UUID(old2), uuid.UUID(short)])  # fmt: skip
        overview = self.u.get("/api/memory/review").json()
        self.assertEqual(sorted(w["id"] for w in overview["items"]), sorted([old, old2]))  # Wynik obejmuje tylko wpisy długoterminowe i stare.
        self.assertNotIn(fresh, [w["id"] for w in overview["items"]])

        with self.u.open_ws() as (ws, _ready):
            self.s.in_loop(self.s.services.listener.ready.wait)
            self.assertEqual(run_worker(self.s), 1)
            notification = receive_until(ws, "notify.created")[-1]["payload"]
        self.assertEqual(notification["kind"], "memory")
        self.assertEqual(notification["title"], "Pamięć do przeglądu: 2")
        self.assertEqual(audit_actions(self.s).count("memory.review"), 1)
        # Zadanie zaplanowało następne uruchomienie za dobę, a kolejny przebieg w okresie 90 dni nie powiadamia ponownie.
        next_item = self.s.database.sql("SELECT state, delay_s, payload FROM jobs WHERE kind = $1 AND state = 'queued'", TASK_KIND, one=True)
        self.assertEqual((next_item["state"], next_item["delay_s"]), ("queued", 86400))
        self.assertIn(next_item["payload"]["slot"], (0, 1))  # Klucze naprzemienne: działające zadanie nie blokuje następnego.
        executed_at = run_worker(self.s)
        self.assertEqual(executed_at, 1, self.s.database.sql("SELECT id, kind, state, run_at, now() AS teraz, last_error FROM jobs"))
        self.assertEqual(audit_actions(self.s).count("memory.review"), 1)

        # Potwierdzenie odnawia termin; wpis krótkotrwały i nieznany nie podlegają potwierdzeniu.
        confirmed = self.u.post(f"/api/memory/{old}/confirm")
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        self.assertEqual(confirmed.json()["id"], old)
        self.assertEqual([w["id"] for w in self.u.get("/api/memory/review").json()["items"]], [old2])
        self.assertEqual(self.u.post(f"/api/memory/{short}/confirm").status_code, 404)
        self.assertEqual(self.u.post(f"/api/memory/{uuid.uuid4()}/confirm").status_code, 404)
        self.assertEqual(self.u.post("/api/memory/nie-uuid/confirm").status_code, 404)
        # Usunięcie wpisu zdejmuje go z przeglądu (zwykła trasa pamięci).
        self.assertEqual(self.u.delete(f"/api/memory/{old2}").status_code, 200)
        self.assertEqual(self.u.get("/api/memory/review").json()["items"], [])
        self.assertIsNone(self.s.database.sql("SELECT audit_log_verify()", value=True))

    def test_without_review_entries_there_is_no_notification(self) -> None:
        self.save("Świeży wpis długoterminowy")
        before = audit_actions(self.s).count("memory.review")
        run_worker(self.s)
        self.assertEqual(audit_actions(self.s).count("memory.review"), before)


@require_db
class TestVoiceAndAgents(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.speech = FakeSpeech("Poproszę fakturę dla klienta")
        cls.s = Environment(embedder="hash", speech=cls.speech).start()
        cls.u = cls.s.device()
        cls.disabled = Environment(embedder="hash", agents=False).start()
        cls.u_disabled = cls.disabled.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls.disabled.stop()

    def test_stt_audio_stream_to_text_without_content_in_audit(self) -> None:
        audio = b"OggS" + bytes(range(200)) * 5
        answer = self.u.post("/api/voice/recognize?codec=OGG_OPUS&frequency=48000", body=audio)
        self.assertEqual(answer.status_code, 200, answer.text)
        data = answer.json()
        self.assertEqual((data["text"], data["language"], data["segments"]), ("Poproszę fakturę dla klienta", "pl-PL", 1))
        self.assertEqual(self.speech.calls[-1], ("stt", len(audio)))
        entry = self.s.database.sql("SELECT params_redacted::text AS p FROM audit_log WHERE action = 'voice.stt'", one=True)
        self.assertIn(str(len(audio)), entry["p"])
        self.assertNotIn("faktur", entry["p"])

    def test_stt_validation(self) -> None:
        self.assertEqual(self.u.post("/api/voice/recognize?codec=MP3", body=b"x").status_code, 400)
        self.assertEqual(self.u.post("/api/voice/recognize?codec=OGG_OPUS&frequency=44100", body=b"x").status_code, 400)
        self.assertEqual(self.u.post("/api/voice/recognize", body=b"").status_code, 400)

    def test_tts_returns_opus_in_base64_and_audit_without_text(self) -> None:
        answer = self.u.post("/api/voice/synthesize", {"text": "Dzień dobry, Danaco Official.", "speakingRate": 1.2})
        self.assertEqual(answer.status_code, 200, answer.text)
        data = answer.json()
        audio = base64.b64decode(data["audio"])
        self.assertTrue(audio.startswith(b"OggS"))
        self.assertEqual((data["mimeType"], data["bytes"]), ("audio/ogg", len(audio)))
        entry = self.s.database.sql("SELECT params_redacted::text AS p FROM audit_log WHERE action = 'voice.tts'", one=True)
        self.assertNotIn("Danaco", entry["p"])
        self.assertEqual(self.u.post("/api/voice/synthesize", {"text": ""}).status_code, 400)
        self.assertEqual(self.u.post("/api/voice/synthesize", {"text": "x", "speakingRate": 9}).status_code, 400)

    def test_voice_disabled_to_503(self) -> None:
        for path, data in (("/api/voice/synthesize", {"text": "x"}), ("/api/voice/recognize", None)):
            answer = self.u_disabled.post(path, data) if data else self.u_disabled.post(path, body=b"abc")
            self.assertEqual(answer.status_code, 503, answer.text)
            self.assertEqual(answer.json()["code"], "E_VOICE_UNAVAILABLE")
        self.assertIn("error:E_VOICE_UNAVAILABLE", [w["result"] for w in self.disabled.database.sql("SELECT result FROM audit_log")])

    def test_agent_list_start_message_stop_via_stub(self) -> None:
        for number in (1, 2):
            answer = self.u.post("/api/agents", {"agentType": "ogolny", "task": f"zadanie {number}", "sessionId": "session-model"})
            self.assertEqual(answer.status_code, 201, answer.text)
        items = self.u.get("/api/agents?session=session-model").json()["items"]
        self.assertEqual([(a["number"], a["state"]) for a in items], [(1, "pracuje"), (2, "pracuje")])
        self.assertEqual(self.u.post("/api/agents/session-model/1/message", {"text": "continue"}).status_code, 200)
        self.assertEqual(self.u.post("/api/agents/session-model/2/stop").json()["state"], "zatrzymany")
        self.assertEqual([a["state"] for a in self.u.get("/api/agents?session=session-model").json()["items"]], ["pracuje", "zatrzymany"])
        self.assertEqual(self.u.get("/api/agents?session=other").json()["items"], [])
        actions = audit_actions(self.s)
        for expected in ("agents.start", "agents.message", "agents.stop", "agents.list"):
            self.assertIn(expected, actions)
        # Bez adaptera pojawia się czytelny błąd, nie awaria.
        self.assertEqual(self.u_disabled.get("/api/agents").status_code, 503)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
