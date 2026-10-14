"""Testy osadzeń (wersja próbna haszowana): wymiar, normalizacja, determinizm, bliskość tekstów o wspólnych słowach."""

import math
import unittest

from danaco_too.config import wczytaj_konfiguracje
from danaco_too.embeddings import HashEmbedder, HttpEmbedder, utworz_embedder, wektor_tekst


def kosinus(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


class TestHashEmbedder(unittest.IsolatedAsyncioTestCase):
    async def test_wymiar_norma_i_determinizm(self) -> None:
        e = HashEmbedder(1024)
        a, a2 = await e.embed(["Faktury i płatności"]), await e.embed(["Faktury i płatności"])
        self.assertEqual(a, a2)
        self.assertEqual(len(a[0]), 1024)
        self.assertAlmostEqual(math.sqrt(sum(x * x for x in a[0])), 1.0, places=6)

    async def test_wspolne_slowa_zblizaja_wektory(self) -> None:
        e = HashEmbedder(1024)
        faktury, przepis, zapytanie = await e.embed(
            ["Faktury i płatności klientów", "Przepis na ciasto drożdżowe", "faktury płatności"]
        )
        self.assertGreater(kosinus(zapytanie, faktury), kosinus(zapytanie, przepis) + 0.3)

    async def test_odmiana_polskich_wyrazow_jest_lagodzona(self) -> None:
        e = HashEmbedder(1024)
        a, b = await e.embed(["fakturą klienta"]), await e.embed(["faktura klient"])
        self.assertGreater(kosinus(a[0], b[0]), 0.9)

    async def test_pusty_tekst_daje_wektor_jednostkowy(self) -> None:
        wektor = (await HashEmbedder(16).embed(["!!!"]))[0]
        self.assertAlmostEqual(sum(x * x for x in wektor), 1.0)

    def test_literal_pgvector(self) -> None:
        self.assertEqual(wektor_tekst([0.5, -1.0, 0.0]), "[0.5,-1,0]")

    def test_fabryka_wg_konfiguracji(self) -> None:
        self.assertIsNone(utworz_embedder(wczytaj_konfiguracje({})))
        e = utworz_embedder(wczytaj_konfiguracje({"DANACO_TOO_EMBEDDER": "hash", "DANACO_TOO_VECTOR_DIM": "64"}))
        self.assertEqual((type(e), e.dim), (HashEmbedder, 64))
        with self.assertRaises(ValueError):
            utworz_embedder(wczytaj_konfiguracje({"DANACO_TOO_EMBEDDER": "http"}))
        h = utworz_embedder(wczytaj_konfiguracje({"DANACO_TOO_EMBEDDER": "http", "DANACO_TOO_EMBEDDING_URL": "http://127.0.0.1:1/x"}))
        self.assertIsInstance(h, HttpEmbedder)
        self.assertEqual(h.label, "bge-m3")


if __name__ == "__main__":
    unittest.main()
