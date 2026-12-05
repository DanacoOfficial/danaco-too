# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zgodność tras rdzenia z contracts/schemas/contract.json: każda trasa HTTP jest w kontrakcie i odwrotnie; kody błędów istnieją."""

import json
import re
import unittest
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[3]
KONTRAKT = json.loads((KORZEN / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8"))
ZRODLA = sorted((KORZEN / "services" / "core" / "src" / "danaco_too").rglob("*.py"))

try:
    from danaco_too.application import utworz_aplikacje
    from starlette.routing import Route, WebSocketRoute

    BRAK = None
except (ImportError, RuntimeError) as blad:
    BRAK = blad


def trasy_kontraktu() -> set[tuple[str, str]]:
    wynik = set()
    for zdarzenie in KONTRAKT["events"]:
        if "route" in zdarzenie:
            metoda, sciezka = zdarzenie["route"].split(" ", 1)
            wynik.add((metoda, sciezka))
    return wynik


class TestTrasyKontraktu(unittest.TestCase):
    @unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
    def test_trasy_aplikacji_sa_dokladnie_trasami_kontraktu(self) -> None:
        aplikacja = utworz_aplikacje()
        z_aplikacji = set()
        for trasa in aplikacja.routes:
            if isinstance(trasa, Route):
                sciezka = re.sub(r"\{(\w+):\w+\}", r"{\1}", trasa.path)  # {nr:int} → {nr}
                z_aplikacji |= {(m, sciezka) for m in trasa.methods if m not in {"HEAD", "OPTIONS"}}
            else:
                self.assertIsInstance(trasa, WebSocketRoute)
                self.assertEqual(trasa.path, "/ws")
        self.assertEqual(z_aplikacji - trasy_kontraktu(), set(), "trasy bez wpisu w kontrakcie")
        self.assertEqual(trasy_kontraktu() - z_aplikacji, set(), "wpisy kontraktu bez trasy")

    def test_trasy_kontraktu_sa_po_polsku_pod_api(self) -> None:
        for _, sciezka in trasy_kontraktu():
            self.assertTrue(sciezka.startswith("/api/"), sciezka)

    def test_kazdy_kod_bledu_uzywany_w_kodzie_jest_w_kontrakcie(self) -> None:
        zdefiniowane = {b["code"] for b in KONTRAKT["errors"]}
        uzyte = set()
        for plik in ZRODLA:
            uzyte |= set(re.findall(r"""["'](E_[A-Z_]+)["']""", plik.read_text(encoding="utf-8")))
        self.assertEqual(uzyte - zdefiniowane, set())
        # kody, które API faktycznie zwraca w kodzie rdzenia, są pokryte
        nieuzywane = zdefiniowane - uzyte
        self.assertLessEqual(nieuzywane, {"E_CONTRACT_VERSION"})

    def test_odpowiedzi_i_ladunki_wskazuja_istniejace_typy(self) -> None:
        typy = {t["name"] for t in KONTRAKT["types"]}
        for zdarzenie in KONTRAKT["events"]:
            self.assertIn(zdarzenie["payload"], typy, zdarzenie["type"])
            if "response" in zdarzenie:
                self.assertIn(zdarzenie["response"], typy, zdarzenie["type"])

    def test_usuniecie_pamieci_niesie_opcjonalne_potwierdzenie_a_odwolanie_urzadzenia_nie_jest_krytyczne(self) -> None:
        zdarzenia = {z["type"]: z for z in KONTRAKT["events"]}
        typy = {t["name"]: t for t in KONTRAKT["types"]}
        self.assertEqual(zdarzenia["memory.delete"]["payload"], "MemoryDeleteRequest")
        pola = {p["name"]: p for p in typy["MemoryDeleteRequest"]["fields"]}
        self.assertEqual(set(pola), {"confirmation"})
        self.assertEqual(pola["confirmation"]["type"], "type:CredentialConfirmation")
        self.assertFalse(pola["confirmation"]["required"], "potwierdzenie dotyczy tylko usunięcia twardego (twarde=1)")
        self.assertIn("twarde", typy["MemoryDeleteRequest"]["description"])
        # device.revoke to zmiana poziomu `change` bez potwierdzenia (policy.py): kontrakt nie nazywa go krytycznym
        self.assertEqual(zdarzenia["device.revoke"]["payload"], "Empty")
        self.assertNotIn("krytyczne", zdarzenia["device.revoke"]["description"])
        self.assertIn("krytyczne", zdarzenia["access.add"]["description"])

    @unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
    def test_zdarzenia_z_potwierdzeniem_w_kontrakcie_odpowiadaja_dzialaniom_krytycznym_w_zasadach(self) -> None:
        from danaco_too import policy

        zdarzenia = {z["type"]: z for z in KONTRAKT["events"]}
        for typ in ("access.add", "memory.delete"):
            self.assertIn("confirmation", [p["name"] for t in KONTRAKT["types"] if t["name"] == zdarzenia[typ]["payload"] for p in t["fields"]])
        self.assertEqual(policy.poziom_dzialania("access.add"), "critical")
        self.assertEqual(policy.poziom_dzialania("memory.delete_hard"), "critical")
        self.assertEqual(policy.poziom_dzialania("device.revoke"), "change")

    def test_wersja_kontraktu_i_koperta_z_numerem_zdarzenia(self) -> None:
        self.assertEqual(KONTRAKT["contractVersion"], "0.5.0")
        pola = {p["name"]: p for p in KONTRAKT["envelope"]["fields"]}
        self.assertFalse(pola["seq"]["required"])
        self.assertFalse(pola["correlationId"]["required"])


if __name__ == "__main__":
    unittest.main()
