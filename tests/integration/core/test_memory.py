# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_memory.py
# Responsibility:   Implements test_memory.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Pamięć długoterminowa: zapis, wyszukiwanie semantyczne po indeksie pgvector, zmiana, usunięcie z cofnięciem."""

import time
import unittest
import uuid
from urllib.parse import quote

from helpers import Environment, require_db


def search(u, query: str, **params) -> dict:
    http_request = "&".join([f"q={quote(query)}"] + [f"{k}={v}" for k, v in params.items()])
    answer = u.get(f"/api/memory/search?{http_request}")
    assert answer.status_code == 200, answer.text
    return answer.json()


@require_db
class TestSemanticMemory(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(embedder="hash").start()
        cls.u = cls.s.device()
        cls.entries = {}
        for key, text in {
            "invoices": "Faktury i płatności klientów rozliczamy do piątku",
            "cake": "Przepis na ciasto drożdżowe z kruszonką",
            "meeting": "Spotkanie zespołu w środę o dziewiątej w biurze",
            "rower": "Przegląd roweru i wymiana łańcucha w serwisie",
        }.items():
            answer = cls.u.post("/api/memory", {"kind": "long_term", "text": text, "source": "test"})
            assert answer.status_code == 201, answer.text
            cls.entries[key] = answer.json()["id"]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_write_returns_entry_and_embedding_goes_to_vector_column(self) -> None:
        line = self.s.database.sql(
            "SELECT embedding_model, vector_dims(embedding) AS dimension, kind, retention_class FROM memory_items WHERE id = $1",
            uuid.UUID(self.entries["invoices"]), one=True,
        )  # fmt: skip
        self.assertEqual((line["embedding_model"], line["dimension"], line["kind"]), ("hash", 1024, "long_term"))
        self.assertEqual(line["retention_class"], "memory_long_term")

    def test_order_hits_i_prog_distance(self) -> None:
        result = search(self.u, "faktury płatności", limit=4, maxDistance=2)
        self.assertEqual(result["mode"], "semantic")
        ids = [w["id"] for w in result["items"]]
        self.assertEqual(ids[0], self.entries["invoices"])  # najbliższy wpis jest pierwszy
        distance = [w["distance"] for w in result["items"]]
        self.assertEqual(distance, sorted(distance))
        self.assertLess(distance[0], 0.5)
        # domyślny próg (0,6) odcina wpisy niezwiązane z zapytaniem
        with_threshold = search(self.u, "faktury płatności")
        self.assertEqual([w["id"] for w in with_threshold["items"]], [self.entries["invoices"]])
        # ostry próg odrzuca nawet najlepsze trafienie, gdy zapytanie jest tylko częściowo zgodne
        self.assertEqual(search(self.u, "faktury rower", maxDistance="0.2")["items"], [])

    def test_other_queries_hit_the_right_entries(self) -> None:
        for query, expected_item in {"ciasto drożdżowe": "cake", "spotkanie zespołu środę biurze": "meeting", "serwis roweru": "rower"}.items():
            with self.subTest(query=query):
                self.assertEqual(search(self.u, query)["items"][0]["id"], self.entries[expected_item])

    def test_content_change_recalculates_embedding(self) -> None:
        next_item = self.u.post("/api/memory", {"kind": "short_term", "text": "Tymczasowa notatka o kawie"}).json()["id"]
        before = self.s.database.sql("SELECT embedding::text AS e FROM memory_items WHERE id = $1", uuid.UUID(next_item), value=True)
        changed = self.u.put(f"/api/memory/{next_item}", {"text": "Notatka o herbacie imbirowej", "confidence": 0.4})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual((changed.json()["text"], changed.json()["confidence"]), ("Notatka o herbacie imbirowej", 0.4))
        after = self.s.database.sql("SELECT embedding::text AS e FROM memory_items WHERE id = $1", uuid.UUID(next_item), value=True)
        self.assertNotEqual(before, after)
        self.assertEqual(search(self.u, "herbacie imbirowej")["items"][0]["id"], next_item)

    def test_write_and_change_validation(self) -> None:
        for data in ({"kind": "long_term", "text": ""}, {"kind": "zly", "text": "x"}, {"kind": "long_term", "text": "x" * 8001},
                     {"kind": "long_term", "text": "x", "confidence": 2}):  # fmt: skip
            with self.subTest(fields=list(data)):
                self.assertEqual(self.u.post("/api/memory", data).status_code, 400)
        self.assertEqual(self.u.put(f"/api/memory/{uuid.uuid4()}", {"text": "x"}).status_code, 404)
        self.assertEqual(self.u.put(f"/api/memory/{self.entries['rower']}", {"confidence": 7}).status_code, 400)
        self.assertEqual(self.u.get("/api/memory/search?q=").status_code, 400)
        self.assertEqual(self.u.get("/api/memory/search?q=x&maxDistance=abc").status_code, 400)


@require_db
class TestDeletionAndRestoration(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(embedder="hash").start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def next_item(self, text: str) -> str:
        return self.u.post("/api/memory", {"kind": "long_term", "text": text}).json()["id"]

    def test_soft_deletion_disappears_from_search_and_is_undoable_via_audit(self) -> None:
        entry = self.next_item("Unikalny wpis o fiołkach alpejskich")
        removed = self.u.delete(f"/api/memory/{entry}")
        self.assertEqual(removed.status_code, 200, removed.text)
        self.assertFalse(removed.json()["hard"])
        audit_id = removed.json()["undoAuditId"]
        self.assertEqual(search(self.u, "fiołkach alpejskich")["items"], [])
        self.assertEqual(self.u.put(f"/api/memory/{entry}", {"text": "x"}).status_code, 404)
        entries = {w["id"]: w for w in self.u.get("/api/audit?limit=10").json()["items"]}
        self.assertTrue(entries[audit_id]["undoable"])
        undone = self.u.post(f"/api/audit/{audit_id}/undo")
        self.assertEqual(undone.status_code, 200, undone.text)
        self.assertEqual(undone.json()["id"], entry)
        self.assertEqual(search(self.u, "fiołkach alpejskich")["items"][0]["id"], entry)
        # drugie cofnięcie tego samego działania jest odrzucone, a wpis nie jest już „cofalny”
        self.assertEqual(self.u.post(f"/api/audit/{audit_id}/undo").status_code, 409)
        self.assertFalse({w["id"]: w for w in self.u.get("/api/audit?limit=10").json()["items"]}[audit_id]["undoable"])

    def test_after_7_days_undo_is_impossible(self) -> None:
        entry = self.next_item("Wpis do przedawnienia")
        audit_id = self.u.delete(f"/api/memory/{entry}").json()["undoAuditId"]
        self.s.database.sql("UPDATE memory_items SET deleted_at = now() - interval '8 days' WHERE id = $1", uuid.UUID(entry))
        answer = self.u.post(f"/api/audit/{audit_id}/undo")
        self.assertEqual((answer.status_code, answer.json()["code"]), (404, "E_NOT_FOUND"))

    def test_hard_deletion_erases_text_and_vector_without_undo(self) -> None:
        entry = self.next_item("Wpis do twardego usunięcia")
        answer = self.u.hard_delete(entry)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual((answer.json()["hard"], "undoAuditId" in answer.json()), (True, False))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(entry), value=True), 0)
        audit_entries = self.s.database.sql("SELECT level, action, undo_token FROM audit_log WHERE action = 'memory.delete_hard'")
        self.assertEqual((audit_entries[-1]["level"], audit_entries[-1]["undo_token"]), ("critical", None))

    def test_hard_deletion_requires_confirmation_from_device(self) -> None:
        entry = self.next_item("Wpis chroniony potwierdzeniem")
        other = self.next_item("Inny wpis")
        attempts = {
            "brak potwierdzenia": self.u.hard_delete(entry, confirm=False),
            "expired": self.u.hard_delete(entry, time=int(time.time()) - 3600),
            "podpis nad innym wpisem": self.u.delete(
                f"/api/memory/{entry}?hard=1",
                data={"confirmation": self.u.confirmation("memory.delete_hard", {"id": other, "hard": True})},
            ),
            "podpis innego działania": self.u.delete(
                f"/api/memory/{entry}?hard=1",
                data={"confirmation": self.u.confirmation("memory.delete", {"id": entry, "hard": True})},
            ),
        }
        for name, answer in attempts.items():
            with self.subTest(name):
                self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"), answer.text)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM memory_items WHERE id = $1", uuid.UUID(entry), value=True), 1)
        self.assertEqual(self.u.hard_delete(entry).status_code, 200)
        # usunięcie miękkie nie wymaga potwierdzenia
        self.assertEqual(self.u.delete(f"/api/memory/{other}").status_code, 200)

    def test_hard_deletion_is_critical_action_only_for_full(self) -> None:
        browser = self.s.device("browser")
        entry = browser.post("/api/memory", {"kind": "short_term", "text": "z przeglądarki"}).json()["id"]
        self.assertEqual(browser.delete(f"/api/memory/{entry}?hard=1").status_code, 403)
        self.assertEqual(browser.delete(f"/api/memory/{entry}").status_code, 200)  # miękkie wolno

    def test_deletion_of_nonexistent_and_double(self) -> None:
        entry = self.next_item("raz")
        self.assertEqual(self.u.delete(f"/api/memory/{entry}").status_code, 200)
        self.assertEqual(self.u.delete(f"/api/memory/{entry}").status_code, 404)
        self.assertEqual(self.u.delete("/api/memory/nie-uuid").status_code, 404)
        self.assertEqual(self.u.post("/api/audit/999999/undo").status_code, 404)

    def test_undo_works_only_for_entries_with_token(self) -> None:
        self.u.get("/api/conversations")
        last = self.u.get("/api/audit?limit=1&action=conversation").json()["items"][0]
        self.assertFalse(last["undoable"])
        self.assertEqual(self.u.post(f"/api/audit/{last['id']}/undo").status_code, 404)


@require_db
class TestMemoryWithoutEmbeddings(unittest.TestCase):
    """Bez skonfigurowanego osadzania wyszukiwanie wraca do trybu tekstowego (pg_trgm), zapis nadal działa."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(embedder="none").start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_text_mode(self) -> None:
        a = self.u.post("/api/memory", {"kind": "process", "text": "Raport tygodniowy wysyłam w poniedziałek"}).json()["id"]
        self.u.post("/api/memory", {"kind": "process", "text": "Zakupy: mleko i chleb"})
        result = search(self.u, "raport")
        self.assertEqual((result["mode"], [w["id"] for w in result["items"]]), ("text", [a]))
        self.assertNotIn("distance", result["items"][0])
        self.assertIsNone(self.s.database.sql("SELECT embedding FROM memory_items WHERE id = $1", uuid.UUID(a), value=True))


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
