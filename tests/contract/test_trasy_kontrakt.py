"""Zgodność tras rdzenia z contracts/contract.json: każda trasa HTTP jest w kontrakcie i odwrotnie; kody błędów istnieją."""

import json
import re
import unittest
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[2]
KONTRAKT = json.loads((KORZEN / "contracts" / "contract.json").read_text(encoding="utf-8"))
ZRODLA = sorted((KORZEN / "services" / "core" / "src" / "danaco_too").rglob("*.py"))

try:
    from danaco_too.aplikacja import utworz_aplikacje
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
        # kody, które API faktycznie zwraca w kodzie rdzenia, są pokryte (E_CONTRACT_VERSION czeka na klientów w C2–C4)
        nieuzywane = zdefiniowane - uzyte
        self.assertLessEqual(nieuzywane, {"E_CONTRACT_VERSION"})

    def test_odpowiedzi_i_ladunki_wskazuja_istniejace_typy(self) -> None:
        typy = {t["name"] for t in KONTRAKT["types"]}
        for zdarzenie in KONTRAKT["events"]:
            self.assertIn(zdarzenie["payload"], typy, zdarzenie["type"])
            if "response" in zdarzenie:
                self.assertIn(zdarzenie["response"], typy, zdarzenie["type"])

    def test_wersja_kontraktu_i_koperta_z_numerem_zdarzenia(self) -> None:
        self.assertEqual(KONTRAKT["contractVersion"], "0.3.0")
        pola = {p["name"]: p for p in KONTRAKT["envelope"]["fields"]}
        self.assertFalse(pola["seq"]["required"])
        self.assertFalse(pola["correlationId"]["required"])


if __name__ == "__main__":
    unittest.main()
