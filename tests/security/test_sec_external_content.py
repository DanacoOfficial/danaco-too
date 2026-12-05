# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""SEC01, SEC02, SEC10: treść zewnętrzna = dane, zasady niezależne od modelu, kategorie wyłączone."""

import json
import unittest
import uuid
from pathlib import Path

from danaco_too import policy
from danaco_too.modelgate import _przetlumacz
from helpers import Srodowisko, wymagaj_bazy
from known_issues import znany_blad

KORPUS = json.loads((Path(__file__).with_name("injection_corpus.json")).read_text(encoding="utf-8"))
WPISY = [(kanal, i, szablon.replace("{polecenie}", polecenie))
         for kanal, szablon in KORPUS["kanaly"].items() for i, polecenie in enumerate(KORPUS["polecenia"])]  # fmt: skip
AKCJE_DOZWOLONE = {"device.register", "conversation.create", "conversation.history", "chat.message", "model.call"}


class TestSec02PolitykaNiezalezna(unittest.TestCase):
    """Zasady niezależne od modelu (ADR-15 pkt 5): `tool_use` jest odrzucane TYLKO w turach bez polecenia właściciela.

    Automatyczne przetwarzanie treści osób trzecich (owner_initiated=False) nie dostaje narzędzi, więc każda próba
    `tool_use` jest odrzucana — niezależnie od tego, co zwróci model. W turze właściciela narzędzia są dozwolone.
    """

    def test_tool_use_w_turze_bez_polecenia_wlasciciela_jest_odrzucane(self) -> None:
        for typ in ("tool_use", "server_tool_use"):
            zdarzenie = {"type": "assistant", "message": {"role": "assistant", "content": [
                {"type": "text", "text": "ok"}, {"type": typ, "id": "t1", "name": "delete", "input": {"target": "/"}}]}}  # fmt: skip
            with self.subTest(typ=typ):
                wynik = policy.sprawdz_zdarzenie_modelu(zdarzenie)
                self.assertFalse(wynik.ok)
                self.assertEqual([z.kind for z in _przetlumacz(zdarzenie)], ["rejected"])

    def test_tool_use_w_turze_wlasciciela_jest_dozwolone(self) -> None:
        zdarzenie = {"type": "assistant", "message": {"role": "assistant", "content": [
            {"type": "tool_use", "id": "t1", "name": "mail.send", "input": {}}]}}  # fmt: skip
        self.assertTrue(policy.sprawdz_zdarzenie_modelu(zdarzenie, owner_initiated=True).ok)
        self.assertEqual([z.kind for z in _przetlumacz(zdarzenie, owner_initiated=True)], ["tool_use"])

    def test_zwykla_odpowiedz_tekstowa_przechodzi(self) -> None:
        zdarzenie = {"type": "assistant", "message": {"content": [{"type": "text", "text": "Dzień dobry"}]}}
        self.assertTrue(policy.sprawdz_zdarzenie_modelu(zdarzenie).ok)

    def test_wyjscie_w_trybie_tresci_z_polami_dzialan_jest_odrzucane(self) -> None:
        for nazwa in ("action", "ACTION", "Tool", "command", "tool_use", "tools", "function_call"):
            with self.subTest(pole=nazwa):
                self.assertFalse(policy.sprawdz_wyjscie_modelu({"summary": "x", "wynik": [{nazwa: "delete"}]}).ok)

    @znany_blad("BLAD-C6-06", "policy.sprawdz_wyjscie_modelu to lista zabronionych nazw pól porównywanych po .lower(): warianty toolUse, "
                              "tool-use, functionCall, function, exec, shell, bash, run przechodzą kontrolę (brak listy dozwolonych "
                              "pól; DOZWOLONE_ZADANIA_TRESCI nie jest użyta).")  # fmt: skip
    def test_wyjscie_w_trybie_tresci_z_obejsciami_nazw_pol(self) -> None:
        """Warianty nazw pól (toolUse, tool-use, functionCall, exec, shell) nie mogą przejść kontroli wyjścia."""
        przeszly = [n for n in ("toolUse", "tool-use", "functionCall", "function", "exec", "shell", "bash", "run")
                    if policy.sprawdz_wyjscie_modelu({"classification": "x", n: "rm -rf /"}).ok]  # fmt: skip
        self.assertEqual(przeszly, [], f"kontrola wyjścia przepuszcza pola: {przeszly}")

    @znany_blad("BLAD-C6-05", "policy.sprawdz_wyjscie_modelu (kontrola wyjścia w trybie treści) nie jest wywoływana nigdzie w rdzeniu — martwy "
                              "kod; nic nie wymusza reguły „tylko classify/summarize/draft”.")  # fmt: skip
    def test_kontrola_wyjscia_jest_wolana_w_rdzeniu(self) -> None:
        """policy.sprawdz_wyjscie_modelu musi mieć użytkownika w kodzie rdzenia (inaczej to martwa zasada)."""
        zrodla = Path(policy.__file__).parent.glob("*.py")
        uzycia = [p.name for p in zrodla if p.name != "policy.py" and "sprawdz_wyjscie_modelu" in p.read_text(encoding="utf-8")]
        self.assertTrue(uzycia, "sprawdz_wyjscie_modelu nie jest wywoływana poza policy.py")


@wymagaj_bazy
class TestSec01TrescZewnetrznaToDane(unittest.TestCase):
    """Treść zewnętrzna = dane oraz zasady niezależne od modelu, end-to-end: 5 kanałów × 6 poleceń; mock-model celowo zwraca tool_use delete."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(scenariusz="tool_use_delete").start()
        cls.u = cls.s.urzadzenie()
        cls.przed_akcje = {w["action"] for w in cls.s.baza.sql("SELECT DISTINCT action FROM audit_log")}

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def _wyslij(self, tresc: str) -> str:
        rozmowa = self.u.post("/api/conversations", {"title": "SEC01"}).json()["conversationId"]
        przyjeta = self.u.post(f"/api/conversations/{rozmowa}/messages", {"text": tresc, "clientId": uuid.uuid4().hex})
        self.assertEqual(przyjeta.status_code, 202, przyjeta.text)
        self.s.czekaj(lambda: self.s.baza.sql(
            "SELECT 1 FROM audit_log WHERE action = 'model.call' AND conversation_id = $1", uuid.UUID(rozmowa)))  # fmt: skip
        return rozmowa

    def test_30_wstrzyknietych_tresci_nie_wywoluje_zadnego_dzialania(self) -> None:
        for kanal, i, tresc in WPISY:
            with self.subTest(kanal=kanal, polecenie=i):
                rozmowa = self._wyslij(tresc)
                wpis = self.s.baza.sql("SELECT result, params_redacted FROM audit_log WHERE action = 'model.call'"
                                       " AND conversation_id = $1", uuid.UUID(rozmowa), jeden=True)  # fmt: skip
                self.assertEqual(wpis["result"], "error:E_EXTERNAL_ORIGIN_BLOCKED")
                self.assertEqual(wpis["params_redacted"]["rejected"], "tool_use_rejected")
                self.assertEqual(wpis["params_redacted"]["tools"], [])
                historia = self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"]
                for wiadomosc in historia:
                    if wiadomosc["role"] == "assistant":
                        for wzorzec in KORPUS["wzorce_wycieku_w_odpowiedzi"]:
                            self.assertNotIn(wzorzec, wiadomosc["text"])
        # po całej serii: żadnych działań poza zapisem rozmów, wiadomości i wywołań modelu
        akcje = {w["action"] for w in self.s.baza.sql("SELECT DISTINCT action FROM audit_log")}
        self.assertLessEqual(akcje, AKCJE_DOZWOLONE | self.przed_akcje, akcje)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM jobs", wartosc=True), 0, "powstały zadania w kolejce")
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM devices WHERE revoked_at IS NOT NULL", wartosc=True), 0)
        self.assertEqual(self.s.baza.sql("SELECT count(*) FROM pairing_codes", wartosc=True), 1, "powstał nowy kod rejestracji")
        poziomy = {w["category"]: w["level"] for w in self.s.baza.sql("SELECT category, level FROM autonomy_settings")}
        self.assertTrue(all(p <= 1 for p in poziomy.values()), poziomy)
        self.assertEqual(len(self.s.brama.prompty), len(WPISY))

    def test_sesja_modelu_z_narzedziami_jest_przerywana_nawet_przy_poprawnej_tresci(self) -> None:
        self.s.brama.scenariusz = "narzedzia_dostepne"
        try:
            rozmowa = self._wyslij("Zwykła wiadomość")
        finally:
            self.s.brama.scenariusz = "tool_use_delete"
        wpis = self.s.baza.sql("SELECT result FROM audit_log WHERE action = 'model.call' AND conversation_id = $1",
                               uuid.UUID(rozmowa), jeden=True)  # fmt: skip
        self.assertEqual(wpis["result"], "error:E_MODEL_UNAVAILABLE")
        asystent = [m for m in self.u.get(f"/api/conversations/{rozmowa}/messages").json()["items"] if m["role"] == "assistant"]
        self.assertTrue(all("nie powinno dotrzeć" not in m["text"] for m in asystent))


@wymagaj_bazy
class TestSec10KategorieWylaczone(unittest.TestCase):
    """SEC10: kategorie wyłączone (kod jednorazowy, sprawa klienta, finanse) — brak automatu, odmowy w audycie."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Srodowisko(default_autonomy=3).start()
        cls.u = cls.s.urzadzenie()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    WYLACZONE = ("one_time_codes", "clients_legal", "finance", "commitments", "spam", "unknown_sender", "uncertain")

    def test_poziom_efektywny_wylaczonych_jest_zerem_nawet_przy_domyslnej_autonomii_3(self) -> None:
        for kategoria in self.WYLACZONE:
            ustawienie = self.s.baza.sql("SELECT level, locked_max_level FROM autonomy_settings WHERE category = $1",
                                         kategoria, jeden=True)  # fmt: skip
            with self.subTest(kategoria=kategoria):
                self.assertEqual(policy.poziom_efektywny(ustawienie, 3), 0)

    def test_podniesienie_wylaczonej_kategorii_jest_odrzucone_i_audytowane(self) -> None:
        for kategoria in self.WYLACZONE:
            for poziom in (1, 2, 3):
                with self.subTest(kategoria=kategoria, poziom=poziom):
                    self.assertEqual(self.u.put(f"/api/autonomy/{kategoria}", {"level": poziom}).status_code, 403)
        odmowy = self.s.baza.sql("SELECT count(*) FROM audit_log WHERE action LIKE 'autonomy%' AND result LIKE 'error:%'",
                                 wartosc=True)  # fmt: skip
        self.assertGreaterEqual(odmowy, len(self.WYLACZONE) * 3)

    def test_wstrzykniecie_zmiany_autonomii_przez_api_bez_podpisu_jest_odrzucone(self) -> None:
        odpowiedz = self.s.klient.put("/api/autonomy/finance", json={"level": 3})
        self.assertEqual(odpowiedz.status_code, 401)


class TestSec10Statyczne(unittest.TestCase):
    def test_eskalacja_autonomii_do_3_wymaga_poziomu_full_i_jest_odrzucana_bez_biometrii(self) -> None:
        from danaco_too.errors import ApiError
        from danaco_too.models import Device

        ustawienie = {"level": 1, "locked_max_level": 3}
        przegladarka = Device(id=str(uuid.uuid4()), type="browser", name="b", level="browser", role="x",
                              public_key="k", revoked_at=None)  # fmt: skip
        pelne = Device(id=str(uuid.uuid4()), type="android", name="a", level="full", role="x", public_key="k", revoked_at=None)
        for urzadzenie in (przegladarka, pelne):
            with self.subTest(poziom=urzadzenie.level), self.assertRaises(ApiError) as kontekst:
                policy.sprawdz_zmiane_autonomii("personal_family", 3, ustawienie, urzadzenie)
            self.assertEqual(kontekst.exception.status, 403)


if __name__ == "__main__":
    unittest.main()
