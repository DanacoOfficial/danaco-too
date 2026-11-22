#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Lokalna usługa osadzeń dla rdzenia Danaco Too (decyzja o osadzeniach liczonych lokalnie: osadzenia liczone na CPU, treść nie opuszcza infrastruktury).

Protokół zgodny z OpenAI (`HttpEmbedder` w rdzeniu): POST /v1/embeddings {"model": "...", "input": ["...", ...]}
→ {"data": [{"index": 0, "embedding": [...]}, ...], "model": "..."}; GET /zdrowie → {"status": "ok", ...}.

Tryby:
  --model KATALOG   prawdziwy model sentence-transformers (bge-m3, 1024 wymiary, wektory znormalizowane); wymaga
                    środowiska z `sentence-transformers` i `torch` (na danaco-nexus: polecenie `python-wiedza`,
                    model /danaco-nexus/danaco-programs/modele/tekst/bge-m3).
  --mock            deterministyczne wektory haszujące (bez modelu i bez zależności) — testy i środowisko próbne.

Przykład (nexus):
  OMP_NUM_THREADS=8 python-wiedza tools/embedding-server.py --model /danaco-nexus/danaco-programs/modele/tekst/bge-m3 \
      --port 18482 --name bge-m3
Rdzeń: DANACO_TOO_EMBEDDER=http, DANACO_TOO_EMBEDDING_URL=http://<adres>:18482/v1/embeddings,
DANACO_TOO_EMBEDDING_MODEL=bge-m3, DANACO_TOO_VECTOR_DIM=1024. Nasłuch domyślnie tylko na 127.0.0.1.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

LIMIT_CIALA_B = 4_000_000
LIMIT_TEKSTOW = 128


class KoderAtrapa:
    def __init__(self, dim: int) -> None:
        self.dim = dim

    def koduj(self, teksty: list[str]) -> list[list[float]]:
        wynik = []
        for tekst in teksty:
            wektor = [0.0] * self.dim
            for slowo in re.findall(r"\w+", tekst.lower()):
                skrot = hashlib.sha256(slowo[:6].encode()).digest()
                wektor[int.from_bytes(skrot[:4], "big") % self.dim] += 1.0 if skrot[4] % 2 == 0 else -1.0
            norma = math.sqrt(sum(x * x for x in wektor)) or 1.0
            wynik.append([x / norma for x in wektor] if any(wektor) else [1.0] + [0.0] * (self.dim - 1))
        return wynik


class KoderModel:
    def __init__(self, sciezka: str, paczka: int) -> None:
        from sentence_transformers import (
            SentenceTransformer,  # import tutaj: tryb --mock nie wymaga zależności
        )

        self.model = SentenceTransformer(sciezka, device="cpu")
        self.dim = int(self.model.get_sentence_embedding_dimension())
        self.paczka = paczka
        self.blokada = threading.Lock()  # jeden przebieg modelu naraz (CPU)

    def koduj(self, teksty: list[str]) -> list[list[float]]:
        with self.blokada:
            wektory = self.model.encode(teksty, batch_size=self.paczka, normalize_embeddings=True, show_progress_bar=False)
        return [[float(x) for x in w] for w in wektory]


def zbuduj_serwer(koder: Any, nazwa: str, host: str, port: int) -> ThreadingHTTPServer:
    class Obsluga(BaseHTTPRequestHandler):
        def _odpowiedz(self, kod: int, dane: dict[str, Any]) -> None:
            cialo = json.dumps(dane).encode()
            self.send_response(kod)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(cialo)))
            self.end_headers()
            self.wfile.write(cialo)

        def do_GET(self) -> None:
            if self.path == "/zdrowie":
                self._odpowiedz(200, {"status": "ok", "model": nazwa, "dim": koder.dim})
            else:
                self._odpowiedz(404, {"error": "not_found"})

        def do_POST(self) -> None:
            if self.path.rstrip("/") not in {"/v1/embeddings", "/embeddings"}:
                self._odpowiedz(404, {"error": "not_found"})
                return
            dlugosc = int(self.headers.get("Content-Length") or 0)
            if dlugosc <= 0 or dlugosc > LIMIT_CIALA_B:
                self._odpowiedz(400, {"error": "bad_length"})
                return
            try:
                zadanie = json.loads(self.rfile.read(dlugosc))
                teksty = zadanie["input"]
                if isinstance(teksty, str):
                    teksty = [teksty]
                if not isinstance(teksty, list) or not teksty or len(teksty) > LIMIT_TEKSTOW or not all(isinstance(t, str) for t in teksty):
                    raise ValueError("input")
            except (ValueError, KeyError, TypeError):
                self._odpowiedz(400, {"error": "bad_request"})
                return
            wektory = koder.koduj(teksty)
            self._odpowiedz(200, {"object": "list", "model": nazwa,
                                  "data": [{"object": "embedding", "index": i, "embedding": w} for i, w in enumerate(wektory)]})

        def log_message(self, format: str, *args: Any) -> None:
            return

    return ThreadingHTTPServer((host, port), Obsluga)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Usługa osadzeń (zgodna z OpenAI) dla rdzenia Danaco Too")
    grupa = parser.add_mutually_exclusive_group(required=True)
    grupa.add_argument("--model", help="katalog modelu sentence-transformers (np. bge-m3)")
    grupa.add_argument("--mock", dest="atrapa", action="store_true", help="wektory haszujące bez modelu (testy)")
    parser.add_argument("--name", dest="nazwa", default="bge-m3", help="etykieta modelu w odpowiedziach")
    parser.add_argument("--dim", type=int, default=1024, help="wymiar wektora w trybie --mock")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18482)
    parser.add_argument("--batch-size", dest="paczka", type=int, default=16)
    argumenty = parser.parse_args(argv)
    koder = KoderAtrapa(argumenty.dim) if argumenty.atrapa else KoderModel(argumenty.model, argumenty.paczka)
    serwer = zbuduj_serwer(koder, argumenty.nazwa, argumenty.host, argumenty.port)
    print(f"embedding-server: {argumenty.nazwa}, wymiar {koder.dim}, nasłuch {argumenty.host}:{serwer.server_address[1]}", flush=True)
    try:
        serwer.serve_forever()
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
