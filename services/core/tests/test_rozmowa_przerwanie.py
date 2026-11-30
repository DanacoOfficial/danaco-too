# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przerywanie tur rozmowy (bez bazy i procesu modelu): tura aktywna, tura czekająca na blokadę, zamknięcie usługi."""

import asyncio
import unittest
import uuid

try:
    from danaco_too.config import wczytaj_konfiguracje
    from danaco_too.conversation import ConversationService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import ModelEvent

    BRAK = None
except ImportError as blad:  # środowisko bez zależności rdzenia
    BRAK = blad

ROZMOWA = str(uuid.uuid4())
URZADZENIE = str(uuid.uuid4())


class PulaAtrapa:
    async def fetchrow(self, sql: str, *parametry):
        if "INSERT INTO messages" in sql:
            return {"id": uuid.uuid4()}
        return {"id": parametry[0], "model_session_id": None}

    async def execute(self, sql: str, *parametry) -> str:
        return "OK"


class AudytAtrapa:
    def __init__(self) -> None:
        self.wpisy: list[tuple] = []

    async def record(self, *argumenty, **parametry) -> None:
        self.wpisy.append((argumenty, parametry))


class BramaBlokujaca:
    """Model, który po inicjalizacji czeka bez końca (do przerwania)."""

    def __init__(self) -> None:
        self.wystartowala = asyncio.Event()
        self.uruchomienia = 0

    async def run(self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False):
        self.uruchomienia += 1
        yield ModelEvent("init", data={"tools": []})
        self.wystartowala.set()
        await asyncio.Event().wait()


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestPrzerwanieTur(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.hub = EventHub()
        self.audyt = AudytAtrapa()
        self.brama = BramaBlokujaca()
        self.uslugi = ConversationService(PulaAtrapa(), wczytaj_konfiguracje({}), self.hub, self.audyt, self.brama)
        self.start = self.hub.last_seq

    def zakonczenia(self) -> dict[str, str]:
        """correlationId → reason ze zdarzeń chat.end."""
        return {
            e.get("correlationId", ""): e["payload"]["reason"]
            for e in self.hub.replay_since(self.start) if e["type"] == "chat.end"
        }

    async def dwie_tury(self) -> tuple[asyncio.Task, asyncio.Task]:
        a = self.uslugi._uruchom_ture(ROZMOWA, "A", "ca", URZADZENIE)
        await asyncio.wait_for(self.brama.wystartowala.wait(), 5)  # A trzyma blokadę rozmowy
        b = self.uslugi._uruchom_ture(ROZMOWA, "B", "cb", URZADZENIE)
        await asyncio.sleep(0.05)  # B czeka na blokadę
        self.assertEqual(self.brama.uruchomienia, 1)
        return a, b

    async def test_cancel_przerywa_ture_aktywna_i_czekajaca_z_chat_end(self) -> None:
        a, b = await self.dwie_tury()
        self.assertTrue(self.uslugi.cancel(ROZMOWA))
        await asyncio.wait_for(asyncio.gather(a, b), 5)
        self.assertEqual(self.zakonczenia(), {"ca": "interrupted", "cb": "interrupted"})
        self.assertEqual(self.brama.uruchomienia, 1, "przerwana tura B nie może wystartować po zwolnieniu blokady")
        self.assertFalse(self.uslugi._przerwane, "znaczniki przerwania nie mogą zostawać po zakończeniu tur")
        wyniki_audytu = [w[0][3] for w in self.audyt.wpisy if w[0][1] == "model.call"]
        self.assertEqual(wyniki_audytu, ["interrupted", "interrupted"])

    async def test_przerwanie_tury_czekajacej_nie_blokuje_kolejnych_cancel(self) -> None:
        a, b = await self.dwie_tury()
        # przerwana tylko B (czekająca): A działa dalej, a B zamyka odpowiedź zdarzeniem chat.end
        self.uslugi._przerwane.add(b)
        b.cancel()
        await asyncio.wait_for(b, 5)
        self.assertEqual(self.zakonczenia(), {"cb": "interrupted"})
        self.assertFalse(a.done())
        self.assertFalse(self.uslugi._przerwane)
        # kolejne cancel() nadal działa i przerywa A
        self.assertTrue(self.uslugi.cancel(ROZMOWA))
        await asyncio.wait_for(a, 5)
        self.assertEqual(self.zakonczenia(), {"ca": "interrupted", "cb": "interrupted"})
        self.assertFalse(self.uslugi.cancel(ROZMOWA), "nic już nie trwa")

    async def test_po_przerwaniu_nowa_tura_da_sie_znow_przerwac(self) -> None:
        a, b = await self.dwie_tury()
        self.assertTrue(self.uslugi.cancel(ROZMOWA))
        await asyncio.wait_for(asyncio.gather(a, b), 5)
        self.brama.wystartowala.clear()
        c = self.uslugi._uruchom_ture(ROZMOWA, "C", "cc", URZADZENIE)
        await asyncio.wait_for(self.brama.wystartowala.wait(), 5)
        self.assertTrue(self.uslugi.cancel(ROZMOWA))
        await asyncio.wait_for(c, 5)
        self.assertEqual(self.zakonczenia()["cc"], "interrupted")

    async def test_zamkniecie_uslugi_nie_jest_przerwaniem_uzytkownika(self) -> None:
        a, b = await self.dwie_tury()
        await asyncio.wait_for(self.uslugi.shutdown(), 5)
        self.assertTrue(a.cancelled() and b.cancelled())
        self.assertEqual(self.zakonczenia(), {})  # shutdown nie publikuje chat.end(interrupted)
        self.assertFalse(self.uslugi._przerwane)


if __name__ == "__main__":
    unittest.main()
