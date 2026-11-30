# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Usługa osadzeń (tools/embedding-server.py, tryb --mock) razem z klientem HttpEmbedder rdzenia."""

import importlib.util
import threading
import unittest
from pathlib import Path

try:
    import httpx  # noqa: F401 - klient osadzeń importuje httpx leniwie; bez niego testy są pomijane
    from danaco_too.embeddings import HttpEmbedder
    from danaco_too.errors import ApiError

    BRAK = None
except ImportError as blad:
    BRAK = blad

SKRYPT = Path(__file__).resolve().parents[3] / "tools" / "embedding-server.py"


def zaladuj_skrypt():
    spec = importlib.util.spec_from_file_location("embedding_server", SKRYPT)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestSerwerOsadzen(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        modul = zaladuj_skrypt()
        self.serwer = modul.zbuduj_serwer(modul.KoderAtrapa(64), "bge-m3", "127.0.0.1", 0)
        self.port = self.serwer.server_address[1]
        watek = threading.Thread(target=self.serwer.serve_forever, daemon=True)
        watek.start()
        self.addCleanup(self.zatrzymaj, watek)

    def zatrzymaj(self, watek: threading.Thread) -> None:
        self.serwer.shutdown()
        self.serwer.server_close()
        watek.join(5)

    async def test_klient_http_dostaje_wektory_o_ustalonym_wymiarze(self) -> None:
        klient = HttpEmbedder(f"http://127.0.0.1:{self.port}/v1/embeddings", 64, "bge-m3")
        wektory = await klient.embed(["faktury i płatności", "przepis na ciasto"])
        self.assertEqual([len(w) for w in wektory], [64, 64])
        self.assertAlmostEqual(sum(x * x for x in wektory[0]), 1.0, places=5)
        self.assertEqual(wektory, await klient.embed(["faktury i płatności", "przepis na ciasto"]))

    async def test_zly_wymiar_i_niedostepna_usluga_to_bledy_api(self) -> None:
        with self.assertRaises(ApiError) as kontekst:
            await HttpEmbedder(f"http://127.0.0.1:{self.port}/v1/embeddings", 32, "bge-m3").embed(["x"])
        self.assertEqual(kontekst.exception.code, "E_INTERNAL")
        self.serwer.shutdown()
        with self.assertRaises(ApiError) as kontekst:
            await HttpEmbedder("http://127.0.0.1:1/v1/embeddings", 64, "bge-m3", timeout_s=2).embed(["x"])
        self.assertEqual(kontekst.exception.code, "E_MODEL_UNAVAILABLE")

    def test_dawne_opcje_odrzucone(self) -> None:
        modul = zaladuj_skrypt()
        for argumenty in (["--atrapa"], ["--mock", "--nazwa", "x"], ["--mock", "--paczka", "4"]):
            with self.subTest(argumenty=argumenty), self.assertRaises(SystemExit) as wyjscie:
                modul.main(argumenty)
            self.assertEqual(wyjscie.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
