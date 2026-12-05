# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Dziennik audytowy (kto, co, kiedy, skutek — bez treści), retencja (`python -m danaco_too.retention`) i konsola admin."""

import itertools
import json
import os
import subprocess
import sys
import tempfile
import unittest
import uuid
from datetime import UTC, datetime
from pathlib import Path

from helpers import KORZEN, Srodowisko, wymagaj_bazy

SRODOWISKO_PROCESU_BAZOWE = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL") if k in os.environ}


def uruchom_modul(s: Srodowisko, modul: str, *argumenty: str, **env) -> subprocess.CompletedProcess:
    srodowisko = {
        **SRODOWISKO_PROCESU_BAZOWE,
        "PYTHONPATH": f"{KORZEN / 'services/core/src'}:{KORZEN / 'packages/python'}",
        "DANACO_TOO_PG_HOST": s.baza.config.pg_host, "DANACO_TOO_PG_PORT": str(s.baza.config.pg_port),
        "DANACO_TOO_PG_USER": s.baza.config.pg_user, "DANACO_TOO_PG_DATABASE": s.baza.nazwa,
        "PYTHONDONTWRITEBYTECODE": "1", **env,
    }  # fmt: skip
    return subprocess.run([sys.executable, "-m", modul, *argumenty], env=srodowisko, capture_output=True, text=True, timeout=60, check=False)


@wymagaj_bazy
class TestDziennikAudytowy(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_kazde_dzialanie_ma_wpis_kto_co_kiedy_skutek(self) -> None:
        przed = self.s.baza.sql("SELECT coalesce(max(id), 0) FROM audit_log", wartosc=True)
        self.u.post("/api/conversations", {"title": "Tytuł rozmowy"})
        self.u.get("/api/conversations")
        self.u.post("/api/memory", {"kind": "long_term", "text": "TAJNA-TRESC-PAMIECI"})
        self.u.put("/api/autonomy/finance", {"level": 2})  # odmowa
        nowe = self.s.baza.sql("SELECT * FROM audit_log WHERE id > $1 ORDER BY id", przed)
        self.assertEqual([(w["action"], w["result"]) for w in nowe],
                         [("conversation.create", "ok"), ("conversation.list", "ok"), ("memory.write", "ok"),
                          ("autonomy.update", "error:E_FORBIDDEN")])  # fmt: skip
        for w in nowe:
            self.assertEqual(w["actor"], f"device:{self.u.id}")
            self.assertEqual(w["plane"], "command")
            self.assertLessEqual(abs((datetime.now(UTC) - w["ts"]).total_seconds()), 60)
        self.assertEqual([w["level"] for w in nowe], ["change", "read", "change", "change"])

    def test_dziennik_nie_zawiera_tresci_ani_sekretow(self) -> None:
        self.u.post("/api/memory", {"kind": "long_term", "text": "TAJNA-TRESC-PAMIECI-2"})
        rozmowa = self.u.post("/api/conversations", {"title": "TAJNY-TYTUL"}).json()["conversationId"]
        self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": "TAJNA-WIADOMOSC", "clientId": "a-1"})
        self.s.czekaj(lambda: len(self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"]) >= 2)
        self.u.post("/api/agents", {"agentType": "ogolny", "task": "TAJNE-ZADANIE", "sessionId": "a"})
        zrzut = json.dumps(self.s.baza.sql("SELECT actor, plane, action, level, params_redacted::text AS p, approval_id, result, undo_token FROM audit_log"))
        for tajne in ("TAJNA-TRESC", "TAJNY-TYTUL", "TAJNA-WIADOMOSC", "TAJNE-ZADANIE", "BEGIN PRIVATE", "X-Too-Signature"):
            self.assertNotIn(tajne, zrzut)
        wpis_wiadomosci = self.s.baza.sql("SELECT params_redacted, params_hash FROM audit_log WHERE action = 'chat.message' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(wpis_wiadomosci["params_redacted"]["length"], len("TAJNA-WIADOMOSC"))  # tylko długość
        self.assertEqual(len(wpis_wiadomosci["params_hash"]), 32)  # tylko skrót

    def test_lancuch_skrotow_jest_poprawny_po_wielu_zapisach_wspolbieznych(self) -> None:
        import concurrent.futures

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pula:
            list(pula.map(lambda i: self.u.get("/api/conversations"), range(30)))
        self.assertIsNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True))
        wiersze = self.s.baza.sql("SELECT chain_seq, prev_hash, entry_hash FROM audit_log ORDER BY chain_seq")
        self.assertEqual([w["chain_seq"] for w in wiersze], list(range(1, len(wiersze) + 1)))
        for poprzedni, biezacy in itertools.pairwise(wiersze):
            self.assertEqual(biezacy["prev_hash"], poprzedni["entry_hash"])

    def test_lista_audytu_stronicowanie_i_filtr_akcji(self) -> None:
        self.u.post("/api/memory", {"kind": "process", "text": "x"})
        strona = self.u.get("/api/audit?limit=2").json()["items"]
        self.assertEqual(len(strona), 2)
        self.assertGreater(strona[0]["id"], strona[1]["id"])
        starsza = self.u.get(f"/api/audit?limit=2&before={strona[-1]['id']}").json()["items"]
        self.assertTrue(all(w["id"] < strona[-1]["id"] for w in starsza))
        pamiec = self.u.get("/api/audit?limit=50&action=memory.").json()["items"]
        self.assertTrue(pamiec and all(w["action"].startswith("memory.") for w in pamiec))
        self.assertEqual(self.u.get("/api/audit?action=a%25b").status_code, 400)
        self.assertEqual(self.u.get("/api/audit?limit=abc").status_code, 400)
        for wpis in strona:
            self.assertEqual(set(wpis), {"id", "ts", "actor", "plane", "action", "level", "result", "conversationId", "undoable"})

    def test_odmowa_uprawnien_tez_jest_audytowana(self) -> None:
        przegladarka = self.s.urzadzenie("browser")
        przegladarka.post("/api/devices/pairing")
        wpis = self.s.baza.sql("SELECT result, actor FROM audit_log WHERE action = 'device.pair_start' AND result LIKE 'denied:%' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(wpis["result"], "denied:E_FORBIDDEN")
        self.assertEqual(wpis["actor"], f"device:{przegladarka.id}")

    def test_dobowy_skrot_dziennika_zapisywany_poza_baza(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            plik = self.s.w_petli(self.s.uslugi.audit.write_daily_digest, katalog)
            self.assertIsNotNone(plik)
            tresc = Path(plik).read_text(encoding="utf-8")
            self.assertRegex(tresc, r"^[0-9a-f]{64}  wpisow=\d+  dzien=\d{4}-\d{2}-\d{2}\n$")
            ostatni_hash = tresc.split()[0]
            self.assertIn(ostatni_hash, {w["h"] for w in self.s.baza.sql("SELECT encode(entry_hash, 'hex') AS h FROM audit_log")})


@wymagaj_bazy
class TestRetencja(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(retention_assistant_conversation_days=90, retention_third_party_content_days=30).start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def przygotuj(self) -> dict[str, uuid.UUID]:
        sql = self.s.baza.sql
        rozmowa = sql("INSERT INTO conversations (device_id) VALUES ($1) RETURNING id", uuid.UUID(self.u.id), wartosc=True)
        for klasa, dni in (("assistant_conversation", 120), ("assistant_conversation", 10), ("third_party_content", 40),
                           ("third_party_content", 5), ("transcript", 45)):  # fmt: skip
            sql("INSERT INTO messages (conversation_id, role, content, retention_class, created_at) VALUES ($1,'user','x',$2, now() - $3 * interval '1 day')",
                rozmowa, klasa, dni)  # fmt: skip
        pamiec = {}
        for nazwa, rodzaj, dni_utworzenia, usuniety_dni in (("stara_krotkoterminowa", "short_term", 45, None), ("swieza_krotkoterminowa", "short_term", 1, None),
                                                            ("usunieta_dawno", "long_term", 30, 9), ("usunieta_niedawno", "long_term", 30, 2),
                                                            ("dlugoterminowa_do_przegladu", "long_term", 200, None)):  # fmt: skip
            pamiec[nazwa] = sql(
                "INSERT INTO memory_items (kind, source, retention_class, content, created_at, updated_at, deleted_at)"
                " VALUES ($1,'t','c','x', now() - $2 * interval '1 day', now() - $2 * interval '1 day',"
                " CASE WHEN $3::int IS NULL THEN NULL ELSE now() - $3 * interval '1 day' END) RETURNING id",
                rodzaj, dni_utworzenia, usuniety_dni, wartosc=True,
            )  # fmt: skip
        sql("INSERT INTO request_nonces VALUES ($1, 'stary-nonce-0123456789', now() - interval '1 hour')", uuid.UUID(self.u.id))
        sql("INSERT INTO request_nonces VALUES ($1, 'zywy-nonce-01234567890', now() + interval '1 hour')", uuid.UUID(self.u.id))
        sql("INSERT INTO pairing_codes (code_hash, expires_at) VALUES ('\\x01', now() - interval '3 days')")
        sql("INSERT INTO pairing_codes (code_hash, expires_at) VALUES ('\\x02', now() + interval '3 minutes')")
        sql("INSERT INTO jobs (kind, state, finished_at) VALUES ('stare', 'done', now() - interval '60 days'), ('nowe', 'done', now() - interval '1 day'), ('wisi', 'queued', NULL)")
        # odłożone przez reclaim_stale sprzed poprawki: bez finished_at, retencja liczy od run_at (ustalenie „reclaim_stale → deferred bez finished_at”)
        sql("INSERT INTO jobs (kind, state, run_at, created_at) VALUES ('odlozone-stare', 'deferred', now() - interval '60 days', now() - interval '61 days'),"
            " ('odlozone-swieze', 'deferred', now() - interval '1 day', now() - interval '2 days')")  # fmt: skip
        # outbox: zakończone wpisy starsze niż 7 dni są usuwane, oczekujące i świeże zostają (ustalenie „outbox i conversations bez retencji”)
        sql("INSERT INTO outbox (channel, payload, send_at, expires_at, state) VALUES"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'sent'),"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'expired'),"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'cancelled'),"
            " ('notify', '{}', now() - interval '1 day', now() + interval '1 hour', 'sent'),"
            " ('notify', '{}', now() - interval '10 days', now() + interval '1 hour', 'pending')")  # fmt: skip
        # rozmowy: pusta i stara jest usuwana; stara z kosztem w model_usage (CASCADE skasowałby historię), świeża pusta i z wiadomością zostają
        sql("INSERT INTO conversations (device_id, title, updated_at) VALUES ($1, 'pusta-stara', now() - interval '120 days'),"
            " ($1, 'pusta-swieza', now() - interval '1 day'), ($1, 'z-kosztem', now() - interval '120 days')", uuid.UUID(self.u.id))  # fmt: skip
        sql("INSERT INTO model_usage (conversation_id, model_label) SELECT id, 'm' FROM conversations WHERE title = 'z-kosztem'")
        return pamiec

    def test_modul_retention_usuwa_po_okresach_i_zostawia_swieze_dane(self) -> None:
        pamiec = self.przygotuj()
        proba = uruchom_modul(self.s, "danaco_too.retention", "--dry-run")
        self.assertEqual(proba.returncode, 0, proba.stderr)
        liczby = json.loads(proba.stdout)
        self.assertTrue(liczby["dry_run"])
        self.assertEqual((liczby["messages_assistant_conversation"], liczby["messages_third_party_content"], liczby["messages_transcript"]), (1, 1, 1))
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM messages WHERE role = 'user' AND content = 'x'", wartosc=True), 5, "dry-run nic nie usuwa")

        with tempfile.TemporaryDirectory() as katalog_skrotow:
            wynik = uruchom_modul(self.s, "danaco_too.retention", DANACO_TOO_AUDIT_DIGEST_DIR=katalog_skrotow)
        self.assertEqual(wynik.returncode, 0, wynik.stderr)
        liczby = json.loads(wynik.stdout)
        self.assertEqual({k: liczby[k] for k in ("messages_assistant_conversation", "messages_third_party_content", "messages_transcript",
                                                 "memory_deleted", "memory_short_term", "request_nonces", "pairing_codes_expired",
                                                 "jobs_finished", "memory_long_term_review_due", "outbox_finished", "conversations_empty")},
                         {"messages_assistant_conversation": 1, "messages_third_party_content": 1, "messages_transcript": 1,
                          "memory_deleted": 1, "memory_short_term": 1, "request_nonces": 1, "pairing_codes_expired": 1,
                          "jobs_finished": 2, "memory_long_term_review_due": 1, "outbox_finished": 3, "conversations_empty": 1})
        pozostale = self.s.baza.sql("SELECT retention_class, count(*) AS n FROM messages WHERE content = 'x' GROUP BY 1 ORDER BY 1")
        self.assertEqual({w["retention_class"]: w["n"] for w in pozostale}, {"assistant_conversation": 1, "third_party_content": 1})
        zyje = {w["id"] for w in self.s.baza.sql("SELECT id FROM memory_items")}
        self.assertNotIn(pamiec["stara_krotkoterminowa"], zyje)
        self.assertNotIn(pamiec["usunieta_dawno"], zyje)
        for nazwa in ("swieza_krotkoterminowa", "usunieta_niedawno", "dlugoterminowa_do_przegladu"):
            self.assertIn(pamiec[nazwa], zyje, nazwa)  # pamięć długoterminowa tylko do przeglądu, nie kasowana
        self.assertEqual(self.s.baza.sql("SELECT nonce FROM request_nonces WHERE nonce LIKE '%-nonce-%'")[0]["nonce"], "zywy-nonce-01234567890")
        zadania = {w["kind"] for w in self.s.baza.sql("SELECT kind FROM jobs")}
        self.assertEqual(zadania, {"nowe", "wisi", "odlozone-swieze"})
        outbox = {(w["state"], w["wiek"]) for w in self.s.baza.sql("SELECT state, extract(day FROM now() - send_at)::int AS wiek FROM outbox")}
        self.assertEqual(outbox, {("sent", 1), ("pending", 10)})
        rozmowy = {w["title"] for w in self.s.baza.sql("SELECT title FROM conversations WHERE title IS NOT NULL")}
        self.assertEqual(rozmowy, {"pusta-swieza", "z-kosztem"})
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM model_usage WHERE model_label = 'm'", wartosc=True), 1, "historia kosztów zostaje")

    def test_retencja_zapisuje_wpis_audytu_z_liczbami_i_skrot_dobowy(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            wynik = uruchom_modul(self.s, "danaco_too.retention", DANACO_TOO_AUDIT_DIGEST_DIR=katalog)
            self.assertEqual(wynik.returncode, 0, wynik.stderr)
            pliki = sorted(p.name for p in Path(katalog).iterdir())
            self.assertTrue(pliki and all(n.startswith("audit-") and n.endswith(".sha256") for n in pliki), pliki)
        wpis = self.s.baza.sql("SELECT actor, plane, params_redacted FROM audit_log WHERE action = 'retention.run' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual((wpis["actor"], wpis["plane"]), ("system", "system"))
        self.assertIn("messages_assistant_conversation", wpis["params_redacted"])
        self.assertIsNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True))

    def test_blad_uzycia_i_brak_bazy(self) -> None:
        self.assertEqual(uruchom_modul(self.s, "danaco_too.retention", "--zle").returncode, 2)
        bez_bazy = subprocess.run(
            [sys.executable, "-m", "danaco_too.retention"], capture_output=True, text=True, timeout=60, check=False,
            env={**SRODOWISKO_PROCESU_BAZOWE, "PYTHONPATH": f"{KORZEN / 'services/core/src'}:{KORZEN / 'packages/python'}"},
        )  # fmt: skip
        self.assertEqual(bez_bazy.returncode, 1)
        self.assertIn("ApiError", bez_bazy.stderr)


@wymagaj_bazy
class TestKonsolaAdmin(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_pierwsze_urzadzenie_rejestruje_sie_kodem_z_konsoli_admin(self) -> None:
        wynik = uruchom_modul(self.s, "danaco_too.admin", "pair", "--by", "danaco-official")
        self.assertEqual(wynik.returncode, 0, wynik.stderr)
        kod = wynik.stdout.split("Kod rejestracji: ")[1].split()[0]
        self.assertEqual(len(kod), 10)
        from helpers import Urzadzenie

        u = Urzadzenie(self.s, "windows", "danaco-official")
        self.assertEqual(u.zarejestruj(kod).status_code, 201)
        self.assertEqual(u.get("/api/devices").status_code, 200)
        wpis = self.s.baza.sql("SELECT actor, plane FROM audit_log WHERE action = 'device.pair_start' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual((wpis["actor"], wpis["plane"]), ("admin:danaco-official", "system"))
        lista = uruchom_modul(self.s, "danaco_too.admin", "devices")
        self.assertIn("danaco-official", lista.stdout)
        self.assertNotIn(kod, lista.stdout)

    def test_odwolanie_z_konsoli_i_kontrola_lancucha(self) -> None:
        u = self.s.urzadzenie()
        odwolanie = uruchom_modul(self.s, "danaco_too.admin", "revoke", u.id)
        self.assertEqual(odwolanie.returncode, 0, odwolanie.stderr)
        self.assertEqual(u.get("/api/devices").status_code, 403)
        kontrola = uruchom_modul(self.s, "danaco_too.admin", "audit-verify")
        self.assertEqual((kontrola.returncode, "poprawny" in kontrola.stdout), (0, True))
        self.assertEqual(uruchom_modul(self.s, "danaco_too.admin", "nieznane").returncode, 2)
        self.assertEqual(uruchom_modul(self.s, "danaco_too.admin", "revoke", str(uuid.uuid4())).returncode, 1)

    def test_kod_nie_trafia_do_dziennika_audytowego(self) -> None:
        wynik = uruchom_modul(self.s, "danaco_too.admin", "pair")
        kod = wynik.stdout.split("Kod rejestracji: ")[1].split()[0]
        zrzut = json.dumps(self.s.baza.sql("SELECT params_redacted::text AS p, result, actor FROM audit_log"))
        self.assertNotIn(kod, zrzut)


if __name__ == "__main__":
    unittest.main()
