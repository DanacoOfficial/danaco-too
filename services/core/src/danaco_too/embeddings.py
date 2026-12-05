# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/embeddings.py
# Responsibility:   Implements embeddings.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Osadzenia tekstu liczone lokalnie (decyzja o osadzeniach na CPU; treść nie opuszcza infrastruktury): interfejs i dwie implementacje.

- HashEmbedder: deterministyczny, bez modelu (haszowanie cech słów do wektora o stałym wymiarze). Służy testom
  i środowisku próbnemu; zachowuje bliskość tekstów o wspólnych słowach, ale nie jest modelem semantycznym.
- HttpEmbedder: lokalna usługa osadzeń (na przykład bge-m3) pod adresem z konfiguracji; treść nie opuszcza serwera.
  Prawdziwa usługa wymaga uruchomienia modelu — „do dowodu z żywą usługą”.
"""

from __future__ import annotations

import hashlib
import math
import re
from typing import Protocol

from .config import DEFAULTS, Config
from .errors import ApiError

WORD_PATTERN = re.compile(r"\w+", re.UNICODE)
TOPIC_LENGTH = 6  # Krótki rdzeń słowa: łagodzi odmianę polskich wyrazów w wersji próbnej.


def vector_text(vector: list[float]) -> str:
    """Literał pgvector '[a,b,c]' jest po stronie SQL rzutowany ::text::vector."""
    return "[" + ",".join(f"{x:.7g}" for x in vector) + "]"


class Embedder(Protocol):
    label: str
    dim: int

    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class HashEmbedder:
    def __init__(self, dim: int, label: str = "hash") -> None:
        self.dim = dim
        self.label = label

    def _vector(self, text: str) -> list[float]:
        vector = [0.0] * self.dim
        for word in WORD_PATTERN.findall(text.lower()):
            feature = word[:TOPIC_LENGTH]
            hash_value = hashlib.sha256(feature.encode("utf-8")).digest()
            index = int.from_bytes(hash_value[:4], "big") % self.dim
            vector[index] += 1.0 if hash_value[4] % 2 == 0 else -1.0
        norm = math.sqrt(sum(x * x for x in vector))
        if norm == 0:
            vector[0] = 1.0  # Tekst bez słów: stały wektor jednostkowy.
            return vector
        return [x / norm for x in vector]

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(t) for t in texts]


class HttpEmbedder:
    """Klient lokalnej usługi osadzeń wysyła POST {model, input:[...]} i odbiera {data:[{embedding:[...]}]} (zgodnie z OpenAI)."""

    def __init__(self, url: str, dim: int, label: str, timeout_s: float = DEFAULTS.embedding_timeout_s) -> None:
        self.url = url
        self.dim = dim
        self.label = label
        self.timeout_s = timeout_s

    async def embed(self, texts: list[str]) -> list[list[float]]:
        import httpx

        try:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                answer = await client.post(self.url, json={"model": self.label, "input": texts})
                answer.raise_for_status()
                data = answer.json()
        except (httpx.HTTPError, ValueError) as error:
            raise ApiError("E_MODEL_UNAVAILABLE", "Usługa osadzeń jest niedostępna.") from error
        # Odpowiedź OpenAI potrafi przyjść nie po kolei — sortuj po polu index; nietypowy kształt to problem usługi
        # (brak data/embedding, element nie-obiekt), więc E_MODEL_UNAVAILABLE, a nie E_INTERNAL rdzenia.
        try:
            elements = sorted(data["data"], key=lambda e: e.get("index", 0))
            vectors = [list(map(float, element["embedding"])) for element in elements]
        except (KeyError, TypeError, ValueError, AttributeError) as error:
            raise ApiError("E_MODEL_UNAVAILABLE", "Usługa osadzeń zwróciła odpowiedź w nieoczekiwanym kształcie.") from error
        if len(vectors) != len(texts) or any(len(w) != self.dim for w in vectors):
            raise ApiError("E_INTERNAL", "Usługa osadzeń zwróciła wektory o innym wymiarze niż skonfigurowany.")
        return vectors


def create_embedder(configuration: Config) -> Embedder | None:
    if configuration.embedder == "hash":
        return HashEmbedder(configuration.vector_dim)
    if configuration.embedder == "http":
        if not configuration.embedding_url:
            raise ValueError("embedder=http wymaga embedding_url")
        return HttpEmbedder(configuration.embedding_url, configuration.vector_dim, configuration.embedding_model, configuration.embedding_timeout_s)
    return None

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
