# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_embedding_server.py
# Responsibility:   Implements test_embedding_server.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Usługa osadzeń (tools/embedding-server.py, tryb --mock) razem z klientem HttpEmbedder rdzenia."""

import importlib.util
import threading
import unittest
from pathlib import Path

try:
    import httpx  # noqa: F401 - klient osadzeń importuje httpx leniwie; bez niego testy są pomijane
    from danaco_too.embeddings import HttpEmbedder
    from danaco_too.errors import ApiError

    MISSING = None
except ImportError as error:
    MISSING = error

SCRIPT = Path(__file__).resolve().parents[3] / "tools" / "embedding-server.py"


def load_script():
    spec = importlib.util.spec_from_file_location("embedding_server", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestEmbeddingServer(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        module = load_script()
        self.server = module.build_server(module.EncoderStub(64), "bge-m3", "127.0.0.1", 0)
        self.port = self.server.server_address[1]
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.stop, thread)

    def stop(self, thread: threading.Thread) -> None:
        self.server.shutdown()
        self.server.server_close()
        thread.join(5)

    async def test_http_client_gets_vectors_of_fixed_dimension(self) -> None:
        client = HttpEmbedder(f"http://127.0.0.1:{self.port}/v1/embeddings", 64, "bge-m3")
        vectors = await client.embed(["faktury i płatności", "przepis na ciasto"])
        self.assertEqual([len(w) for w in vectors], [64, 64])
        self.assertAlmostEqual(sum(x * x for x in vectors[0]), 1.0, places=5)
        self.assertEqual(vectors, await client.embed(["faktury i płatności", "przepis na ciasto"]))

    async def test_wrong_dimension_and_unavailable_service_are_api_errors(self) -> None:
        with self.assertRaises(ApiError) as context:
            await HttpEmbedder(f"http://127.0.0.1:{self.port}/v1/embeddings", 32, "bge-m3").embed(["x"])
        self.assertEqual(context.exception.code, "E_INTERNAL")
        self.server.shutdown()
        with self.assertRaises(ApiError) as context:
            await HttpEmbedder("http://127.0.0.1:1/v1/embeddings", 64, "bge-m3", timeout_s=2).embed(["x"])
        self.assertEqual(context.exception.code, "E_MODEL_UNAVAILABLE")

    def test_old_options_rejected(self) -> None:
        module = load_script()
        for args in (["--atrapa"], ["--mock", "--nazwa", "x"], ["--mock", "--paczka", "4"]):
            with self.subTest(args=args), self.assertRaises(SystemExit) as output:
                module.main(args)
            self.assertEqual(output.exception.code, 2)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
