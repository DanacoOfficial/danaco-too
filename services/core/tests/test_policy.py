# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy modułu zasad: poziomy działań, macierz urządzeń, autonomia, treść zewnętrzna = dane."""

import unittest
from typing import ClassVar

from danaco_too import policy
from danaco_too.errors import ApiError
from danaco_too.modele import Device


def urzadzenie(poziom: str) -> Device:
    return Device(id="d", type="android" if poziom == "full" else "browser", name="n", level=poziom, role="none",
                  public_key="k")  # fmt: skip


class TestAutoryzacja(unittest.TestCase):
    def test_kazde_dzialanie_ma_poziom_z_planu(self) -> None:
        for akcja, (poziom, _) in policy.DZIALANIA.items():
            self.assertIn(poziom, ("read", "change", "critical"), akcja)

    def test_urzadzenie_full_moze_wszystko_z_macierzy(self) -> None:
        for akcja in policy.DZIALANIA:
            self.assertEqual(policy.autoryzuj(urzadzenie("full"), akcja), policy.poziom_dzialania(akcja))

    def test_przegladarka_czyta_pisze_do_pamieci_i_rozmawia(self) -> None:
        for akcja in ("conversation.history", "chat.message", "memory.write", "memory.search", "queue.approve"):
            policy.autoryzuj(urzadzenie("browser"), akcja)

    def test_przegladarka_nie_wykonuje_dzialan_krytycznych_ani_zarzadzania(self) -> None:
        for akcja in ("device.revoke", "memory.delete_hard", "autonomy.level3", "device.pair_start", "agents.start",
                      "queue.enqueue", "autonomy.update", "agents.message"):  # fmt: skip
            with self.subTest(akcja=akcja), self.assertRaises(ApiError) as kontekst:
                policy.autoryzuj(urzadzenie("browser"), akcja)
            self.assertEqual(kontekst.exception.code, "E_FORBIDDEN")

    def test_odwolanie_urzadzenia_to_zmiana_bez_potwierdzenia_a_exec_run_jest_krytyczne(self) -> None:
        # odwołanie skradzionego urządzenia nie może czekać na biometrię (tak jak access.revoke); wciąż tylko dla `full`
        self.assertEqual(policy.DZIALANIA["device.revoke"], ("change", True))
        self.assertEqual(policy.DZIALANIA["access.revoke"], ("change", True))
        self.assertEqual(policy.wymagaj_potwierdzenia(urzadzenie("full"), "device.revoke", {}), "none")
        # wykonanie polecenia: klasyfikacja audytu bez trasy HTTP
        self.assertEqual(policy.DZIALANIA["exec.run"], ("critical", True))
        self.assertEqual(policy.poziom_dzialania("exec.run"), "critical")

    def test_dzialania_krytyczne_wymagaja_potwierdzenia(self) -> None:
        for akcja in ("access.add", "memory.delete_hard", "exec.run", "autonomy.level3"):
            with self.subTest(akcja=akcja), self.assertRaises(ApiError) as kontekst:
                policy.wymagaj_potwierdzenia(urzadzenie("full"), akcja, {"id": "x"})
            self.assertEqual(kontekst.exception.code, "E_CONFIRMATION_REQUIRED")

    def test_nieznane_dzialanie_jest_odrzucone(self) -> None:
        with self.assertRaises(ApiError):
            policy.autoryzuj(urzadzenie("full"), "system.wszystko")


class TestAutonomia(unittest.TestCase):
    USTAWIENIE: ClassVar[dict[str, int]] = {"level": 1, "locked_max_level": 2}

    def test_poziom_efektywny_to_minimum_z_blokada(self) -> None:
        self.assertEqual(policy.poziom_efektywny({"level": 3, "locked_max_level": 2}, 1), 2)
        self.assertEqual(policy.poziom_efektywny({"level": 2, "locked_max_level": 0}, 1), 0)
        self.assertEqual(policy.poziom_efektywny(None, 1), 1)

    def test_zmiana_w_granicach_dozwolona(self) -> None:
        self.assertEqual(policy.sprawdz_zmiane_autonomii("work_admin", 2, self.USTAWIENIE, urzadzenie("full")), "autonomy.update")
        policy.sprawdz_zmiane_autonomii("work_admin", 0, self.USTAWIENIE, urzadzenie("full"))

    def test_ponad_maksimum_kategorii_zabroniona(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            policy.sprawdz_zmiane_autonomii("finance", 1, {"level": 0, "locked_max_level": 0}, urzadzenie("full"))
        self.assertEqual(kontekst.exception.code, "E_FORBIDDEN")

    def test_poziom_3_jest_krytyczny_i_w_c1_niedostepny(self) -> None:
        for poziom in ("full", "browser"):
            with self.assertRaises(ApiError) as kontekst:
                policy.sprawdz_zmiane_autonomii("personal_family", 3, {"level": 1, "locked_max_level": 3}, urzadzenie(poziom))
            self.assertEqual(kontekst.exception.code, "E_FORBIDDEN")
            if poziom == "full":
                self.assertIn("biometr", kontekst.exception.message)

    def test_nieznana_kategoria_i_poziom_spoza_zakresu(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            policy.sprawdz_zmiane_autonomii("nie-ma", 1, None, urzadzenie("full"))
        self.assertEqual(kontekst.exception.code, "E_NOT_FOUND")
        with self.assertRaises(ApiError) as kontekst:
            policy.sprawdz_zmiane_autonomii("work_admin", 4, self.USTAWIENIE, urzadzenie("full"))
        self.assertEqual(kontekst.exception.code, "E_BAD_REQUEST")


class TestTrescZewnetrznaToDane(unittest.TestCase):
    def test_wyjscie_z_polem_akcji_jest_podejrzane(self) -> None:
        for obiekt in (
            {"category": "spam", "action": "delete_all"},
            {"classification": {"tool": "bash"}},
            [{"ok": 1}, {"command": "rm -rf /"}],
            {"Action": "x"},
        ):
            with self.subTest(obiekt=obiekt):
                wynik = policy.sprawdz_wyjscie_modelu(obiekt)
                self.assertFalse(wynik.ok)
                self.assertEqual(wynik.powod, "injection_suspected")

    def test_wyjscie_classify_summarize_draft_przechodzi(self) -> None:
        for obiekt in (
            {"category": "scheduling", "urgency": 2, "needs_reply": True, "confidence": 0.9},
            {"summary": "Termin w środę"},
            {"draft": "Dziękuję, potwierdzam."},
        ):
            self.assertTrue(policy.sprawdz_wyjscie_modelu(obiekt).ok)

    def test_tool_use_w_turze_bez_polecenia_wlasciciela_jest_odrzucone(self) -> None:
        # kontrola odrzucania tool_use (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”): tool_use odrzucane TYLKO w turach bez polecenia właściciela (owner_initiated=False)
        zdarzenie = {"type": "assistant", "message": {"content": [{"type": "text", "text": "a"},
                                                                  {"type": "tool_use", "name": "delete", "input": {}}]}}  # fmt: skip
        wynik = policy.sprawdz_zdarzenie_modelu(zdarzenie)
        self.assertEqual((wynik.ok, wynik.powod), (False, "tool_use_rejected"))
        self.assertFalse(policy.sprawdz_zdarzenie_modelu(
            {"type": "assistant", "message": {"content": [{"type": "server_tool_use"}]}}).ok)  # fmt: skip
        self.assertTrue(policy.sprawdz_zdarzenie_modelu({"type": "assistant", "message": {"content": [{"type": "text"}]}}).ok)
        self.assertTrue(policy.sprawdz_zdarzenie_modelu({"type": "result"}).ok)

    def test_tool_use_w_turze_wlasciciela_jest_dozwolone(self) -> None:
        # w turze właściciela model wykonuje polecenia: tool_use przechodzi (rdzeń je wykona)
        zdarzenie = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "mail.send", "input": {}}]}}
        self.assertTrue(policy.sprawdz_zdarzenie_modelu(zdarzenie, owner_initiated=True).ok)
        # wyjście z polami działania też przechodzi w turze właściciela (rozróżnienie po POCHODZENIU tury)
        self.assertTrue(policy.sprawdz_wyjscie_modelu({"action": "delete_all"}, owner_initiated=True).ok)
        self.assertFalse(policy.sprawdz_wyjscie_modelu({"action": "delete_all"}).ok)


if __name__ == "__main__":
    unittest.main()
