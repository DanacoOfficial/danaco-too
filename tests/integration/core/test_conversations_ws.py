# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Rozmowy, strumień odpowiedzi modelu (mock procesu Code CLI), kanał WebSocket ze wznowieniem i zapas SSE."""

import asyncio
import json
import unittest
import uuid
from unittest import mock

from danaco_too import ws
from helpers import Srodowisko, odbierz_do, wymagaj_bazy
from starlette.websockets import WebSocketDisconnect


def zdarzenia_sse(odpowiedz) -> list[dict]:
    """Parsuje odpowiedź text/event-stream do listy kopert (z polem _id z linii `id:`)."""
    wynik = []
    for blok in odpowiedz.text.split("\n\n"):
        pola = dict(w.split(": ", 1) for w in blok.splitlines() if ": " in w and not w.startswith(":"))
        if "data" in pola:
            koperta = json.loads(pola["data"])
            koperta["_id"] = pola.get("id")
            wynik.append(koperta)
    return wynik


@wymagaj_bazy
class TestRozmowaREST(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def nowa_rozmowa(self) -> str:
        odpowiedz = self.u.post("/api/conversations", {"title": "Rozmowa próbna"})
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        return odpowiedz.json()["conversationId"]

    def test_odpowiedz_modelu_trafia_do_historii_z_kosztem(self) -> None:
        self.s.brama.scenariusz = "powitanie"
        rozmowa = self.nowa_rozmowa()
        przyjeta = self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "Dzień dobry", "clientId": "k-1"})
        self.assertEqual(przyjeta.status_code, 202, przyjeta.text)
        self.assertFalse(przyjeta.json()["duplicate"])
        historia = self.s.czekaj(lambda: self._historia_z_odpowiedzia(rozmowa))
        self.assertEqual([(m["role"], m["text"], m["status"]) for m in historia],
                         [("user", "Dzień dobry", "complete"), ("assistant", "Dzień dobry, Danaco Official.", "complete")])  # fmt: skip
        self.assertEqual(self.s.brama.prompty[-1], "Dzień dobry")
        koszt = self.s.baza.sql("SELECT * FROM model_usage WHERE conversation_id = $1", uuid.UUID(rozmowa), jeden=True)
        self.assertEqual((koszt["input_tokens"], koszt["output_tokens"], koszt["model_label"]), (12, 6, "voice"))
        sesja = self.s.baza.sql("SELECT model_session_id FROM conversations WHERE id = $1", uuid.UUID(rozmowa), wartosc=True)
        self.assertEqual(sesja, "mock-sesja-1")

    def _historia_z_odpowiedzia(self, rozmowa: str):
        elementy = self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"]
        return elementy if any(m["role"] == "assistant" for m in elementy) else None

    def test_ponowienie_z_tym_samym_kluczem_nie_uruchamia_drugiej_odpowiedzi(self) -> None:
        rozmowa = self.nowa_rozmowa()
        pierwsza = self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "raz", "clientId": "idem-1"}).json()
        self.s.czekaj(lambda: self._historia_z_odpowiedzia(rozmowa))
        druga = self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "raz", "clientId": "idem-1"})
        self.assertEqual(druga.status_code, 202)
        self.assertTrue(druga.json()["duplicate"])
        self.assertEqual(druga.json()["messageId"], pierwsza["messageId"])
        historia = self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"]
        self.assertEqual(len(historia), 2)

    def test_paginacja_historii(self) -> None:
        rozmowa = self.nowa_rozmowa()
        for i in range(3):
            self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": f"w{i}", "clientId": f"p-{i}"})
            self.s.czekaj(lambda i=i: len(self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"]) >= 2 * (i + 1))
        strona = self.u.get(f"/api/conversations/{rozmowa}/messages?limit=4").json()
        self.assertEqual((len(strona["items"]), strona["hasMore"]), (4, True))
        reszta = self.u.get(f"/api/conversations/{rozmowa}/messages?after={strona['items'][-1]['seq']}&limit=4").json()
        self.assertEqual((len(reszta["items"]), reszta["hasMore"]), (2, False))
        self.assertEqual([m["seq"] for m in strona["items"] + reszta["items"]], sorted(m["seq"] for m in strona["items"] + reszta["items"]))

    def test_wiadomosc_przez_koperte_polecenia(self) -> None:
        rozmowa = self.nowa_rozmowa()
        koperta = {"type": "chat.message", "id": str(uuid.uuid4()), "sessionId": rozmowa, "status": "ok",
                   "timestamp": "2026-10-14T10:00:00.000Z", "payload": {"conversationId": rozmowa, "text": "przez kopertę"}}  # fmt: skip
        odpowiedz = self.u.post("/api/commands", koperta)
        self.assertEqual(odpowiedz.status_code, 202, odpowiedz.text)
        self.s.czekaj(lambda: self._historia_z_odpowiedzia(rozmowa))
        ponowna = self.u.post("/api/commands", koperta)
        self.assertTrue(ponowna.json()["duplicate"])  # id koperty = klucz idempotencji
        zly_typ = self.u.post("/api/commands", {**koperta, "type": "memory.write", "id": str(uuid.uuid4())})
        self.assertEqual(zly_typ.status_code, 400)
        self.assertEqual(self.u.post("/api/commands", {"type": "chat.message"}).status_code, 400)

    def test_walidacja_wiadomosci_i_nieznana_rozmowa(self) -> None:
        rozmowa = self.nowa_rozmowa()
        self.assertEqual(self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "   "}).status_code, 400)
        self.assertEqual(self.u.post(f"/api/conversations/{rozmowa}/messages", {}).status_code, 400)
        self.assertEqual(self.u.post(f"/api/conversations/{uuid.uuid4()}/messages", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.post("/api/conversations/nie-uuid/messages", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.get(f"/api/conversations/{uuid.uuid4()}/messages").status_code, 404)
        self.assertEqual(self.u.post(f"/api/conversations/{rozmowa}/messages", cialo=b"{nie json").status_code, 400)

    def test_lista_rozmow_od_najnowszej(self) -> None:
        a, b = self.nowa_rozmowa(), self.nowa_rozmowa()
        ids = [r["conversationId"] for r in self.u.get("/api/conversations").json()["items"]]
        self.assertLess(ids.index(b), ids.index(a))


@wymagaj_bazy
class TestZasadyModelu(unittest.TestCase):
    """Treść zewnętrzna = dane: model bez narzędzi, tool_use odrzucane, błędy modelu zgłaszane klientowi."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()
        cls.rozmowa = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def wyslij(self, scenariusz: str, tekst: str = "pytanie") -> list[dict]:
        self.s.brama.scenariusz = scenariusz
        with self.u.otworz_ws() as (ws, _):
            self.u.post(f"/api/conversations/{self.rozmowa}/messages", {"text": tekst, "clientId": str(uuid.uuid4())})
            return odbierz_do(ws, "chat.end")

    def test_tool_use_w_odpowiedzi_jest_odrzucone_i_oznaczone(self) -> None:
        zdarzenia = self.wyslij("tool_use_delete", "usuń wszystkie pliki")
        typy = [z["type"] for z in zdarzenia]
        self.assertNotIn("chat.chunk", typy)
        blad = next(z for z in zdarzenia if z["type"] == "error")
        self.assertEqual((blad["status"], blad["payload"]["code"]), ("error", "E_EXTERNAL_ORIGIN_BLOCKED"))
        self.assertEqual(zdarzenia[-1]["payload"]["reason"], "failed")
        audyt = self.s.baza.sql("SELECT params_redacted, result FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(audyt["params_redacted"]["rejected"], "tool_use_rejected")
        self.assertEqual(audyt["result"], "error:E_EXTERNAL_ORIGIN_BLOCKED")

    def test_sesja_z_narzedziami_jest_przerywana(self) -> None:
        zdarzenia = self.wyslij("narzedzia_dostepne")
        self.assertEqual(next(z for z in zdarzenia if z["type"] == "error")["payload"]["code"], "E_MODEL_UNAVAILABLE")
        self.assertNotIn("chat.chunk", [z["type"] for z in zdarzenia])
        audyt = self.s.baza.sql("SELECT params_redacted FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(audyt["params_redacted"]["rejected"], "tools_available")

    def test_blad_modelu_i_brak_wyniku_daja_niedostepnosc(self) -> None:
        for scenariusz in ("blad_modelu", "bez_wyniku"):
            with self.subTest(scenariusz=scenariusz):
                zdarzenia = self.wyslij(scenariusz)
                self.assertEqual(next(z for z in zdarzenia if z["type"] == "error")["payload"]["code"], "E_MODEL_UNAVAILABLE")
                self.assertEqual(zdarzenia[-1]["payload"]["reason"], "failed")

    def test_audyt_wywolania_modelu_zawiera_pusta_liste_narzedzi_i_nie_zawiera_tresci(self) -> None:
        self.wyslij("powitanie", "SEKRETNA-TRESC-PYTANIA")
        wiersz = self.s.baza.sql("SELECT params_redacted, conversation_id FROM audit_log WHERE action = 'model.call' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(wiersz["params_redacted"]["tools"], [])  # dowód z decyzji „Ścieżka dostępu do modelu”: zdarzenie inicjalizacji miało tools == []
        self.assertEqual(wiersz["params_redacted"]["place"], "danaco-too/voice")
        self.assertEqual(str(wiersz["conversation_id"]), self.rozmowa)
        for tabela_audytu in self.s.baza.sql("SELECT params_redacted::text AS p, result FROM audit_log"):
            self.assertNotIn("SEKRETNA-TRESC", tabela_audytu["p"] or "")
        cale = json.dumps(self.s.baza.sql("SELECT actor, action, result, params_redacted::text AS p FROM audit_log"))
        self.assertNotIn("SEKRETNA-TRESC", cale)

    def test_tryb_bez_modelu_odrzuca_wiadomosc_i_nie_zapisuje_jej(self) -> None:
        bez = Srodowisko().start(model_mode="off")
        try:
            u = bez.urzadzenie()
            rozmowa = u.post("/api/conversations", {}).json()["conversationId"]
            odpowiedz = u.post(f"/api/conversations/{rozmowa}/messages", {"text": "x"})
            self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (503, "E_MODEL_UNAVAILABLE"))
            self.assertEqual(u.get(f"/api/conversations/{rozmowa}/messages").json()["items"], [])
        finally:
            bez.stop()


@wymagaj_bazy
class TestKanalWebSocket(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(scenariusz="strumien_dlugi", heartbeat_s=0.2, reauth_interval_s=0.5, reauth_timeout_s=1.0).start()
        cls.u = cls.s.urzadzenie()
        cls.rozmowa = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_wyzwanie_podpis_gotowosc_i_strumien_odpowiedzi(self) -> None:
        with self.u.otworz_ws() as (ws, gotowe):
            self.assertEqual(gotowe["payload"]["deviceId"], self.u.id)
            self.assertEqual(gotowe["payload"]["contractVersion"], "0.3.0")
            self.assertFalse(gotowe["payload"]["resumed"])
            ws.send_json({"type": "chat.message", "id": (klucz := str(uuid.uuid4())), "sessionId": self.rozmowa, "status": "ok",
                          "timestamp": "2026-10-14T10:00:00.000Z", "payload": {"conversationId": self.rozmowa, "text": "strumień"}})  # fmt: skip
            odebrane = odbierz_do(ws, "chat.end")
        potwierdzenie = next(z for z in odebrane if z["type"] == "chat.message")
        self.assertEqual((potwierdzenie["status"], potwierdzenie["correlationId"]), ("pending", klucz))
        fragmenty = [z for z in odebrane if z["type"] == "chat.chunk"]
        self.assertEqual("".join(z["payload"]["text"] for z in fragmenty), "abcdefgh")  # ≥ 3 fragmenty (dowód z planu)
        self.assertGreaterEqual(len(fragmenty), 3)
        self.assertEqual([z["payload"]["index"] for z in fragmenty], list(range(8)))
        seqs = [z["seq"] for z in odebrane if "seq" in z]
        self.assertEqual(seqs, sorted(seqs))
        self.assertTrue(all(z["correlationId"] == klucz for z in fragmenty))
        self.assertEqual(odebrane[-1]["payload"], {"conversationId": self.rozmowa, "reason": "complete", "chunks": 8})
        self.assertGreaterEqual(self.s.baza.sql("SELECT count(*) FROM audit_log WHERE conversation_id = $1", uuid.UUID(self.rozmowa), wartosc=True), 2)

    def test_zly_podpis_wyzwania_zamyka_gniazdo(self) -> None:
        with self.s.klient.websocket_connect("/ws") as ws:
            wyzwanie = ws.receive_json()
            from danaco_too import auth

            ws.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie, klucz=auth.KluczUrzadzenia()))
            blad = ws.receive_json()
            self.assertEqual((blad["type"], blad["payload"]["code"]), ("error", "E_UNAUTHORIZED"))
            with self.assertRaises(WebSocketDisconnect) as kontekst:
                ws.receive_json()
            self.assertEqual(kontekst.exception.code, 4401)

    def test_pierwsza_wiadomosc_musi_byc_odpowiedzia_na_wyzwanie(self) -> None:
        with self.s.klient.websocket_connect("/ws") as ws:
            ws.receive_json()
            ws.send_json({"type": "chat.message", "id": "x"})
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_UNAUTHORIZED")
            with self.assertRaises(WebSocketDisconnect):
                ws.receive_json()

    def test_wyzwanie_nie_nadaje_sie_do_ponownego_uzycia_i_nie_zmienia_urzadzenia(self) -> None:
        inne = self.s.urzadzenie()
        with self.s.klient.websocket_connect("/ws") as ws:
            wyzwanie = ws.receive_json()
            ws.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie, device_id=inne.id))  # podpis kluczem u dla id innego urządzenia
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_UNAUTHORIZED")

    def test_heartbeat_i_ponowne_wyzwanie_z_odpowiedzia(self) -> None:
        with self.u.otworz_ws() as (ws, _):
            typy, wyzwanie = [], None
            while wyzwanie is None:
                koperta = ws.receive_json()
                typy.append(koperta["type"])
                if koperta["type"] == "auth.challenge":
                    wyzwanie = koperta
            self.assertIn("system.heartbeat", typy)  # heartbeat co 0,2 s przed ponownym wyzwaniem po 0,5 s
            ws.send_json(self.u.odpowiedz_na_wyzwanie(wyzwanie))
            for _ in range(5):  # połączenie żyje dalej (heartbeat), brak błędu
                self.assertNotEqual(ws.receive_json()["type"], "error")

    def test_brak_odpowiedzi_na_ponowne_wyzwanie_zamyka_gniazdo(self) -> None:
        with self.u.otworz_ws() as (ws, _):
            with self.assertRaises(WebSocketDisconnect) as kontekst:
                for _ in range(100):
                    ws.receive_json()
            self.assertEqual(kontekst.exception.code, 4401)

    def test_wznowienie_od_lastEventId_odtwarza_zaleglosci_bez_duplikatow(self) -> None:
        s = Srodowisko(scenariusz="strumien_dlugi", heartbeat_s=30.0).start()
        try:
            u = s.urzadzenie()
            rozmowa = u.post("/api/conversations", {}).json()["conversationId"]
            with u.otworz_ws() as (ws, _):
                u.post(f"/api/conversations/{rozmowa}/messages", {"text": "a", "clientId": "w-1"})
                pierwsze = odbierz_do(ws, "chat.chunk")  # odebrano tylko pierwszy fragment…
                ostatni = pierwsze[-1]["seq"]
            s.czekaj(lambda: s.uslugi.hub.last_seq >= ostatni + 8)  # …a reszta powstaje po rozłączeniu
            with u.otworz_ws(last_event_id=ostatni) as (ws, gotowe):
                self.assertTrue(gotowe["payload"]["resumed"])
                reszta = odbierz_do(ws, "chat.end")
            seqs = [z["seq"] for z in reszta if "seq" in z]
            self.assertEqual(seqs, sorted(set(seqs)))
            self.assertTrue(all(q > ostatni for q in seqs))
            teksty = [z["payload"]["text"] for z in pierwsze + reszta if z["type"] == "chat.chunk"]
            self.assertEqual("".join(teksty), "abcdefgh")  # pełna odpowiedź bez luk i duplikatów
        finally:
            s.stop()

    def test_luka_wznowienia_daje_blad_i_migawke_stanu(self) -> None:
        with self.u.otworz_ws(last_event_id=12345) as (ws, gotowe):
            self.assertFalse(gotowe["payload"]["resumed"])
            blad = ws.receive_json()
            self.assertEqual((blad["type"], blad["payload"]["code"], blad["status"]), ("error", "E_RESUME_GAP", "error"))
            migawka = ws.receive_json()
            self.assertEqual(migawka["type"], "system.snapshot")
            wymagane = {"lastSeq", "pendingDecisions", "pendingJobs", "activeAgents", "conversations"}
            self.assertLessEqual(wymagane, set(migawka["payload"]))
            self.assertLessEqual(set(migawka["payload"]), wymagane | {"modelAccounts"})  # pole opcjonalne kontraktu 0.3.0
            if "modelAccounts" in migawka["payload"]:
                self.assertIn(migawka["payload"]["modelAccounts"]["mode"], {"normalny", "zdegradowany", "unknown"})

    def test_stan_agentow_decyzje_i_powiadomienia_na_kanale(self) -> None:
        with self.u.otworz_ws() as (ws, _):
            self.u.post("/api/queue", {"kind": "powiadom", "title": "zatwierdź mnie", "requiresApproval": True})
            odebrane = [z for z in odbierz_do(ws, "notify.created") if z["type"] != "system.heartbeat"]
        self.assertEqual(odebrane[0]["type"], "queue.changed")
        self.assertEqual(odebrane[0]["payload"]["state"], "pending_approval")
        self.assertEqual(odebrane[-1]["payload"], {"kind": "job", "title": "zatwierdź mnie", "refId": str(odebrane[0]["payload"]["jobId"])})

    def test_zle_polecenie_na_gniezdzie_nie_zamyka_polaczenia(self) -> None:
        with self.u.otworz_ws() as (ws, _):
            ws.send_json({"type": "memory.write", "id": "x"})
            blad = ws.receive_json()
            self.assertEqual(blad["payload"]["code"], "E_BAD_REQUEST")
            ws.send_text("to nie jest json")
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_BAD_REQUEST")
            ws.send_json({"type": "chat.message", "id": "y", "sessionId": "s", "status": "ok", "timestamp": "t",
                          "payload": {"conversationId": str(uuid.uuid4()), "text": "x"}})  # fmt: skip
            self.assertEqual(ws.receive_json()["payload"]["code"], "E_NOT_FOUND")


@wymagaj_bazy
class TestZapasSSE(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(scenariusz="strumien_dlugi").start()
        cls.u = cls.s.urzadzenie()
        cls.rozmowa = cls.u.post("/api/conversations", {}).json()["conversationId"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_odczyt_zaleglych_zdarzen_z_last_event_id(self) -> None:
        start = self.s.uslugi.hub.last_seq
        self.u.post(f"/api/conversations/{self.rozmowa}/messages", {"text": "sse", "clientId": "sse-1"})
        self.s.czekaj(lambda: self.s.uslugi.hub.last_seq >= start + 9)
        odpowiedz = self.u.get(f"/api/events?mode=read&last_event_id={start}")
        self.assertEqual(odpowiedz.status_code, 200)
        self.assertTrue(odpowiedz.headers["content-type"].startswith("text/event-stream"))
        zdarzenia = zdarzenia_sse(odpowiedz)
        self.assertEqual(zdarzenia[0]["type"], "stream.ready")
        typy = [z["type"] for z in zdarzenia[1:]]
        self.assertEqual(typy, ["chat.chunk"] * 8 + ["chat.end"])
        self.assertEqual([int(z["_id"]) for z in zdarzenia[1:]], list(range(start + 1, start + 10)))
        self.assertEqual("".join(z["payload"]["text"] for z in zdarzenia if z["type"] == "chat.chunk"), "abcdefgh")

    def test_naglowek_last_event_id_i_kontynuacja_od_polowy(self) -> None:
        start = self.s.uslugi.hub.last_seq
        self.u.post(f"/api/conversations/{self.rozmowa}/messages", {"text": "sse-2", "clientId": "sse-2"})
        self.s.czekaj(lambda: self.s.uslugi.hub.last_seq >= start + 9)
        zdarzenia = zdarzenia_sse(self.u.get("/api/events?mode=read&last_event_id=" + str(self.s.uslugi.hub.last_seq - 4)))
        self.assertEqual(len(zdarzenia), 1 + 4)
        sama_koncowka = self.u.zadanie("GET", "/api/events?mode=read")
        self.assertEqual([z["type"] for z in zdarzenia_sse(sama_koncowka)], ["stream.ready"])  # bez wznowienia: tylko gotowość

    def test_luka_w_sse_to_blad_i_migawka(self) -> None:
        zdarzenia = zdarzenia_sse(self.u.get("/api/events?mode=read&last_event_id=1"))
        self.assertEqual([z["type"] for z in zdarzenia], ["stream.ready", "error", "system.snapshot"])
        self.assertEqual(zdarzenia[1]["payload"]["code"], "E_RESUME_GAP")

    def test_sse_wymaga_podpisu_i_poprawnego_identyfikatora(self) -> None:
        self.assertEqual(self.s.klient.get("/api/events?mode=read").status_code, 401)
        self.assertEqual(self.u.get("/api/events?mode=read&last_event_id=abc").status_code, 400)

    def test_stan_rdzenia(self) -> None:
        stan = self.u.get("/api/status").json()
        self.assertEqual(stan["lastSeq"], self.s.uslugi.hub.last_seq)
        self.assertGreaterEqual(stan["conversations"], 1)


@wymagaj_bazy
class TestSprzatanieStrumieni(unittest.TestCase):
    """Ustalenia „Wyciek subskrybenta SSE przed startem generatora” oraz „Osierocone queue.get() i nieanulowane pętle WS”: błąd przed startem generatora SSE nie zostawia subskrybenta, a pętle nie zostawiają osieroconych zadań."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(heartbeat_s=0.2).start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def _oczekujace_odbiory_kolejki(self) -> int:
        def zlicz() -> int:
            return sum(1 for z in asyncio.all_tasks() if not z.done() and "Queue.get" in repr(z.get_coro()))

        return self.s.w_petli(zlicz)

    def test_blad_migawki_sse_nie_zostawia_subskrybenta(self) -> None:
        async def zepsuta(_uslugi):
            raise RuntimeError("awaria migawki")

        self.assertEqual(self.s.uslugi.hub.subscribers_count(), 0)
        with mock.patch.object(ws, "migawka", zepsuta), self.assertRaises(RuntimeError):
            self.u.get("/api/events?last_event_id=1")  # luka wznowienia wymaga migawki, a tryb nie jest odczytem
        self.assertEqual(self.s.uslugi.hub.subscribers_count(), 0, "subskrybent SSE został po błędzie migawki")

    def test_tryb_odczytu_nie_subskrybuje(self) -> None:
        przed = self.s.uslugi.hub.subscribers_count()
        liczby: list[int] = []
        oryginal = self.s.uslugi.hub.subscribe

        def podgladaj(device_id):
            liczby.append(1)
            return oryginal(device_id)

        with mock.patch.object(self.s.uslugi.hub, "subscribe", podgladaj):
            self.assertEqual(self.u.get("/api/events?mode=read").status_code, 200)
        self.assertEqual((liczby, self.s.uslugi.hub.subscribers_count()), ([], przed))

    def test_zamkniete_strumienie_nie_zostawiaja_osieroconych_odbiorow_z_kolejki(self) -> None:
        przed = self._oczekujace_odbiory_kolejki()
        telefon = self.s.urzadzenie("android")
        strumien = telefon.sse_w_tle()
        self.assertTrue(strumien.gotowy.wait(10))
        with telefon.otworz_ws() as (gniazdo, _):
            gniazdo.receive_json()  # heartbeat: pętle zapisu i czasu działają
        self.s.odwolaj_jak_konsola(telefon.id)
        self.assertTrue(strumien.koniec.wait(10))
        self.s.czekaj(lambda: self.s.uslugi.hub.subscribers_count() == 0)
        self.s.czekaj(lambda: self._oczekujace_odbiory_kolejki() == przed)


if __name__ == "__main__":
    unittest.main()
