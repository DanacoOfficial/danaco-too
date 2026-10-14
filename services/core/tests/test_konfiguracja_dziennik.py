"""Testy konfiguracji i dziennika JSON (stdlib)."""

import json
import logging
import tempfile
import unittest
from pathlib import Path

from danaco_too_core.config import wczytaj_konfiguracje
from danaco_too_core.dziennik import FormaterJson


class TestKonfiguracja(unittest.TestCase):
    def test_wartosci_domyslne(self) -> None:
        konfiguracja = wczytaj_konfiguracje({})
        self.assertEqual(konfiguracja.host, "127.0.0.1")
        self.assertEqual(konfiguracja.port, 18481)

    def test_zmienne_srodowiska_nadpisuja(self) -> None:
        konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_PORT": "19000", "DANACO_TOO_HOST": "::1"})
        self.assertEqual((konfiguracja.host, konfiguracja.port), ("::1", 19000))

    def test_plik_a_zmienne_srodowiska(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            plik = Path(katalog) / "konfiguracja.json"
            plik.write_text(json.dumps({"port": 19100, "log_level": "debug"}), encoding="utf-8")
            konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_CONFIG": str(plik)})
            self.assertEqual((konfiguracja.port, konfiguracja.log_level), (19100, "DEBUG"))
            nadpisana = wczytaj_konfiguracje(
                {"DANACO_TOO_CONFIG": str(plik), "DANACO_TOO_PORT": "19200"}
            )
            self.assertEqual(nadpisana.port, 19200)


class TestDziennik(unittest.TestCase):
    def test_wiersz_jest_json_bez_tresci_wiadomosci(self) -> None:
        rekord = logging.LogRecord("test", logging.INFO, __file__, 1, "zdarzenie %s", ("x",), None)
        rekord.session = "s-1"
        rekord.text = "TAJNA TRESC WIADOMOSCI"
        rekord.payload = {"text": "TAJNA"}
        wiersz = FormaterJson().format(rekord)
        dane = json.loads(wiersz)
        self.assertEqual(dane["msg"], "zdarzenie x")
        self.assertEqual(dane["session"], "s-1")
        self.assertNotIn("TAJNA", wiersz)
        self.assertNotIn("text", dane)
        self.assertNotIn("payload", dane)


if __name__ == "__main__":
    unittest.main()
