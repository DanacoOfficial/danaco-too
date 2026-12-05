# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Model, głos, pamięć i agenci: rozmowa end-to-end z zapisem w pamięci, przerwanie i koszt, przegląd pamięci (worker), głos, lista agentów."""

import asyncio
import base64
import time
import unittest
import uuid

import asyncpg
from danaco_too.config import wczytaj_konfiguracje  # noqa: F401 - import sprawdza środowisko
from danaco_too.db import init_polaczenia
from danaco_too.memory_review import RODZAJ_ZADANIA, zaplanuj_przeglad
from danaco_too.queue import JobQueue
from danaco_too.voice import FakeSpeech
from danaco_too.worker import Worker, obslugi_domyslne
from helpers import Srodowisko, odbierz_do, wymagaj_bazy


def uruchom_workera(s: Srodowisko) -> int:
    """Osobny proces logiczny: własna pętla i pula, tak jak `python -m danaco_too.worker`."""

    # upłynął czas do zaplanowanego uruchomienia (zadanie planuje się samo za dobę)
    s.baza.sql("UPDATE jobs SET run_at = now() WHERE kind = $1 AND state = 'queued'", RODZAJ_ZADANIA)

    async def praca() -> int:
        pula = await asyncpg.create_pool(min_size=1, max_size=2, init=init_polaczenia, **s.baza.config.pg_polaczenie())
        try:
            await zaplanuj_przeglad(JobQueue(pula))
            return await Worker(pula, obslugi_domyslne(pula, s.baza.config)).run_until_empty()
        finally:
            await pula.close()

    return asyncio.run(praca())


def akcje_audytu(s: Srodowisko) -> list[str]:
    return [w["action"] for w in s.baza.sql("SELECT action FROM audit_log ORDER BY id")]


@wymagaj_bazy
class TestRozmowaPamiecKoszt(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(embedder="hash", heartbeat_s=1).start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def rozmowa(self) -> str:
        return self.u.post("/api/conversations", {"title": "Rozmowa próbna"}).json()["conversationId"]

    def test_wiadomosc_model_strumien_zapis_w_pamieci_i_koszt(self) -> None:
        self.s.brama.scenariusz = "strumien_dlugi"
        rozmowa = self.rozmowa()
        with self.u.otworz_ws() as (ws, _gotowe):
            przyjeta = self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "Kiedy płatność za faktury?", "clientId": "model-1"})
            self.assertEqual(przyjeta.status_code, 202, przyjeta.text)
            koperty = odbierz_do(ws, "chat.end")
        fragmenty = [k["payload"]["text"] for k in koperty if k["type"] == "chat.chunk"]
        self.assertEqual("".join(fragmenty), "abcdefgh")
        self.assertGreaterEqual(len(fragmenty), 8)
        self.assertEqual(koperty[-1]["payload"]["reason"], "complete")
        # zapis w pamięci: wpis krótkotrwały z osadzeniem, odnajdywany wyszukiwaniem semantycznym
        wpis = self.s.czekaj(lambda: self.s.baza.sql(
            "SELECT * FROM memory_items WHERE conversation_id = $1", uuid.UUID(rozmowa), jeden=True))  # fmt: skip
        self.assertEqual((wpis["kind"], wpis["source"], wpis["embedding_model"]), ("short_term", "conversation", "hash"))
        self.assertIn("Kiedy płatność za faktury?", wpis["content"])
        wynik = self.u.get("/api/memory/search?q=p%C5%82atno%C5%9B%C4%87%20faktury&maxDistance=1.5").json()
        self.assertEqual(wynik["mode"], "semantic")
        self.assertIn(str(wpis["id"]), [w["id"] for w in wynik["items"]])
        # koszt z usage
        koszt = self.u.get("/api/cost?days=1").json()
        self.assertGreaterEqual(koszt["calls"], 1)
        self.assertGreaterEqual(koszt["inputTokens"], 20)
        self.assertGreaterEqual(koszt["cacheReadTokens"], 5)
        self.assertGreaterEqual(koszt["costUsd"], 0.0123)
        akcje = akcje_audytu(self.s)
        for oczekiwana in ("chat.message", "model.call", "memory.capture", "usage.summary", "memory.search"):
            self.assertIn(oczekiwana, akcje)

    def test_przerwanie_trwajacej_odpowiedzi_konczy_strumien_i_proces(self) -> None:
        self.s.brama.scenariusz = "zawieszony"  # po inicjalizacji proces czeka 5 s
        rozmowa = self.rozmowa()
        with self.u.otworz_ws() as (ws, _gotowe):
            przed = len(self.s.brama.prompty)
            self.assertEqual(self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "długie pytanie"}).status_code, 202)
            self.s.czekaj(lambda: len(self.s.brama.prompty) > przed)
            time.sleep(0.7)  # proces modelu zdążył wystartować i czeka na wynik
            odpowiedz = self.s.czekaj(lambda: self._przerwij(rozmowa), limit_s=10)
            self.assertTrue(odpowiedz["cancelled"])
            koniec = odbierz_do(ws, "chat.end")[-1]
        self.assertEqual(koniec["payload"]["reason"], "interrupted")
        status = self.s.czekaj(lambda: self.s.baza.sql(
            "SELECT status FROM messages WHERE conversation_id = $1 AND role = 'assistant'", uuid.UUID(rozmowa), wartosc=True))  # fmt: skip
        self.assertEqual(status, "interrupted")
        audyt = self.s.baza.sql(
            "SELECT result FROM audit_log WHERE action = 'model.call' AND conversation_id = $1", uuid.UUID(rozmowa), jeden=True)  # fmt: skip
        self.assertEqual(audyt["result"], "interrupted")
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM memory_items WHERE conversation_id = $1", uuid.UUID(rozmowa), wartosc=True), 0)
        # ponowne przerwanie nic nie robi, a po przerwaniu rozmowa przyjmuje następną wiadomość
        self.assertFalse(self.u.post(f"/api/conversations/{rozmowa}/cancel").json()["cancelled"])
        self.s.brama.scenariusz = "powitanie"
        self.assertEqual(self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "jeszcze raz"}).status_code, 202)
        self.s.czekaj(lambda: self.s.baza.sql(
            "SELECT 1 FROM messages WHERE conversation_id = $1 AND status = 'complete' AND role = 'assistant'", uuid.UUID(rozmowa), wartosc=True))  # fmt: skip

    def _przerwij(self, rozmowa: str):
        odpowiedz = self.u.post(f"/api/conversations/{rozmowa}/cancel")
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        return odpowiedz.json() if odpowiedz.json()["cancelled"] else None

    def test_przerwanie_nieznanej_rozmowy_i_czas_odpowiedzi(self) -> None:
        self.assertEqual(self.u.post(f"/api/conversations/{uuid.uuid4()}/cancel").status_code, 404)
        self.assertEqual(self.u.get("/api/cost?days=x").status_code, 400)


@wymagaj_bazy
class TestPrzegladPamieci(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(embedder="hash").start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def zapisz(self, tekst: str, kind: str = "long_term") -> str:
        odpowiedz = self.u.post("/api/memory", {"kind": kind, "text": tekst, "source": "test"})
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        return odpowiedz.json()["id"]

    def test_przeglad_co_90_dni_powiadomienie_potwierdzenie_i_ponowne_planowanie(self) -> None:
        stary = self.zapisz("Stały klient prosi o fakturę zbiorczą")
        stary2 = self.zapisz("Biuro zamknięte w pierwszy piątek miesiąca")
        swiezy = self.zapisz("Nowy numer telefonu księgowej")
        krotki = self.zapisz("Notatka krótkotrwała", kind="short_term")
        self.s.baza.sql("UPDATE memory_items SET updated_at = now() - interval '100 days' WHERE id = ANY($1::uuid[])",
                        [uuid.UUID(stary), uuid.UUID(stary2), uuid.UUID(krotki)])  # fmt: skip
        przeglad = self.u.get("/api/memory/review").json()
        self.assertEqual(sorted(w["id"] for w in przeglad["items"]), sorted([stary, stary2]))  # tylko długoterminowe i stare
        self.assertNotIn(swiezy, [w["id"] for w in przeglad["items"]])

        with self.u.otworz_ws() as (ws, _gotowe):
            self.s.w_petli(self.s.uslugi.nasluch.gotowy.wait)
            self.assertEqual(uruchom_workera(self.s), 1)
            powiadomienie = odbierz_do(ws, "notify.created")[-1]["payload"]
        self.assertEqual(powiadomienie["kind"], "memory")
        self.assertEqual(powiadomienie["title"], "Pamięć do przeglądu: 2")
        self.assertEqual(akcje_audytu(self.s).count("memory.review"), 1)
        # zadanie zaplanowało następne uruchomienie za dobę, a kolejny przebieg w okresie 90 dni nie powiadamia ponownie
        nastepne = self.s.baza.sql("SELECT state, delay_s, payload FROM jobs WHERE kind = $1 AND state = 'queued'", RODZAJ_ZADANIA, jeden=True)
        self.assertEqual((nastepne["state"], nastepne["delay_s"]), ("queued", 86400))
        self.assertIn(nastepne["payload"]["slot"], (0, 1))  # klucze naprzemienne: działające zadanie nie blokuje następnego
        wykonano = uruchom_workera(self.s)
        self.assertEqual(wykonano, 1, self.s.baza.sql("SELECT id, kind, state, run_at, now() AS teraz, last_error FROM jobs"))
        self.assertEqual(akcje_audytu(self.s).count("memory.review"), 1)

        # potwierdzenie odnawia termin; wpis krótkotrwały i nieznany nie podlegają potwierdzeniu
        potwierdzony = self.u.post(f"/api/memory/{stary}/confirm")
        self.assertEqual(potwierdzony.status_code, 200, potwierdzony.text)
        self.assertEqual(potwierdzony.json()["id"], stary)
        self.assertEqual([w["id"] for w in self.u.get("/api/memory/review").json()["items"]], [stary2])
        self.assertEqual(self.u.post(f"/api/memory/{krotki}/confirm").status_code, 404)
        self.assertEqual(self.u.post(f"/api/memory/{uuid.uuid4()}/confirm").status_code, 404)
        self.assertEqual(self.u.post("/api/memory/nie-uuid/confirm").status_code, 404)
        # usunięcie wpisu zdejmuje go z przeglądu (zwykła trasa pamięci)
        self.assertEqual(self.u.delete(f"/api/memory/{stary2}").status_code, 200)
        self.assertEqual(self.u.get("/api/memory/review").json()["items"], [])
        self.assertIsNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True))

    def test_bez_wpisow_do_przegladu_nie_ma_powiadomienia(self) -> None:
        self.zapisz("Świeży wpis długoterminowy")
        przed = akcje_audytu(self.s).count("memory.review")
        uruchom_workera(self.s)
        self.assertEqual(akcje_audytu(self.s).count("memory.review"), przed)


@wymagaj_bazy
class TestGlosIAgenci(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.mowa = FakeSpeech("Poproszę fakturę dla klienta")
        cls.s = Srodowisko(embedder="hash", mowa=cls.mowa).start()
        cls.u = cls.s.urzadzenie()
        cls.wylaczony = Srodowisko(embedder="hash", agenci=False).start()
        cls.u_wylaczony = cls.wylaczony.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls.wylaczony.stop()

    def test_stt_strumien_audio_na_tekst_bez_tresci_w_audycie(self) -> None:
        audio = b"OggS" + bytes(range(200)) * 5
        odpowiedz = self.u.post("/api/voice/recognize?codec=OGG_OPUS&frequency=48000", cialo=audio)
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        dane = odpowiedz.json()
        self.assertEqual((dane["text"], dane["language"], dane["segments"]), ("Poproszę fakturę dla klienta", "pl-PL", 1))
        self.assertEqual(self.mowa.wywolania[-1], ("stt", len(audio)))
        wpis = self.s.baza.sql("SELECT params_redacted::text AS p FROM audit_log WHERE action = 'voice.stt'", jeden=True)
        self.assertIn(str(len(audio)), wpis["p"])
        self.assertNotIn("faktur", wpis["p"])

    def test_stt_walidacja(self) -> None:
        self.assertEqual(self.u.post("/api/voice/recognize?codec=MP3", cialo=b"x").status_code, 400)
        self.assertEqual(self.u.post("/api/voice/recognize?codec=OGG_OPUS&frequency=44100", cialo=b"x").status_code, 400)
        self.assertEqual(self.u.post("/api/voice/recognize", cialo=b"").status_code, 400)

    def test_tts_zwraca_opus_w_base64_i_audyt_bez_tekstu(self) -> None:
        odpowiedz = self.u.post("/api/voice/synthesize", {"text": "Dzień dobry, Danaco Official.", "speakingRate": 1.2})
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        dane = odpowiedz.json()
        audio = base64.b64decode(dane["audio"])
        self.assertTrue(audio.startswith(b"OggS"))
        self.assertEqual((dane["mimeType"], dane["bytes"]), ("audio/ogg", len(audio)))
        wpis = self.s.baza.sql("SELECT params_redacted::text AS p FROM audit_log WHERE action = 'voice.tts'", jeden=True)
        self.assertNotIn("Danaco", wpis["p"])
        self.assertEqual(self.u.post("/api/voice/synthesize", {"text": ""}).status_code, 400)
        self.assertEqual(self.u.post("/api/voice/synthesize", {"text": "x", "speakingRate": 9}).status_code, 400)

    def test_glos_wylaczony_to_503(self) -> None:
        for sciezka, dane in (("/api/voice/synthesize", {"text": "x"}), ("/api/voice/recognize", None)):
            odpowiedz = self.u_wylaczony.post(sciezka, dane) if dane else self.u_wylaczony.post(sciezka, cialo=b"abc")
            self.assertEqual(odpowiedz.status_code, 503, odpowiedz.text)
            self.assertEqual(odpowiedz.json()["code"], "E_VOICE_UNAVAILABLE")
        self.assertIn("error:E_VOICE_UNAVAILABLE", [w["result"] for w in self.wylaczony.baza.sql("SELECT result FROM audit_log")])

    def test_lista_agentow_start_wiadomosc_stop_przez_atrape(self) -> None:
        for numer in (1, 2):
            odpowiedz = self.u.post("/api/agents", {"agentType": "ogolny", "task": f"zadanie {numer}", "sessionId": "sesja-model"})
            self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        lista = self.u.get("/api/agents?session=sesja-model").json()["items"]
        self.assertEqual([(a["number"], a["state"]) for a in lista], [(1, "pracuje"), (2, "pracuje")])
        self.assertEqual(self.u.post("/api/agents/sesja-model/1/wiadomosc", {"text": "kontynuuj"}).status_code, 200)
        self.assertEqual(self.u.post("/api/agents/sesja-model/2/zatrzymaj").json()["state"], "zatrzymany")
        self.assertEqual([a["state"] for a in self.u.get("/api/agents?session=sesja-model").json()["items"]], ["pracuje", "zatrzymany"])
        self.assertEqual(self.u.get("/api/agents?session=inna").json()["items"], [])
        akcje = akcje_audytu(self.s)
        for oczekiwana in ("agents.start", "agents.message", "agents.stop", "agents.list"):
            self.assertIn(oczekiwana, akcje)
        # bez adaptera: czytelny błąd, nie awaria
        self.assertEqual(self.u_wylaczony.get("/api/agents").status_code, 503)


if __name__ == "__main__":
    unittest.main()
