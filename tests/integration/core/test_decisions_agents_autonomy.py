# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Integracja decyzji (eksport work-decisions), zlecenia, agenci w tle (mock adaptera) i ustawienia autonomii."""

import json
import tempfile
import unittest
from pathlib import Path

from helpers import Srodowisko, odbierz_do, wymagaj_bazy


def eksport(pending: list[dict], resolved: list[dict] | None = None, **sesja) -> dict:
    return {
        "version": 1, "updated_at": "2026-10-14T10:00:00Z",
        "session": {"id": "09ee9d16-0000-4000-8000-000000000001", "account": "admin", "place": "danaco-official/admin",
                    "title": "Decyzja próbna", "status": "czeka-na-decyzje", **sesja},
        "pending": pending, "resolved_recent": resolved or [],
    }


def decyzja(nr: int, **zmiany) -> dict:
    return {"id": f"p{nr}", "kind": "point-acceptance", "point_nr": nr, "title": f"Punkt {nr}", "summary": f"Streszczenie {nr}",
            "irreversible": False, "options": ["accept", "reject"], "created_at": "2026-10-14T09:00:00Z", **zmiany}  # fmt: skip


@wymagaj_bazy
class TestIntegracjaDecyzji(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._d = tempfile.TemporaryDirectory()
        cls.katalog = Path(cls._d.name) / "work-decisions"
        cls.katalog.mkdir()
        cls.s = Srodowisko(decisions_dir=cls.katalog, orders_dir=Path(cls._d.name) / "work-orders").start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls._d.cleanup()

    def zapisz(self, nazwa: str, dane: dict) -> None:
        plik = self.katalog / nazwa
        tymczasowy = plik.with_suffix(".tmp")
        tymczasowy.write_text(json.dumps(dane), encoding="utf-8")
        tymczasowy.replace(plik)  # zapis atomowy jak w hooku

    def lista(self, stan: str = "pending") -> dict:
        return {d["id"]: d for d in self.u.get(f"/api/decisions?status={stan}").json()["items"]}

    def test_nowa_decyzja_trafia_na_liste_i_na_kanal_zdarzen(self) -> None:
        with self.u.otworz_ws() as (ws, _):
            self.zapisz("admin-aaaaaaaa.json", eksport([decyzja(3, summary="Klucz " + "sk" + "-ant-abcdefghijklmnop w streszczeniu")]))
            odpowiedz = self.u.post("/api/decisions/refresh")
            self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
            odebrane = odbierz_do(ws, "notify.created")
        self.assertEqual(odebrane[0]["type"], "decisions.pending")
        self.assertEqual(odebrane[0]["payload"]["id"], "admin-aaaaaaaa:p3")
        self.assertEqual(odebrane[-1]["payload"], {"kind": "decision", "title": "Punkt 3", "refId": "admin-aaaaaaaa:p3"})
        decyzja_api = self.lista()["admin-aaaaaaaa:p3"]
        self.assertEqual((decyzja_api["kind"], decyzja_api["pointNr"], decyzja_api["account"], decyzja_api["place"]),
                         ("point-acceptance", 3, "admin", "danaco-official/admin"))  # fmt: skip
        self.assertNotIn("abcdefghijklmnop", decyzja_api["summary"])  # sekret w streszczeniu zamaskowany

    def test_ponowny_odczyt_tego_samego_pliku_nie_dubluje_powiadomien(self) -> None:
        self.zapisz("admin-bbbbbbbb.json", eksport([decyzja(1)]))
        przed = self.s.uslugi.hub.last_seq
        self.u.post("/api/decisions/refresh")
        po_pierwszym = self.s.uslugi.hub.last_seq
        self.assertEqual(po_pierwszym - przed, 2)  # decisions.pending + notify.created
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.s.uslugi.hub.last_seq, po_pierwszym)

    def test_rozstrzygnieta_decyzja_przechodzi_do_resolved_a_znikajaca_do_withdrawn(self) -> None:
        self.zapisz("admin-cccccccc.json", eksport([decyzja(5), decyzja(6)]))
        self.u.post("/api/decisions/refresh")
        self.assertTrue({"admin-cccccccc:p5", "admin-cccccccc:p6"} <= set(self.lista()))
        self.zapisz("admin-cccccccc.json", eksport([decyzja(6)], [{"id": "p5", "resolution": "accepted", "resolved_at": "2026-10-14T10:30:00Z"}]))
        self.u.post("/api/decisions/refresh")
        self.assertNotIn("admin-cccccccc:p5", self.lista())
        rozstrzygniete = self.lista("resolved")["admin-cccccccc:p5"]
        self.assertEqual(rozstrzygniete["state"], "resolved")
        self.zapisz("admin-cccccccc.json", eksport([]))  # p6 zniknęło bez wpisu w resolved_recent
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.lista("withdrawn")["admin-cccccccc:p6"]["state"], "withdrawn")
        # usunięcie pliku wycofuje oczekujące decyzje
        self.zapisz("admin-dddddddd.json", eksport([decyzja(9)]))
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-dddddddd:p9", self.lista())
        (self.katalog / "admin-dddddddd.json").unlink()
        self.u.post("/api/decisions/refresh")
        self.assertNotIn("admin-dddddddd:p9", self.lista())

    def test_uciety_plik_i_brak_katalogu_nie_wycofuja_decyzji(self) -> None:
        self.zapisz("admin-abababab.json", eksport([decyzja(21)]))
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-abababab:p21", self.lista())
        (self.katalog / "admin-abababab.json").write_text('{"version": 1, "pending": [{"id"', encoding="utf-8")  # zapis w toku
        self.u.post("/api/decisions/refresh")
        self.assertIn("admin-abababab:p21", self.lista(), "ucięty plik nie wycofuje swoich decyzji")
        # brak katalogu eksportu: nic nie jest wycofywane (nie dubluje się też powiadomień po powrocie katalogu)
        przesuniety = self.katalog.with_name(self.katalog.name + "-przesuniety")
        self.katalog.rename(przesuniety)
        try:
            self.assertEqual(self.u.post("/api/decisions/refresh").status_code, 200)
            self.assertIn("admin-abababab:p21", self.lista())
        finally:
            przesuniety.rename(self.katalog)
        self.zapisz("admin-abababab.json", eksport([decyzja(21)]))
        przed = self.s.uslugi.hub.last_seq
        self.u.post("/api/decisions/refresh")
        self.assertEqual(self.s.uslugi.hub.last_seq, przed, "decyzja nie zostaje ogłoszona drugi raz")

    def test_numer_punktu_poza_zakresem_nie_blokuje_innych_plikow(self) -> None:
        self.zapisz("admin-cdcdcdcd.json", eksport([decyzja(2**31)]))
        self.zapisz("admin-efefefef.json", eksport([decyzja(22)]))
        odpowiedz = self.u.post("/api/decisions/refresh")
        self.assertEqual(odpowiedz.status_code, 200, odpowiedz.text)
        self.assertIn("admin-efefefef:p22", self.lista())
        self.assertNotIn("admin-cdcdcdcd:p2147483648", self.lista())

    def test_uszkodzony_plik_nie_psuje_pozostalych(self) -> None:
        (self.katalog / "admin-eeeeeeee.json").write_text("{zepsuty", encoding="utf-8")
        self.zapisz("admin-ffffffff.json", eksport([decyzja(2)]))
        odpowiedz = self.u.post("/api/decisions/refresh")
        self.assertEqual(odpowiedz.status_code, 200)
        self.assertIn("admin-ffffffff:p2", self.lista())
        audyt = self.s.baza.sql("SELECT params_redacted FROM audit_log WHERE action = 'decisions.refresh' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertGreaterEqual(audyt["params_redacted"]["invalid"], 1)

    def test_pokaz_w_sesji_podaje_polecenie_i_zapisuje_znacznik(self) -> None:
        self.zapisz("admin-11111111.json", eksport([decyzja(7), {"id": "e1", "kind": "supervisor-escalation", "title": "Eskalacja"}]))
        self.u.post("/api/decisions/refresh")
        p7 = self.u.post("/api/decisions/admin-11111111:p7/pokaz-w-sesji")
        self.assertEqual(p7.status_code, 200, p7.text)
        self.assertEqual(p7.json()["instruction"], "nadzor-akceptuj 7  albo  nadzor-odrzuc 7 <uwaga>")
        self.assertEqual((p7.json()["account"], p7.json()["pointNr"]), ("admin", 7))
        e1 = self.u.post("/api/decisions/admin-11111111:e1/pokaz-w-sesji")
        self.assertIn("e1", e1.json()["instruction"])
        self.assertIsNotNone(self.s.baza.sql("SELECT shown_at FROM decisions WHERE id = 'admin-11111111:p7'", wartosc=True))
        self.assertEqual(self.u.post("/api/decisions/nie-ma:p1/pokaz-w-sesji").status_code, 404)

    def test_rdzen_tylko_czyta_i_nie_tworzy_skrzynki_odpowiedzi(self) -> None:
        self.u.post("/api/decisions/refresh")
        self.assertFalse((self.katalog / "replies").exists())
        self.assertEqual(self.u.get("/api/decisions?status=zly").status_code, 400)

    def test_obserwator_w_tle_sam_wczytuje_eksporty(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            katalog = Path(d) / "wd"
            katalog.mkdir()
            s = Srodowisko(decisions_dir=katalog, orders_dir=Path(d) / "wo", sync_interval_s=0.2).start()
            try:
                u = s.urzadzenie()
                (katalog / "admin-22222222.json").write_text(json.dumps(eksport([decyzja(4)])), encoding="utf-8")
                s.czekaj(lambda: "admin-22222222:p4" in {x["id"] for x in u.get("/api/decisions").json()["items"]}, limit_s=10)
            finally:
                s.stop()


@wymagaj_bazy
class TestZlecenia(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._d = tempfile.TemporaryDirectory()
        cls.katalog = Path(cls._d.name) / "work-orders"
        cls.katalog.mkdir()
        cls.s = Srodowisko(orders_dir=cls.katalog, decisions_dir=Path(cls._d.name) / "wd").start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls._d.cleanup()

    def test_lista_zlecen_z_eksportu_i_zdarzenie_stanu_agentow(self) -> None:
        dane = {"version": 1, "session": {"id": "s1", "account": "admin"},
                "orders": [{"id": 1, "role": "badacz", "state": "running", "title": "Rozpoznanie", "cost_usd": 0.5}]}  # fmt: skip
        plik = self.katalog / "admin-33333333.json"
        plik.write_text(json.dumps(dane), encoding="utf-8")
        with self.u.otworz_ws() as (ws, _):
            self.assertTrue(self.s.w_petli(self.s.uslugi.orders.odpytaj))
            zdarzenie = odbierz_do(ws, "agents.state")[-1]
            self.assertFalse(self.s.w_petli(self.s.uslugi.orders.odpytaj))  # bez zmian = bez zdarzenia
            dane["orders"][0].update(state="completed", cost_usd=1.25)
            plik.write_text(json.dumps(dane), encoding="utf-8")
            self.assertTrue(self.s.w_petli(self.s.uslugi.orders.odpytaj))
            drugie = odbierz_do(ws, "agents.state")[-1]
        self.assertEqual(zdarzenie["payload"]["items"][0]["state"], "running")
        self.assertEqual(drugie["payload"]["items"][0]["state"], "completed")
        lista = self.u.get("/api/work-orders").json()["items"]
        self.assertEqual(lista, [{"id": "admin-33333333:1", "sessionId": "s1", "account": "admin", "role": "badacz",
                                  "state": "completed", "title": "Rozpoznanie", "costUsd": 1.25}])  # fmt: skip


@wymagaj_bazy
class TestAgenciWTle(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko().start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_start_przekazuje_jedna_liste_parametrow_i_nie_audytuje_zadania(self) -> None:
        odpowiedz = self.u.post("/api/agents", {
            "sessionId": "sesja-a", "agentType": "wykonawca", "task": "TAJNE ZADANIE DLA AGENTA", "role": "wykonawca",
            "effort": "medium", "maxTurns": 120, "budgetUsd": 8, "writeScope": ["/repo/services/core"], "worktree": "wt-1",
        })  # fmt: skip
        self.assertEqual(odpowiedz.status_code, 201, odpowiedz.text)
        self.assertEqual((odpowiedz.json()["sessionId"], odpowiedz.json()["number"], odpowiedz.json()["state"]), ("sesja-a", 1, "pracuje"))
        nazwa, argumenty, dodatkowe = self.s.agenci.wywolania[-1]
        self.assertEqual((nazwa, argumenty), ("start", ("sesja-a", "wykonawca")))
        self.assertEqual(dodatkowe["params"], {"role": "wykonawca", "effort": "medium", "max_turns": 120, "budget_usd": 8.0,
                                               "write_scope": ["/repo/services/core"], "worktree": "wt-1"})  # fmt: skip
        wpisy = json.dumps(self.s.baza.sql("SELECT action, params_redacted::text AS p FROM audit_log WHERE action LIKE 'agents.%'"))
        self.assertNotIn("TAJNE ZADANIE", wpisy)
        self.assertIn("agents.start", wpisy)

    def test_stan_wiadomosc_zatrzymanie(self) -> None:
        self.u.post("/api/agents", {"sessionId": "sesja-b", "agentType": "ogolny", "task": "zadanie"})
        stan = self.u.get("/api/agents/sesja-b/1")
        self.assertEqual((stan.status_code, stan.json()["state"]), (200, "pracuje"))
        self.assertEqual(self.u.post("/api/agents/sesja-b/1/wiadomosc", {"text": "dopisz test"}).status_code, 200)
        zatrzymany = self.u.post("/api/agents/sesja-b/1/zatrzymaj")
        self.assertEqual(zatrzymany.json()["state"], "zatrzymany")
        self.assertEqual([w[0] for w in self.s.agenci.wywolania if w[1] == ("sesja-b", 1)], ["message", "stop"])

    def test_limit_osmiu_agentow_w_sesji(self) -> None:
        for _ in range(8):
            self.assertEqual(self.u.post("/api/agents", {"sessionId": "sesja-c", "agentType": "ogolny", "task": "z"}).status_code, 201)
        dziewiaty = self.u.post("/api/agents", {"sessionId": "sesja-c", "agentType": "ogolny", "task": "z"})
        self.assertEqual((dziewiaty.status_code, dziewiaty.json()["code"]), (409, "E_CONFLICT"))
        self.u.post("/api/agents/sesja-c/3/zatrzymaj")
        self.assertEqual(self.u.post("/api/agents", {"sessionId": "sesja-c", "agentType": "ogolny", "task": "z"}).status_code, 201)

    def test_walidacja_i_uprawnienia(self) -> None:
        self.assertEqual(self.u.post("/api/agents", {"agentType": "ogolny"}).status_code, 400)
        self.assertEqual(self.u.post("/api/agents", {"agentType": "ogolny", "task": "z", "maxTurns": 0}).status_code, 400)
        przegladarka = self.s.urzadzenie("browser")
        self.assertEqual(przegladarka.post("/api/agents", {"agentType": "ogolny", "task": "z"}).status_code, 403)
        self.assertEqual(przegladarka.post("/api/agents/sesja-b/1/wiadomosc", {"text": "x"}).status_code, 403)  # wiadomość: tylko full
        self.assertEqual(przegladarka.post("/api/agents/sesja-b/1/zatrzymaj").status_code, 200)  # zatrzymanie wolno

    def test_agenci_wylaczeni_to_503(self) -> None:
        bez = Srodowisko(agenci=False).start()
        try:
            odpowiedz = bez.urzadzenie().post("/api/agents", {"agentType": "ogolny", "task": "z"})
            self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (503, "E_AGENT_UNAVAILABLE"))
        finally:
            bez.stop()


@wymagaj_bazy
class TestAutonomia(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(default_autonomy=1).start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_lista_zawiera_kategorie_z_planu_i_poziom_domyslny_1(self) -> None:
        dane = self.u.get("/api/autonomy").json()
        self.assertEqual(dane["defaultLevel"], 1)
        kategorie = {k["category"]: k for k in dane["items"]}
        self.assertEqual(len(kategorie), 11)
        self.assertEqual((kategorie["personal_family"]["level"], kategorie["personal_family"]["lockedMaxLevel"]), (1, 3))
        for wylaczona in ("clients_legal", "finance", "commitments", "one_time_codes", "spam", "unknown_sender", "uncertain"):
            self.assertEqual((kategorie[wylaczona]["level"], kategorie[wylaczona]["lockedMaxLevel"]), (0, 0), wylaczona)

    def test_zmiana_poziomu_w_dozwolonych_granicach(self) -> None:
        odpowiedz = self.u.put("/api/autonomy/scheduling", {"level": 2})
        self.assertEqual((odpowiedz.status_code, odpowiedz.json()["level"]), (200, 2), odpowiedz.text)
        kategorie = {k["category"]: k["level"] for k in self.u.get("/api/autonomy").json()["items"]}
        self.assertEqual(kategorie["scheduling"], 2)
        self.assertEqual(self.u.put("/api/autonomy/scheduling", {"level": 0}).json()["level"], 0)
        wpis = self.s.baza.sql("SELECT updated_by FROM autonomy_settings WHERE category = 'scheduling'", wartosc=True)
        self.assertEqual(wpis, f"device:{self.u.id}")

    def test_kategorie_wylaczone_nie_da_sie_podniesc(self) -> None:
        for kategoria in ("finance", "one_time_codes", "commitments"):
            odpowiedz = self.u.put(f"/api/autonomy/{kategoria}", {"level": 1})
            self.assertEqual((odpowiedz.status_code, odpowiedz.json()["code"]), (403, "E_FORBIDDEN"), kategoria)
        self.assertEqual(self.u.put("/api/autonomy/work_admin", {"level": 3}).status_code, 403)  # maksimum 2

    def test_poziom_3_jest_krytyczny_i_odrzucany_do_czasu_klientow_z_biometria(self) -> None:
        odpowiedz = self.u.put("/api/autonomy/personal_family", {"level": 3})
        self.assertEqual(odpowiedz.status_code, 403)
        self.assertIn("biometr", odpowiedz.json()["message"])
        self.assertEqual({k["category"]: k["level"] for k in self.u.get("/api/autonomy").json()["items"]}["personal_family"], 1)
        przegladarka = self.s.urzadzenie("browser")
        self.assertEqual(przegladarka.put("/api/autonomy/personal_family", {"level": 2}).status_code, 403)

    def test_nieznana_kategoria_i_zly_poziom(self) -> None:
        self.assertEqual(self.u.put("/api/autonomy/nie-ma", {"level": 1}).status_code, 404)
        self.assertEqual(self.u.put("/api/autonomy/spam", {"level": 9}).status_code, 400)
        self.assertEqual(self.u.put("/api/autonomy/spam", {}).status_code, 400)

    def test_zdarzenia_odmowy_sa_w_dzienniku_audytowym(self) -> None:
        self.u.put("/api/autonomy/finance", {"level": 1})
        wpis = self.s.baza.sql("SELECT result FROM audit_log WHERE action = 'autonomy.update' AND result LIKE 'error:%' ORDER BY id DESC LIMIT 1", jeden=True)
        self.assertEqual(wpis["result"], "error:E_FORBIDDEN")


if __name__ == "__main__":
    unittest.main()
