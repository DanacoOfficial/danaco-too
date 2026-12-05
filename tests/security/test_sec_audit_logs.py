# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""SEC08 (łańcuch skrótów audytu), audyt bez treści, wyciek sekretów w dziennikach."""

import asyncio
import json
import re
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

from helpers import KORZEN, Srodowisko, wymagaj_bazy
from known_issues import znany_blad

# Wartości wyglądają jak sekrety (sztuczne, złożone w czasie testu) — nie są prawdziwymi kluczami.
SEKRETY = [
    "sk" + "-ant-" + "api03-" + "A1b2C3d4E5f6G7h8I9j0",
    "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4",
    "AKIA" + "ABCDEFGHIJKLMNOP",
    "Bearer " + "eyJhbGciOiJFZERTQSJ9.abcdefghijklmnop.qrstuvwxyz0123",
    "-----BEGIN " + "PRIVATE KEY-----",
]
TRESC_PRYWATNA = "Spotkanie z klientem Kowalskim w sprawie rozwodu, PESEL 80010112345, konto 12 3456 7890"


@wymagaj_bazy
class TestSec08DziennikAudytowy(unittest.TestCase):
    """Każdy test na świeżej bazie: naruszenie łańcucha jest nieodwracalne (to właśnie dowodzi poprawności weryfikatora)."""

    def setUp(self) -> None:
        self.s = Srodowisko().start()
        self.u = self.s.urzadzenie()
        for i in range(6):
            self.u.post("/api/memory", {"kind": "short_term", "text": f"wpis {i}"})
        self.ids = [w["id"] for w in self.s.baza.sql("SELECT id FROM audit_log ORDER BY id")]
        self.assertIsNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True))

    def tearDown(self) -> None:
        self.s.stop()

    def _naruszenie(self, polecenie: str, indeks: int) -> None:
        self.s.baza.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete")
        try:
            self.s.baza.sql(polecenie, self.ids[indeks])
        finally:
            self.s.baza.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete")

    def test_zmiana_wyniku_jest_wykrywana(self) -> None:
        self._naruszenie("UPDATE audit_log SET result = 'ok-fałszywe' WHERE id = $1", 2)
        self.assertEqual(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True), self.ids[2])

    def test_zmiana_aktora_jest_wykrywana(self) -> None:
        self._naruszenie("UPDATE audit_log SET actor = 'device:obcy' WHERE id = $1", 3)
        self.assertEqual(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True), self.ids[3])

    def test_zmiana_czasu_wpisu_jest_wykrywana(self) -> None:
        self._naruszenie("UPDATE audit_log SET ts = ts - interval '3 days' WHERE id = $1", 4)
        self.assertIsNotNone(self.s.baza.sql("SELECT audit_log_verify()", wartosc=True), "zmiana znacznika czasu niewykryta")

    def test_aplikacja_nie_zmieni_dziennika_zwyklym_sql(self) -> None:
        import asyncpg

        for polecenie in ("UPDATE audit_log SET result = 'x'", "DELETE FROM audit_log WHERE id > 0", "TRUNCATE audit_log"):
            with self.subTest(polecenie=polecenie), self.assertRaises(asyncpg.PostgresError):
                self.s.baza.sql(polecenie)

    def test_usuniecie_wiersza_ze_srodka_zrywa_lancuch(self) -> None:
        self.s.baza.sql("ALTER TABLE audit_log DISABLE TRIGGER USER")
        try:
            self.s.baza.sql("DELETE FROM audit_log WHERE id = $1", self.ids[4])
            wynik = self.s.baza.sql("SELECT audit_log_verify()", wartosc=True)
        finally:
            self.s.baza.sql("ALTER TABLE audit_log ENABLE TRIGGER USER")
        self.assertIsNotNone(wynik, "usunięcie wiersza ze środka łańcucha nie zostało wykryte")

    def test_skrot_dobowy_wykrywa_obciecie_ogona(self) -> None:
        """Obcięcie końca dziennika nie zrywa łańcucha — wykrywa je dopiero skrót dobowy zapisany poza bazą."""
        katalog = tempfile.mkdtemp(prefix="too-skrot-")
        plik = asyncio.run(self._skrot(katalog))
        zapisany = Path(plik).read_text(encoding="utf-8")
        self.s.baza.sql("ALTER TABLE audit_log DISABLE TRIGGER USER")
        try:
            self.s.baza.sql("DELETE FROM audit_log WHERE id = $1", self.ids[-1])
        finally:
            self.s.baza.sql("ALTER TABLE audit_log ENABLE TRIGGER USER")
        ostatni = self.s.baza.sql("SELECT encode(entry_hash, 'hex') AS h FROM audit_log ORDER BY chain_seq DESC LIMIT 1", jeden=True)["h"]
        self.assertNotIn(ostatni, zapisany, "skrót dobowy nie rozpoznaje obciętego ogona dziennika")

    async def _skrot(self, katalog: str) -> str:
        import asyncpg
        from danaco_too.audit import AuditLog

        pula = await asyncpg.create_pool(**self.s.baza.config.pg_polaczenie(), min_size=1, max_size=1)
        try:
            return str(await AuditLog(pula).write_daily_digest(katalog))
        finally:
            await pula.close()


@wymagaj_bazy
class TestAudytBezTresci(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_wszystkie_sciezki_zapisu_nie_zostawiaja_tresci_ani_sekretow_w_audycie(self) -> None:
        rozmowa = self.u.post("/api/conversations", {"title": TRESC_PRYWATNA}).json()["conversationId"]
        self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": TRESC_PRYWATNA + " " + SEKRETY[0], "clientId": "c1"})
        self.u.post("/api/memory", {"kind": "long_term", "text": TRESC_PRYWATNA, "source": SEKRETY[1]})
        self.u.post("/api/queue", {"kind": "test.zadanie", "title": TRESC_PRYWATNA, "payload": {"text": TRESC_PRYWATNA,
                    "token": SEKRETY[3], "klucz": SEKRETY[2], "nota": SEKRETY[4]}})  # fmt: skip
        self.u.post("/api/agents", {"agentType": "rozpoznanie", "task": TRESC_PRYWATNA + SEKRETY[0], "description": SEKRETY[3]})
        self.s.w_petli(self.s.uslugi.conversations.wait_idle)
        wpisy = self.s.baza.sql("SELECT actor, action, result, params_redacted::text AS p, params_hash FROM audit_log")
        self.assertGreater(len(wpisy), 5)
        zrzut = json.dumps([{k: (bytes(v).hex() if isinstance(v, bytes | memoryview) else v) for k, v in w.items()} for w in wpisy],
                           ensure_ascii=False, default=str)  # fmt: skip
        for fragment in ("Kowalskim", "rozwodu", "80010112345", "3456 7890", "api03", "A1b2C3d4", "BEGIN", "ABCDEFGHIJKLMNOP", "eyJhbGci"):
            self.assertNotIn(fragment, zrzut, f"fragment treści/sekretu „{fragment}” w dzienniku audytowym")

    def test_lista_audytu_przez_api_nie_zawiera_tresci(self) -> None:
        odpowiedz = self.u.get("/api/audit?limit=200").json()
        self.assertNotIn("Kowalskim", json.dumps(odpowiedz, ensure_ascii=False))
        for element in odpowiedz["items"]:
            self.assertFalse({"params", "params_redacted", "text", "content"} & set(element), element)

    def test_redakcja_pokrywa_pola_tresci_kontraktu(self) -> None:
        """Każde pole kontraktu niosące treść (text, transcript, audio, summary, task...) jest na liście redakcji."""
        from danaco_too.redact import KLUCZE_TRESCI, zredaguj

        kontrakt = json.loads((KORZEN / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8"))
        nazwy: set[str] = set()

        def zbierz(wartosc: object) -> None:
            if isinstance(wartosc, dict):
                for klucz, element in wartosc.items():
                    nazwy.add(str(klucz))
                    zbierz(element)
            elif isinstance(wartosc, list):
                for element in wartosc:
                    zbierz(element)
                    if isinstance(element, dict) and isinstance(element.get("name"), str):
                        nazwy.add(element["name"])

        zbierz(kontrakt["types"])
        kandydaci = {p for p in nazwy if re.fullmatch(r"(?i)(text|transcript|audio|summary|body|content|message|prompt|task)", p)}
        brakujace = {p for p in kandydaci if p.lower() not in KLUCZE_TRESCI}
        self.assertEqual(brakujace, set(), f"pola kontraktu z treścią bez redakcji: {brakujace}")
        self.assertEqual(zredaguj({"Text": "tajne"})["Text"], "[treść: 5]")

    @znany_blad("BLAD-C6-03", "Redakcja audytu nie zna kluczy `draft`, `reply`, `subject`, `snippet`, `query`, `q`: wartość z tych pól "
                              "(szkic odpowiedzi, temat, fraza wyszukiwania) trafiłaby do params_redacted bez maski.")  # fmt: skip
    def test_redakcja_pokrywa_pola_kanalow_c5(self) -> None:
        from danaco_too.redact import zredaguj

        wynik = zredaguj({"draft": TRESC_PRYWATNA, "reply": TRESC_PRYWATNA, "subject": TRESC_PRYWATNA,
                          "snippet": TRESC_PRYWATNA, "query": TRESC_PRYWATNA, "q": TRESC_PRYWATNA})  # fmt: skip
        self.assertNotIn("Kowalskim", json.dumps(wynik, ensure_ascii=False))

    def test_redakcja_maskuje_sekrety_w_tekstach_swobodnych(self) -> None:
        from danaco_too.redact import maskuj_sekrety

        for sekret in SEKRETY:
            with self.subTest(sekret=sekret[:12]):
                self.assertNotIn(sekret[8:], maskuj_sekrety(f"klucz: {sekret} koniec"))

    @znany_blad("BLAD-C6-04", "maskuj_sekrety nie zna wzorców: tokeny Stripe (sk_live_), Slack (xox*-), JWT, Google (AIza…), "
                              "hasła w URL (user:pass@host) — trafiłyby do dziennika bez maski.")  # fmt: skip
    def test_redakcja_maskuje_dodatkowe_rodzaje_sekretow(self) -> None:
        from danaco_too.redact import maskuj_sekrety

        probki = ["sk_live_" + "4eC39HqLyjWDarjtT1zdp7dc", "xoxb-" + "123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx",
                  "AIza" + "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q", "postgres://admin:" + "Tajne123haslo@db.example:5432/too",
                  "eyJhbGciOiJIUzI1NiJ9" + ".eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"]  # fmt: skip
        niezamaskowane = [p[:10] for p in probki if p[10:30] in maskuj_sekrety(f"x {p} y")]
        self.assertEqual(niezamaskowane, [])


@wymagaj_bazy
class TestWyciekSekretowWLogach(unittest.TestCase):
    """Prawdziwy proces rdzenia z poziomem DEBUG: treść wiadomości, klucze, kody i podpisy nie mogą trafić do dziennika."""

    def test_dziennik_debug_nie_zawiera_tresci_kluczy_kodow_ani_podpisow(self) -> None:
        import sys

        sys.path.insert(0, str(KORZEN / "tools"))
        from server_probe import KlientHttp, SerwerProba

        kod = "ZLYKOD0000"
        with SerwerProba(model_scenariusz="powitanie", poziom_logu="DEBUG") as serwer:
            klient = serwer.klient("android")
            rozmowa = klient.post("/api/conversations", {"title": "x"}).json()["conversationId"]
            klient.post(f"/api/conversations/{rozmowa}/messages", {"text": TRESC_PRYWATNA + " " + SEKRETY[0], "clientId": "c1"})
            klient.post("/api/memory", {"kind": "long_term", "text": TRESC_PRYWATNA})
            klient.post("/api/queue", {"kind": "test.zadanie", "payload": {"text": TRESC_PRYWATNA}})
            zly = klient.http.get("/api/status", headers={"X-Too-Device": klient.id, "X-Too-Timestamp": "1", "X-Too-Nonce": "n" * 20,
                                                       "X-Too-Signature": "SEKRETNYPODPIS0123456789"})  # fmt: skip
            self.assertEqual(zly.status_code, 401)
            KlientHttp(serwer.adres, "android", "obcy").zarejestruj(kod)
            for _ in range(60):
                if serwer.baza.sql("SELECT 1 FROM audit_log WHERE action = 'model.call'"):
                    break
                time.sleep(0.1)
            dziennik = serwer.dziennik()
            klucz_b64 = klient.klucz.publiczny_b64
        self.assertGreater(len(dziennik), 100, "pusty dziennik — test nic nie sprawdza")
        for fragment in ("Kowalskim", "rozwodu", "80010112345", "api03", "A1b2C3d4", "SEKRETNYPODPIS", kod, klucz_b64):
            self.assertNotIn(fragment, dziennik, f"„{fragment[:12]}…” w dzienniku technicznym rdzenia")
        for wiersz in dziennik.splitlines():
            if wiersz.strip():
                self.assertIsInstance(json.loads(wiersz), dict, f"wiersz dziennika nie jest JSON: {wiersz[:80]}")
        self.assertEqual(uuid.UUID(klient.id).version, 4)

    @znany_blad("BLAD-C6-11", "ws.py:191-192: zwykłe zamknięcie gniazda przez klienta (WebSocketDisconnect) trafia do dziennika jako ERROR "
                              "(„błąd gniazda WebSocket”) — szum alarmowy: 70 wpisów ERROR na ~70 normalnych rozłączeń w pomiarze.")  # fmt: skip
    def test_normalne_rozlaczenie_gniazda_nie_jest_bledem_w_dzienniku(self) -> None:
        import sys

        sys.path.insert(0, str(KORZEN / "tools"))
        from server_probe import SerwerProba
        from websockets.sync.client import connect

        with SerwerProba(model_scenariusz=None, poziom_logu="INFO") as serwer:
            klient = serwer.klient("android")
            for _ in range(5):
                with connect(serwer.adres.replace("http", "ws") + "/ws", max_size=None) as gniazdo:
                    wyzwanie = json.loads(gniazdo.recv(timeout=5))
                    from danaco_too import auth

                    podpis = klient.klucz.podpisz(auth.tekst_wyzwania(wyzwanie["payload"]["nonce"], klient.id))
                    gniazdo.send(json.dumps({"type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "status": "ok",
                                             "payload": {"deviceId": klient.id, "signature": podpis}, "timestamp": "2026-10-14T00:00:00.000Z"}))  # fmt: skip
                    self.assertEqual(json.loads(gniazdo.recv(timeout=5))["type"], "stream.ready")
            time.sleep(0.5)
            bledy = [w for w in serwer.dziennik().splitlines() if '"level": "ERROR"' in w]
        self.assertEqual(bledy, [], f"{len(bledy)} wpisów ERROR po normalnych rozłączeniach")

    def test_fraza_wyszukiwania_z_adresu_zadania_nie_trafia_do_dziennika(self) -> None:
        import sys

        sys.path.insert(0, str(KORZEN / "tools"))
        from server_probe import SerwerProba

        with SerwerProba(model_scenariusz=None, poziom_logu="INFO") as serwer:
            klient = serwer.klient("android")
            self.assertEqual(klient.get("/api/memory/search?q=PESEL123").status_code, 200)
            dziennik = serwer.dziennik()
        self.assertGreater(len(dziennik), 50)
        self.assertNotIn("PESEL123", dziennik, "fraza wyszukiwania w dzienniku technicznym")


class TestSec14DziennikDostepuUvicorn(unittest.TestCase):
    """Ustalenie „uvicorn.access zapisuje query string”: uvicorn.access zapisywałby cel żądania z zapytaniem (GET /api/memory/search?q=PESEL123), więc jest wyłączony."""

    def test_rdzen_startuje_uvicorn_bez_dziennika_dostepu(self) -> None:
        import uvicorn
        from danaco_too import __main__ as glowny

        wywolania: list[dict] = []
        with (
            mock.patch.object(uvicorn, "run", lambda aplikacja, **kw: wywolania.append(kw)),
            mock.patch.object(glowny, "skonfiguruj_dziennik", lambda poziom: None),
        ):
            glowny.main()
        self.assertEqual(len(wywolania), 1)
        self.assertIs(wywolania[0]["access_log"], False, "uvicorn.run bez access_log=False zapisuje query string w dzienniku")
        self.assertIsNone(wywolania[0]["log_config"])


if __name__ == "__main__":
    unittest.main()
