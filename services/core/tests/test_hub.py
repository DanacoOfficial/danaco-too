# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy centrum zdarzeń: numeracja seq, bufor wznowienia, luka, przepełnienie subskrybenta, odłączanie urządzeń."""

import asyncio
import unittest

from danaco_too.hub import EventHub, ResumeGap


class TestHub(unittest.IsolatedAsyncioTestCase):
    async def test_seq_rosnie_i_koperta_zgodna_z_kontraktem(self) -> None:
        hub = EventHub()
        a = hub.publish("chat.chunk", "c1", {"conversationId": "c1", "index": 0, "text": "x"})
        b = hub.publish("chat.end", "c1", {"conversationId": "c1", "reason": "complete", "chunks": 1}, correlation_id="k1")
        self.assertEqual(b["seq"], a["seq"] + 1)
        self.assertEqual(b["correlationId"], "k1")
        self.assertEqual(b["status"], "ok")
        self.assertEqual(hub.last_seq, b["seq"])
        for koperta in (a, b):
            self.assertTrue({"type", "id", "sessionId", "payload", "status", "timestamp", "seq"} <= set(koperta))

    async def test_zdarzenia_niebuforowane_nie_dostaja_seq(self) -> None:
        hub = EventHub()
        przed = hub.last_seq
        koperta = hub.publish("system.heartbeat", "system", {"time": "t"}, buffered=False)
        self.assertNotIn("seq", koperta)
        self.assertEqual(hub.last_seq, przed)
        self.assertEqual(hub.replay_since(przed), [])

    async def test_subskrybent_dostaje_zdarzenia_na_zywo(self) -> None:
        hub = EventHub()
        s = hub.subscribe("d1")
        hub.publish("notify.created", "system", {"kind": "job", "title": "t"})
        koperta = await asyncio.wait_for(s.queue.get(), 1)
        self.assertEqual(koperta["type"], "notify.created")
        hub.unsubscribe(s)
        hub.publish("notify.created", "system", {"kind": "job", "title": "u"})
        self.assertTrue(s.queue.empty())
        self.assertEqual(hub.subscribers_count(), 0)

    async def test_wznowienie_zwraca_ogon_od_nastepnego_numeru(self) -> None:
        hub = EventHub()
        start = hub.last_seq
        kopie = [hub.publish("notify.created", "system", {"kind": "k", "title": str(i)}) for i in range(5)]
        ogon = hub.replay_since(kopie[1]["seq"])
        self.assertEqual([k["seq"] for k in ogon], [k["seq"] for k in kopie[2:]])
        self.assertEqual(hub.replay_since(start), kopie)
        self.assertEqual(hub.replay_since(hub.last_seq), [])

    async def test_luka_gdy_numer_z_przyszlosci_z_przeszlosci_lub_wypadl_z_bufora(self) -> None:
        hub = EventHub(buffer_size=3)
        pierwszy = hub.last_seq
        for i in range(6):
            hub.publish("notify.created", "system", {"kind": "k", "title": str(i)})
        with self.assertRaises(ResumeGap):
            hub.replay_since(hub.last_seq + 10)  # z przyszłości (inny proces)
        with self.assertRaises(ResumeGap):
            hub.replay_since(pierwszy - 1)  # sprzed startu procesu
        with self.assertRaises(ResumeGap):
            hub.replay_since(pierwszy + 1)  # wypadł z bufora o rozmiarze 3
        self.assertEqual(len(hub.replay_since(hub.last_seq - 3)), 3)  # tuż na granicy bufora

    async def test_przepelnienie_kolejki_zamyka_subskrybenta_a_nie_blokuje_pozostalych(self) -> None:
        hub = EventHub(queue_limit=3)
        wolny, szybki = hub.subscribe("d1"), hub.subscribe("d2")
        for i in range(5):
            hub.publish("notify.created", "system", {"kind": "k", "title": str(i)})
            while not szybki.queue.empty():
                szybki.queue.get_nowait()
        self.assertTrue(wolny.overflow)
        self.assertTrue(wolny.closed.is_set())
        self.assertFalse(szybki.overflow)
        # zdarzenia nie zginęły: wolny odbiorca wznowi od bufora
        self.assertEqual(len(hub.replay_since(hub.last_seq - 5)), 5)

    async def test_odlaczenie_urzadzenia_zamyka_tylko_jego_strumienie(self) -> None:
        hub = EventHub()
        a1, a2, b = hub.subscribe("A"), hub.subscribe("A"), hub.subscribe("B")
        self.assertEqual(hub.disconnect_device("A"), 2)
        self.assertTrue(a1.closed.is_set() and a2.closed.is_set())
        self.assertFalse(b.closed.is_set())

    async def test_nasluch_odwolan_zamyka_strumienie_tylko_dla_poprawnego_identyfikatora(self) -> None:
        from danaco_too.config import wczytaj_konfiguracje
        from danaco_too.revocations import NasluchOdwolan

        hub = EventHub()
        identyfikator = "7d9a1a9e-0000-4000-8000-000000000001"
        odwolywany, inny = hub.subscribe(identyfikator), hub.subscribe("7d9a1a9e-0000-4000-8000-000000000002")
        nasluch = NasluchOdwolan(wczytaj_konfiguracje({}), hub)
        for smiec in ("", "nie-uuid", "7d9a1a9e-0000-4000-8000-0000000000ff"):
            nasluch._odbierz(None, 1, "too_revoke", smiec)
        self.assertFalse(odwolywany.closed.is_set() or inny.closed.is_set())
        nasluch._odbierz(None, 1, "too_revoke", identyfikator.upper() + "\n")
        self.assertTrue(odwolywany.closed.is_set())
        self.assertFalse(inny.closed.is_set())

    async def test_koperta_prywatna_nie_zmienia_licznika(self) -> None:
        hub = EventHub()
        przed = hub.last_seq
        koperta = hub.koperta_prywatna("auth.challenge", "system", {"nonce": "n", "expiresInSeconds": 30})
        self.assertNotIn("seq", koperta)
        self.assertEqual(hub.last_seq, przed)


if __name__ == "__main__":
    unittest.main()
