# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_health.py
# Responsibility:   Implements test_health.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Test punktu GET /api/health (klient testowy Starlette; pomijany, gdy Starlette/httpx brak)."""

import unittest

from danaco_too import __version__

try:
    from danaco_too.application import create_app
    from starlette.testclient import TestClient

    NO_STARLETTE = None
except (ImportError, RuntimeError) as error:  # Na przykład brakuje starlette, httpx, asyncpg albo cryptography.
    NO_STARLETTE = error


@unittest.skipIf(NO_STARLETTE is not None, f"brak zależności rdzenia: {NO_STARLETTE}")
class TestHealth(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(create_app())

    def test_health_returns_status_ok(self) -> None:
        answer = self.client.get("/api/health")
        self.assertEqual(answer.status_code, 200)
        data = answer.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(set(data), {"status", "version", "sha"})
        self.assertIsInstance(data["sha"], str)
        self.assertTrue(data["sha"])

    def test_health_returns_version(self) -> None:
        data = self.client.get("/api/health").json()
        self.assertEqual(data["version"], __version__)

    def test_unknown_path_returns_404_in_error_format(self) -> None:
        answer = self.client.get("/api/nie-ma")
        self.assertEqual(answer.status_code, 404)
        self.assertEqual(answer.json()["code"], "E_NOT_FOUND")

    def test_health_get_only(self) -> None:
        self.assertEqual(self.client.post("/api/health").status_code, 405)

    def test_without_db_api_routes_return_503(self) -> None:
        """Bez skonfigurowanej bazy rdzeń odpowiada na zdrowie, a trasy domenowe zgłaszają brak bazy."""
        with self.client as client:
            answer = client.get("/api/conversations")
        self.assertEqual(answer.status_code, 503)
        self.assertEqual(answer.json()["code"], "E_DATABASE_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
