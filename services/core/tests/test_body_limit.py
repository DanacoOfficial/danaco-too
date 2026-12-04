# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Limit ciała żądania (ustalenie „Ciało żądania buforowane przed limitem”): odrzucenie przed uwierzytelnieniem po nagłówku Content-Length i w strumieniu bez nagłówka."""

import asyncio
import json
import unittest
from typing import Any

try:
    from danaco_too.application import utworz_aplikacje
    from danaco_too.body_limit import LIMIT_CIALA_B, LimitCiala
    from danaco_too.config import wczytaj_konfiguracje
    from starlette.applications import Starlette
    from starlette.middleware import Middleware
    from starlette.requests import Request
    from starlette.responses import JSONResponse
    from starlette.routing import Route
    from starlette.testclient import TestClient

    BRAK = None
except (ImportError, RuntimeError) as blad:  # np. brak starlette albo zależności rdzenia
    BRAK = blad

LIMIT_GLOSU_B = 10_000_000


def zbuduj_aplikacje_probna(zdarzenia: list[str]) -> "Starlette":
    """Atrapa trasy: „uwierzytelnienie” czyta całe ciało (jak devices.authenticate), dopiero potem wchodzi do handlera."""

    async def trasa(request: Request) -> JSONResponse:
        await request.body()
        zdarzenia.append("uwierzytelnienie")
        return JSONResponse({"ok": True})

    return Starlette(
        routes=[Route("/api/kolejka", trasa, methods=["POST"]), Route("/api/glos/rozpoznaj", trasa, methods=["POST"])],
        middleware=[Middleware(LimitCiala, limit_b=LIMIT_CIALA_B, limity_sciezek={"/api/glos/rozpoznaj": LIMIT_GLOSU_B})],
    )


@unittest.skipIf(BRAK is not None, f"brak zależności rdzenia: {BRAK}")
class TestNaglowekContentLength(unittest.TestCase):
    def setUp(self) -> None:
        self.zdarzenia: list[str] = []
        self.klient = TestClient(zbuduj_aplikacje_probna(self.zdarzenia))

    def test_cialo_ponad_limit_jest_odrzucone_przed_uwierzytelnieniem(self) -> None:
        odpowiedz = self.klient.post("/api/kolejka", content=b"x" * (LIMIT_CIALA_B + 1))
        self.assertEqual(odpowiedz.status_code, 400)
        self.assertEqual(odpowiedz.json(), {"code": "E_BAD_REQUEST", "message": "Ciało żądania jest zbyt duże (limit 2 MB).", "status": "error"})
        self.assertEqual(self.zdarzenia, [], "handler (uwierzytelnienie) nie powinien się wykonać")
        self.assertEqual(odpowiedz.headers["content-type"], "application/json")

    def test_cialo_w_limicie_przechodzi(self) -> None:
        odpowiedz = self.klient.post("/api/kolejka", content=b"x" * LIMIT_CIALA_B)
        self.assertEqual(odpowiedz.status_code, 200)
        self.assertEqual(self.zdarzenia, ["uwierzytelnienie"])

    def test_nagrania_mowy_maja_wyzszy_limit(self) -> None:
        trzy_mb = b"x" * 3_000_000
        self.assertEqual(self.klient.post("/api/glos/rozpoznaj", content=trzy_mb).status_code, 200)
        self.assertEqual(self.klient.post("/api/kolejka", content=trzy_mb).status_code, 400)
        za_duze = self.klient.post("/api/glos/rozpoznaj", content=b"x" * (LIMIT_GLOSU_B + 1))
        self.assertEqual((za_duze.status_code, za_duze.json()["code"]), (400, "E_BAD_REQUEST"))
        self.assertIn("10 MB", za_duze.json()["message"])
        self.assertEqual(self.zdarzenia, ["uwierzytelnienie"])  # tylko nagranie 3 MB; reszta odrzucona przed handlerem

    def test_pelna_aplikacja_odrzuca_przed_uwierzytelnieniem_a_limit_glosu_pochodzi_z_konfiguracji(self) -> None:
        klient = TestClient(utworz_aplikacje(wczytaj_konfiguracje({"DANACO_TOO_SPEECH_MAX_AUDIO_BYTES": "3000000"})))
        duze = klient.post("/api/kolejka", content=b"x" * (LIMIT_CIALA_B + 1))
        self.assertEqual((duze.status_code, duze.json()["code"]), (400, "E_BAD_REQUEST"))  # a nie 503 braku bazy
        male = klient.post("/api/kolejka", json={"kind": "x"})
        self.assertEqual((male.status_code, male.json()["code"]), (503, "E_DATABASE_UNAVAILABLE"))
        glos = klient.post("/api/glos/rozpoznaj", content=b"x" * 3_000_001)
        self.assertEqual((glos.status_code, glos.json()["code"]), (400, "E_BAD_REQUEST"))
        glos_ok = klient.post("/api/glos/rozpoznaj", content=b"x" * 2_500_000)
        self.assertEqual((glos_ok.status_code, glos_ok.json()["code"]), (503, "E_DATABASE_UNAVAILABLE"))


@unittest.skipIf(BRAK is not None, f"brak zależności rdzenia: {BRAK}")
class TestStrumienBezNaglowka(unittest.TestCase):
    """Wywołania ASGI wprost: chunked bez Content-Length, liczenie bajtów i przerwanie po przekroczeniu limitu."""

    def wywolaj(self, sciezka: str, kawalki: list[bytes], zdarzenia: list[str]) -> tuple[list[dict[str, Any]], int]:
        aplikacja = zbuduj_aplikacje_probna(zdarzenia)
        wyslane: list[dict[str, Any]] = []
        odczytane = 0
        kolejka = [{"type": "http.request", "body": k, "more_body": True} for k in kawalki]
        kolejka[-1]["more_body"] = False

        async def odbierz() -> dict[str, Any]:
            nonlocal odczytane
            if not kolejka:
                await asyncio.sleep(3600)  # klient czeka na odpowiedź
            odczytane += 1
            return kolejka.pop(0)

        async def wyslij(wiadomosc: dict[str, Any]) -> None:
            wyslane.append(wiadomosc)

        scope = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "path": sciezka,
            "raw_path": sciezka.encode(), "query_string": b"", "root_path": "", "scheme": "http",
            "headers": [(b"transfer-encoding", b"chunked")], "client": ("127.0.0.1", 1), "server": ("testserver", 80),
        }  # fmt: skip
        asyncio.run(aplikacja(scope, odbierz, wyslij))
        return wyslane, odczytane

    def test_strumien_ponad_limit_jest_przerwany_przed_uwierzytelnieniem(self) -> None:
        zdarzenia: list[str] = []
        kawalki = [b"x" * 1_000_000] * 6
        wyslane, odczytane = self.wywolaj("/api/kolejka", kawalki, zdarzenia)
        self.assertEqual(wyslane[0]["status"], 400)
        tresc = json.loads(wyslane[1]["body"])
        self.assertEqual((tresc["code"], tresc["status"]), ("E_BAD_REQUEST", "error"))
        self.assertEqual(zdarzenia, [])
        self.assertEqual(odczytane, 3, "odczyt powinien stanąć na kawałku przekraczającym limit, a nie czytać całości")

    def test_strumien_w_limicie_przechodzi(self) -> None:
        zdarzenia: list[str] = []
        wyslane, _ = self.wywolaj("/api/kolejka", [b"x" * 1_000_000, b"y" * 1_000_000], zdarzenia)
        self.assertEqual(wyslane[0]["status"], 200)
        self.assertEqual(zdarzenia, ["uwierzytelnienie"])

    def test_strumien_nagrania_ma_limit_glosu(self) -> None:
        zdarzenia: list[str] = []
        wyslane, _ = self.wywolaj("/api/glos/rozpoznaj", [b"x" * 1_000_000] * 5, zdarzenia)
        self.assertEqual(wyslane[0]["status"], 200)
        wyslane, odczytane = self.wywolaj("/api/glos/rozpoznaj", [b"x" * 1_000_000] * 12, [])
        self.assertEqual(wyslane[0]["status"], 400)
        self.assertEqual(odczytane, 11)

    def test_inne_typy_zakresu_nie_sa_dotykane(self) -> None:
        wywolania: list[str] = []

        async def aplikacja(scope: Any, receive: Any, send: Any) -> None:
            wywolania.append(scope["type"])

        async def nic() -> dict[str, Any]:
            return {}

        async def wyslij(_: dict[str, Any]) -> None:
            return None

        asyncio.run(LimitCiala(aplikacja)({"type": "websocket", "path": "/ws"}, nic, wyslij))
        asyncio.run(LimitCiala(aplikacja)({"type": "lifespan"}, nic, wyslij))
        self.assertEqual(wywolania, ["websocket", "lifespan"])


if __name__ == "__main__":
    unittest.main()
