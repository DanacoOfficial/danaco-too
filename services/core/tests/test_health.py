# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Test punktu GET /api/health (klient testowy Starlette; pomijany, gdy Starlette/httpx brak)."""

import unittest

try:
    from danaco_too.application import utworz_aplikacje
    from starlette.testclient import TestClient

    BRAK_STARLETTE = None
except (ImportError, RuntimeError) as blad:  # np. brak starlette, httpx, asyncpg albo cryptography
    BRAK_STARLETTE = blad


@unittest.skipIf(BRAK_STARLETTE is not None, f"brak zależności rdzenia: {BRAK_STARLETTE}")
class TestZdrowie(unittest.TestCase):
    def setUp(self) -> None:
        self.klient = TestClient(utworz_aplikacje())

    def test_zdrowie_zwraca_status_ok(self) -> None:
        odpowiedz = self.klient.get("/api/health")
        self.assertEqual(odpowiedz.status_code, 200)
        dane = odpowiedz.json()
        self.assertEqual(dane["status"], "ok")
        self.assertEqual(set(dane), {"status", "version", "sha"})
        self.assertIsInstance(dane["sha"], str)
        self.assertTrue(dane["sha"])

    def test_zdrowie_zwraca_wersje(self) -> None:
        dane = self.klient.get("/api/health").json()
        self.assertEqual(dane["version"], "0.2.0")

    def test_nieznana_sciezka_zwraca_404_w_formacie_bledu(self) -> None:
        odpowiedz = self.klient.get("/api/nie-ma")
        self.assertEqual(odpowiedz.status_code, 404)
        self.assertEqual(odpowiedz.json()["code"], "E_NOT_FOUND")

    def test_zdrowie_tylko_get(self) -> None:
        self.assertEqual(self.klient.post("/api/health").status_code, 405)

    def test_bez_bazy_trasy_api_zwracaja_503(self) -> None:
        """Bez skonfigurowanej bazy rdzeń odpowiada na zdrowie, a trasy domenowe zgłaszają brak bazy."""
        with self.klient as klient:
            odpowiedz = klient.get("/api/conversations")
        self.assertEqual(odpowiedz.status_code, 503)
        self.assertEqual(odpowiedz.json()["code"], "E_DATABASE_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
