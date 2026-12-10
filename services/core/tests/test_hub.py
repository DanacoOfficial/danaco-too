# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_hub.py
# Responsibility:   Implements test_hub.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy centrum zdarzeń: numeracja seq, bufor wznowienia, luka, przepełnienie subskrybenta, odłączanie urządzeń."""

import asyncio
import unittest

from danaco_too.hub import EventHub, ResumeGap


class TestHub(unittest.IsolatedAsyncioTestCase):
    async def test_seq_grows_and_envelope_matches_contract(self) -> None:
        hub = EventHub()
        a = hub.publish("chat.chunk", "c1", {"conversationId": "c1", "index": 0, "text": "x"})
        b = hub.publish("chat.end", "c1", {"conversationId": "c1", "reason": "complete", "chunks": 1}, correlation_id="k1")
        self.assertEqual(b["seq"], a["seq"] + 1)
        self.assertEqual(b["correlationId"], "k1")
        self.assertEqual(b["status"], "ok")
        self.assertEqual(hub.last_seq, b["seq"])
        for envelope in (a, b):
            self.assertTrue({"type", "id", "sessionId", "payload", "status", "timestamp", "seq"} <= set(envelope))

    async def test_unbuffered_events_do_not_get_seq(self) -> None:
        hub = EventHub()
        before = hub.last_seq
        envelope = hub.publish("system.heartbeat", "system", {"time": "t"}, buffered=False)
        self.assertNotIn("seq", envelope)
        self.assertEqual(hub.last_seq, before)
        self.assertEqual(hub.replay_since(before), [])

    async def test_subscriber_gets_live_events(self) -> None:
        hub = EventHub()
        s = hub.subscribe("d1")
        hub.publish("notify.created", "system", {"kind": "job", "title": "t"})
        envelope = await asyncio.wait_for(s.queue.get(), 1)
        self.assertEqual(envelope["type"], "notify.created")
        hub.unsubscribe(s)
        hub.publish("notify.created", "system", {"kind": "job", "title": "u"})
        self.assertTrue(s.queue.empty())
        self.assertEqual(hub.subscribers_count(), 0)

    async def test_resume_returns_tail_from_next_number(self) -> None:
        hub = EventHub()
        start = hub.last_seq
        copies = [hub.publish("notify.created", "system", {"kind": "k", "title": str(i)}) for i in range(5)]
        tail = hub.replay_since(copies[1]["seq"])
        self.assertEqual([k["seq"] for k in tail], [k["seq"] for k in copies[2:]])
        self.assertEqual(hub.replay_since(start), copies)
        self.assertEqual(hub.replay_since(hub.last_seq), [])

    async def test_gap_when_number_from_future_past_or_fell_out_of_buffer(self) -> None:
        hub = EventHub(buffer_size=3)
        first = hub.last_seq
        for i in range(6):
            hub.publish("notify.created", "system", {"kind": "k", "title": str(i)})
        with self.assertRaises(ResumeGap):
            hub.replay_since(hub.last_seq + 10)  # To jest numer z przyszłości (inny proces).
        with self.assertRaises(ResumeGap):
            hub.replay_since(first - 1)  # To jest numer sprzed startu procesu.
        with self.assertRaises(ResumeGap):
            hub.replay_since(first + 1)  # Wypadł z bufora o rozmiarze 3.
        self.assertEqual(len(hub.replay_since(hub.last_seq - 3)), 3)  # To jest numer tuż na granicy bufora.

    async def test_queue_overflow_closes_subscriber_and_does_not_block_others(self) -> None:
        hub = EventHub(queue_limit=3)
        slow, fast = hub.subscribe("d1"), hub.subscribe("d2")
        for i in range(5):
            hub.publish("notify.created", "system", {"kind": "k", "title": str(i)})
            while not fast.queue.empty():
                fast.queue.get_nowait()
        self.assertTrue(slow.overflow)
        self.assertTrue(slow.closed.is_set())
        self.assertFalse(fast.overflow)
        # Zdarzenia nie zginęły: wolny odbiorca wznowi od bufora.
        self.assertEqual(len(hub.replay_since(hub.last_seq - 5)), 5)

    async def test_device_detach_closes_only_its_streams(self) -> None:
        hub = EventHub()
        a1, a2, b = hub.subscribe("A"), hub.subscribe("A"), hub.subscribe("B")
        self.assertEqual(hub.disconnect_device("A"), 2)
        self.assertTrue(a1.closed.is_set() and a2.closed.is_set())
        self.assertFalse(b.closed.is_set())

    async def test_revocation_listener_closes_streams_only_for_valid_identifier(self) -> None:
        from danaco_too.config import load_config
        from danaco_too.revocations import ListenerRevocations

        hub = EventHub()
        identifier = "7d9a1a9e-0000-4000-8000-000000000001"
        revoked, other = hub.subscribe(identifier), hub.subscribe("7d9a1a9e-0000-4000-8000-000000000002")
        listener = ListenerRevocations(load_config({}), hub)
        for junk in ("", "nie-uuid", "7d9a1a9e-0000-4000-8000-0000000000ff"):
            listener._receive(None, 1, "too_revoke", junk)
        self.assertFalse(revoked.closed.is_set() or other.closed.is_set())
        listener._receive(None, 1, "too_revoke", identifier.upper() + "\n")
        self.assertTrue(revoked.closed.is_set())
        self.assertFalse(other.closed.is_set())

    async def test_private_envelope_does_not_change_counter(self) -> None:
        hub = EventHub()
        before = hub.last_seq
        envelope = hub.private_envelope("auth.challenge", "system", {"nonce": "n", "expiresInSeconds": 30})
        self.assertNotIn("seq", envelope)
        self.assertEqual(hub.last_seq, before)

    async def test_broadcast_envelope_is_serialized_once_and_private_one_each_time(self) -> None:
        """Test sprawdza, że koperta z seq ma jeden tekst JSON dla wszystkich gniazd, a koperta prywatna jest serializowana po zmianie."""
        import json

        from danaco_too.ws import _event_data

        hub = EventHub()
        broadcast = hub.publish("queue.changed", "system", {"count": 1})
        first = _event_data(broadcast)
        self.assertIs(_event_data(broadcast), first)
        self.assertEqual(json.loads(first), broadcast)
        private = hub.private_envelope("error", "system", {"code": "E_X"})
        before = _event_data(private)
        private["correlationId"] = "k1"
        self.assertNotEqual(_event_data(private), before)
        self.assertEqual(json.loads(_event_data(private))["correlationId"], "k1")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
