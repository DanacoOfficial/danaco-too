# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_embeddings.py
# Responsibility:   Implements test_embeddings.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy osadzeń (wersja próbna haszowana): wymiar, normalizacja, determinizm, bliskość tekstów o wspólnych słowach."""

import math
import unittest
from unittest import mock

from danaco_too.config import load_config
from danaco_too.embeddings import HashEmbedder, HttpEmbedder, create_embedder, vector_text
from danaco_too.errors import ApiError


class _ResponseStub:
    def __init__(self, data: object) -> None:
        self._data = data

    def raise_for_status(self) -> None:
        return None

    def json(self) -> object:
        return self._data


def _client_stub(data: object):
    """Podstawia httpx.AsyncClient zwracający ustaloną odpowiedź JSON (bez sieci)."""

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, json):
            return _ResponseStub(data)

    return mock.patch("httpx.AsyncClient", lambda *a, **k: _Client())


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


class TestHashEmbedder(unittest.IsolatedAsyncioTestCase):
    async def test_dimension_norm_and_determinism(self) -> None:
        e = HashEmbedder(1024)
        a, a2 = await e.embed(["Faktury i płatności"]), await e.embed(["Faktury i płatności"])
        self.assertEqual(a, a2)
        self.assertEqual(len(a[0]), 1024)
        self.assertAlmostEqual(math.sqrt(sum(x * x for x in a[0])), 1.0, places=6)

    async def test_shared_words_bring_vectors_closer(self) -> None:
        e = HashEmbedder(1024)
        invoices, recipe, query = await e.embed(
            ["Faktury i płatności klientów", "Przepis na ciasto drożdżowe", "faktury płatności"]
        )
        self.assertGreater(cosine(query, invoices), cosine(query, recipe) + 0.3)

    async def test_polish_word_inflection_is_softened(self) -> None:
        e = HashEmbedder(1024)
        a, b = await e.embed(["fakturą klienta"]), await e.embed(["faktura klient"])
        self.assertGreater(cosine(a[0], b[0]), 0.9)

    async def test_empty_text_gives_unit_vector(self) -> None:
        vector = (await HashEmbedder(16).embed(["!!!"]))[0]
        self.assertAlmostEqual(sum(x * x for x in vector), 1.0)

    def test_literal_pgvector(self) -> None:
        self.assertEqual(vector_text([0.5, -1.0, 0.0]), "[0.5,-1,0]")

    def test_factory_by_configuration(self) -> None:
        self.assertIsNone(create_embedder(load_config({})))
        e = create_embedder(load_config({"DANACO_TOO_EMBEDDER": "hash", "DANACO_TOO_VECTOR_DIM": "64"}))
        self.assertEqual((type(e), e.dim), (HashEmbedder, 64))
        with self.assertRaises(ValueError):
            create_embedder(load_config({"DANACO_TOO_EMBEDDER": "http"}))
        h = create_embedder(load_config({"DANACO_TOO_EMBEDDER": "http", "DANACO_TOO_EMBEDDING_URL": "http://127.0.0.1:1/x"}))
        self.assertIsInstance(h, HttpEmbedder)
        self.assertEqual(h.label, "bge-m3")


class TestHttpEmbedder(unittest.IsolatedAsyncioTestCase):
    async def test_sorts_vectors_by_index(self) -> None:
        # usługa zwraca elementy nie po kolei — klient porządkuje po polu index
        data = {"data": [
            {"index": 1, "embedding": [0.0, 1.0]},
            {"index": 0, "embedding": [1.0, 0.0]},
        ]}  # fmt: skip
        with _client_stub(data):
            vectors = await HttpEmbedder("http://x/v1/embeddings", 2, "bge-m3").embed(["a", "b"])
        self.assertEqual(vectors, [[1.0, 0.0], [0.0, 1.0]])

    async def test_unusual_shape_is_unavailability(self) -> None:
        for data in ({"wrong": 1}, {"data": "no-list"}, {"data": [{"index": 0}]}, {"data": [123]}):
            with self.subTest(data=data), _client_stub(data), self.assertRaises(ApiError) as k:
                await HttpEmbedder("http://x/v1/embeddings", 2, "bge-m3").embed(["a"])
            self.assertEqual(k.exception.code, "E_MODEL_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
