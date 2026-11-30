# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy konfiguracji i dziennika JSON (stdlib)."""

import json
import logging
import tempfile
import unittest
from pathlib import Path

from danaco_too.config import wczytaj_konfiguracje, wczytaj_plik_env
from danaco_too.dziennik import FormaterJson


class TestKonfiguracja(unittest.TestCase):
    def test_wartosci_domyslne(self) -> None:
        konfiguracja = wczytaj_konfiguracje({})
        self.assertEqual(konfiguracja.host, "127.0.0.1")
        self.assertEqual(konfiguracja.port, 18481)
        self.assertEqual(konfiguracja.vector_dim, 1024)
        self.assertEqual(konfiguracja.default_autonomy, 1)
        self.assertFalse(konfiguracja.baza_skonfigurowana)
        self.assertEqual(konfiguracja.pg_polaczenie(), {})
        self.assertEqual(konfiguracja.model_mode, "off")
        self.assertEqual(konfiguracja.agents_mode, "off")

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

    def test_plik_environment_env(self) -> None:
        with tempfile.TemporaryDirectory() as katalog:
            plik = Path(katalog) / "environment.env"
            plik.write_text(
                "# komentarz\nDANACO_TOO_PG_HOST=/run/gniazdo\nDANACO_TOO_PG_PORT=\"5440\"\n"
                "DANACO_TOO_VECTOR_DIM=768\nDANACO_TOO_DEFAULT_AUTONOMY=2\n"
                "DANACO_TOO_MODEL_COMMAND=[\"/usr/bin/prog\", \"--x\"]\nNIE_NASZA=1\n",
                encoding="utf-8",
            )
            self.assertEqual(wczytaj_plik_env(plik)["DANACO_TOO_PG_PORT"], "5440")
            konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_ENV_FILE": str(plik)})
            self.assertEqual(konfiguracja.pg_polaczenie()["host"], "/run/gniazdo")
            self.assertEqual(konfiguracja.pg_polaczenie()["port"], 5440)
            self.assertEqual((konfiguracja.vector_dim, konfiguracja.default_autonomy), (768, 2))
            self.assertEqual(konfiguracja.model_command, ["/usr/bin/prog", "--x"])
            # zmienna środowiska wygrywa z plikiem
            nadpisana = wczytaj_konfiguracje({"DANACO_TOO_ENV_FILE": str(plik), "DANACO_TOO_VECTOR_DIM": "512"})
            self.assertEqual(nadpisana.vector_dim, 512)

    def test_niepoprawne_wartosci_sa_odrzucane(self) -> None:
        for zmienne in (
            {"DANACO_TOO_DEFAULT_AUTONOMY": "4"},
            {"DANACO_TOO_VECTOR_DIM": "4000"},
            {"DANACO_TOO_EMBEDDER": "gpt"},
            {"DANACO_TOO_MODEL_MODE": "api"},
            {"DANACO_TOO_NONCE_TTL_S": "100", "DANACO_TOO_SIGNATURE_WINDOW_S": "120"},
        ):
            with self.subTest(zmienne=zmienne), self.assertRaises(ValueError):
                wczytaj_konfiguracje(zmienne)

    def test_haslo_bazy_nie_wycieka_do_repr(self) -> None:
        konfiguracja = wczytaj_konfiguracje({"DANACO_TOO_PG_HOST": "/x", "DANACO_TOO_PG_PASSWORD": "TAJNE-HASLO"})
        self.assertNotIn("TAJNE-HASLO", repr(konfiguracja))
        self.assertEqual(konfiguracja.pg_polaczenie()["password"], "TAJNE-HASLO")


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
