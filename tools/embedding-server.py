#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/embedding-server.py
# Responsibility:   Implements embedding-server.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Lokalna usługa osadzeń dla rdzenia Danaco Too (decyzja o osadzeniach liczonych lokalnie: osadzenia liczone na CPU, treść nie opuszcza infrastruktury).

Protokół zgodny z OpenAI (`HttpEmbedder` w rdzeniu): POST /v1/embeddings {"model": "...", "input": ["...", ...]}
→ {"data": [{"index": 0, "embedding": [...]}, ...], "model": "..."}; GET /health → {"status": "ok", ...}.

Tryby:
  --model KATALOG   prawdziwy model sentence-transformers (bge-m3, 1024 wymiary, wektory znormalizowane); wymaga
                    środowiska z `sentence-transformers` i `torch` (na danaco-nexus: polecenie `python-wiedza`,
                    model /danaco-nexus/danaco-programs/models/tekst/bge-m3).
  --mock            deterministyczne wektory haszujące (bez modelu i bez zależności) — testy i środowisko próbne.

Przykład (nexus):
  OMP_NUM_THREADS=8 python-wiedza tools/embedding-server.py --model /danaco-nexus/danaco-programs/models/tekst/bge-m3 \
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
from typing import Any, NamedTuple


class Limits(NamedTuple):
    """Limity żądań usługi (kontrakt z klientem HttpEmbedder rdzenia)."""

    body_bytes: int = 4_000_000
    texts: int = 128


LIMITS = Limits()


class EncoderStub:
    def __init__(self, dim: int) -> None:
        self.dim = dim

    def encode(self, texts: list[str]) -> list[list[float]]:
        result = []
        for text in texts:
            vector = [0.0] * self.dim
            for word in re.findall(r"\w+", text.lower()):
                hash_value = hashlib.sha256(word[:6].encode()).digest()
                vector[int.from_bytes(hash_value[:4], "big") % self.dim] += 1.0 if hash_value[4] % 2 == 0 else -1.0
            norm = math.sqrt(sum(x * x for x in vector)) or 1.0
            result.append([x / norm for x in vector] if any(vector) else [1.0] + [0.0] * (self.dim - 1))
        return result


class ModelEncoder:
    def __init__(self, path: str, batch_size: int) -> None:
        from sentence_transformers import (
            SentenceTransformer,  # import tutaj: tryb --mock nie wymaga zależności
        )

        self.model = SentenceTransformer(path, device="cpu")
        self.dim = int(self.model.get_sentence_embedding_dimension())
        self.batch_size = batch_size
        self.lock = threading.Lock()  # jeden przebieg modelu naraz (CPU)

    def encode(self, texts: list[str]) -> list[list[float]]:
        with self.lock:
            vectors = self.model.encode(texts, batch_size=self.batch_size, normalize_embeddings=True, show_progress_bar=False)
        return [[float(x) for x in w] for w in vectors]


def build_server(encoder: Any, name: str, host: str, port: int) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def _answer(self, code: int, data: dict[str, Any]) -> None:
            body = json.dumps(data).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/health":
                self._answer(200, {"status": "ok", "model": name, "dim": encoder.dim})
            else:
                self._answer(404, {"error": "not_found"})

        def do_POST(self) -> None:
            if self.path.rstrip("/") not in {"/v1/embeddings", "/embeddings"}:
                self._answer(404, {"error": "not_found"})
                return
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > LIMITS.body_bytes:
                self._answer(400, {"error": "bad_length"})
                return
            try:
                request_body = json.loads(self.rfile.read(length))
                texts = request_body["input"]
                if isinstance(texts, str):
                    texts = [texts]
                if not isinstance(texts, list) or not texts or len(texts) > LIMITS.texts or not all(isinstance(t, str) for t in texts):
                    raise ValueError("input")
            except (ValueError, KeyError, TypeError):
                self._answer(400, {"error": "bad_request"})
                return
            vectors = encoder.encode(texts)
            self._answer(200, {"object": "list", "model": name,
                                  "data": [{"object": "embedding", "index": i, "embedding": w} for i, w in enumerate(vectors)]})

        def log_message(self, format: str, *args: Any) -> None:
            return

    return ThreadingHTTPServer((host, port), Handler)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Usługa osadzeń (zgodna z OpenAI) dla rdzenia Danaco Too")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--model", help="katalog modelu sentence-transformers (np. bge-m3)")
    group.add_argument("--mock", dest="stub", action="store_true", help="wektory haszujące bez modelu (testy)")
    parser.add_argument("--name", dest="name", default="bge-m3", help="etykieta modelu w odpowiedziach")
    parser.add_argument("--dim", type=int, default=1024, help="wymiar wektora w trybie --mock")
    parser.add_argument("--host", required=True, help="adres nasłuchu")
    parser.add_argument("--port", type=int, required=True, help="port nasłuchu")
    parser.add_argument("--batch-size", dest="batch_size", type=int, default=16)
    args = parser.parse_args(argv)
    encoder = EncoderStub(args.dim) if args.stub else ModelEncoder(args.model, args.batch_size)
    server = build_server(encoder, args.name, args.host, args.port)
    print(f"embedding-server: {args.name}, wymiar {encoder.dim}, nasłuch {args.host}:{server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
