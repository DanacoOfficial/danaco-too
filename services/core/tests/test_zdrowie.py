"""Test punktu GET /api/zdrowie (klient testowy Starlette; pomijany, gdy Starlette/httpx brak)."""

import unittest

try:
    from danaco_too_core.aplikacja import utworz_aplikacje
    from starlette.testclient import TestClient

    BRAK_STARLETTE = None
except (ImportError, RuntimeError) as blad:  # np. brak starlette albo httpx
    BRAK_STARLETTE = blad


@unittest.skipIf(BRAK_STARLETTE is not None, f"brak Starlette/httpx: {BRAK_STARLETTE}")
class TestZdrowie(unittest.TestCase):
    def setUp(self) -> None:
        self.klient = TestClient(utworz_aplikacje())

    def test_zdrowie_zwraca_status_ok(self) -> None:
        odpowiedz = self.klient.get("/api/zdrowie")
        self.assertEqual(odpowiedz.status_code, 200)
        dane = odpowiedz.json()
        self.assertEqual(dane["status"], "ok")
        self.assertEqual(set(dane), {"status", "version", "sha"})
        self.assertIsInstance(dane["sha"], str)
        self.assertTrue(dane["sha"])

    def test_zdrowie_zwraca_wersje(self) -> None:
        dane = self.klient.get("/api/zdrowie").json()
        self.assertEqual(dane["version"], "0.1.0")

    def test_nieznana_sciezka_zwraca_404(self) -> None:
        self.assertEqual(self.klient.get("/api/nie-ma").status_code, 404)

    def test_zdrowie_tylko_get(self) -> None:
        self.assertEqual(self.klient.post("/api/zdrowie").status_code, 405)


if __name__ == "__main__":
    unittest.main()
