# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Osadzenia tekstu liczone lokalnie (decyzja o osadzeniach na CPU; treść nie opuszcza infrastruktury): interfejs i dwie implementacje.

- HashEmbedder: deterministyczny, bez modelu (haszowanie cech słów do wektora o stałym wymiarze). Służy testom
  i środowisku próbnemu; zachowuje bliskość tekstów o wspólnych słowach, ale nie jest modelem semantycznym.
- HttpEmbedder: lokalna usługa osadzeń (np. bge-m3) pod adresem z konfiguracji; treść nie opuszcza serwera.
  Prawdziwa usługa wymaga uruchomienia modelu — „do dowodu z żywą usługą”.
"""

from __future__ import annotations

import hashlib
import math
import re
from typing import Protocol

from .config import Config
from .errors import ApiError

WZORZEC_SLOWA = re.compile(r"\w+", re.UNICODE)
DLUGOSC_TEMATU = 6  # krótki rdzeń słowa: łagodzi odmianę polskich wyrazów w wersji próbnej


def wektor_tekst(wektor: list[float]) -> str:
    """Literał pgvector '[a,b,c]' (po stronie SQL rzutowany ::text::vector)."""
    return "[" + ",".join(f"{x:.7g}" for x in wektor) + "]"


class Embedder(Protocol):
    label: str
    dim: int

    async def embed(self, teksty: list[str]) -> list[list[float]]: ...


class HashEmbedder:
    def __init__(self, dim: int, label: str = "hash") -> None:
        self.dim = dim
        self.label = label

    def _wektor(self, tekst: str) -> list[float]:
        wektor = [0.0] * self.dim
        for slowo in WZORZEC_SLOWA.findall(tekst.lower()):
            cecha = slowo[:DLUGOSC_TEMATU]
            skrot = hashlib.sha256(cecha.encode("utf-8")).digest()
            indeks = int.from_bytes(skrot[:4], "big") % self.dim
            wektor[indeks] += 1.0 if skrot[4] % 2 == 0 else -1.0
        norma = math.sqrt(sum(x * x for x in wektor))
        if norma == 0:
            wektor[0] = 1.0  # tekst bez słów: stały wektor jednostkowy
            return wektor
        return [x / norma for x in wektor]

    async def embed(self, teksty: list[str]) -> list[list[float]]:
        return [self._wektor(t) for t in teksty]


class HttpEmbedder:
    """Klient lokalnej usługi osadzeń: POST {model, input:[...]} → {data:[{embedding:[...]}]} (zgodnie z OpenAI)."""

    def __init__(self, url: str, dim: int, label: str, timeout_s: float = 30.0) -> None:
        self.url = url
        self.dim = dim
        self.label = label
        self.timeout_s = timeout_s

    async def embed(self, teksty: list[str]) -> list[list[float]]:
        import httpx

        try:
            async with httpx.AsyncClient(timeout=self.timeout_s) as klient:
                odpowiedz = await klient.post(self.url, json={"model": self.label, "input": teksty})
                odpowiedz.raise_for_status()
                dane = odpowiedz.json()
        except (httpx.HTTPError, ValueError) as blad:
            raise ApiError("E_MODEL_UNAVAILABLE", "Usługa osadzeń jest niedostępna.") from blad
        # Odpowiedź OpenAI potrafi przyjść nie po kolei — sortuj po polu index; nietypowy kształt to problem usługi
        # (brak data/embedding, element nie-obiekt), więc E_MODEL_UNAVAILABLE, a nie E_INTERNAL rdzenia.
        try:
            elementy = sorted(dane["data"], key=lambda e: e.get("index", 0))
            wektory = [list(map(float, element["embedding"])) for element in elementy]
        except (KeyError, TypeError, ValueError, AttributeError) as blad:
            raise ApiError("E_MODEL_UNAVAILABLE", "Usługa osadzeń zwróciła odpowiedź w nieoczekiwanym kształcie.") from blad
        if len(wektory) != len(teksty) or any(len(w) != self.dim for w in wektory):
            raise ApiError("E_INTERNAL", "Usługa osadzeń zwróciła wektory o innym wymiarze niż skonfigurowany.")
        return wektory


def utworz_embedder(konfiguracja: Config) -> Embedder | None:
    if konfiguracja.embedder == "hash":
        return HashEmbedder(konfiguracja.vector_dim)
    if konfiguracja.embedder == "http":
        if not konfiguracja.embedding_url:
            raise ValueError("embedder=http wymaga embedding_url")
        return HttpEmbedder(konfiguracja.embedding_url, konfiguracja.vector_dim, konfiguracja.embedding_model)
    return None
