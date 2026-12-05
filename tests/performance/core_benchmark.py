#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Pomiar wydajności rdzenia: prawdziwy proces uvicorn na tymczasowej bazie PostgreSQL.

    tools/test-cluster.sh python tests/performance/core_benchmark.py [--obciazenie-s 120] [--klienci 20] [--cel-zdarzen 1000]
                                                                         [--wyniki katalog] [--tylko-raport]

Mierzy: TTFB GET /api/status (200 prób), czas połączenia WS (30 prób), narzut rdzenia na strumień modelu (mock-model),
RSS w spoczynku i pod obciążeniem (N klientów WS, wskazana liczba zdarzeń/s przez wskazany czas), kolejkę offline
(5 wiadomości, powtórzenia po „zabiciu procesu”, brak duplikatów, kolejność, czas opróżnienia).
Wynik: <wyniki>/wydajnosc-rdzenia.json i tabela „zmierzone vs cel” na wyjściu. Kod wyjścia 1, gdy którykolwiek cel nie jest spełniony
(chyba że --tylko-raport). Wymaga zależności rdzenia oraz pakietu `websockets` (tests/performance/requirements.txt).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import multiprocessing
import statistics
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

KORZEN = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(KORZEN / "tools"))
sys.path.insert(0, str(KORZEN / "tests" / "integration" / "core"))
sys.path.insert(0, str(KORZEN / "services" / "core" / "src"))
sys.path.insert(0, str(KORZEN / "packages" / "python"))
from danaco_too import auth
from helpers import MOCK_MODELU
from server_probe import SerwerProba

try:
    import websockets
except ImportError:  # pragma: no cover
    raise SystemExit("brak pakietu websockets (uv pip install -r tests/performance/requirements.txt)") from None


NADAWCY = 4  # procesy nadawców zdarzeń w obciążeniu


async def _nadawca_asynchronicznie(adres: str, device_id: str, klucz_hex: str, zdarzen_s: float, czas_s: float) -> dict[str, Any]:
    """Pętla jednego procesu nadawcy: żądania POST /api/queue z równomiernym tempem, do 64 równoległych."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    klucz = auth.KluczUrzadzenia(Ed25519PrivateKey.from_private_bytes(bytes.fromhex(klucz_hex)))
    wyslane = bledy = 0
    opoznienia: list[float] = []
    semafor = asyncio.Semaphore(64)
    zadania: set[asyncio.Task[None]] = set()
    async with httpx.AsyncClient(base_url=adres, timeout=30, limits=httpx.Limits(max_connections=80)) as pula:

        async def jedno(numer: int) -> None:
            nonlocal wyslane, bledy
            cialo = json.dumps({"kind": "test.obciazenie", "payload": {"n": numer}}, separators=(",", ":")).encode()
            naglowki = {**klucz.naglowki("POST", "/api/queue", cialo, device_id), "content-type": "application/json"}
            start = time.perf_counter()
            try:
                odpowiedz = await pula.post("/api/queue", content=cialo, headers=naglowki)
                opoznienia.append((time.perf_counter() - start) * 1000)
                if odpowiedz.status_code == 201:
                    wyslane += 1
                else:
                    bledy += 1
            except httpx.HTTPError:
                bledy += 1
            finally:
                semafor.release()

        start = time.monotonic()
        nastepny = start
        numer = 0
        while time.monotonic() < start + czas_s:
            teraz = time.monotonic()
            while nastepny <= teraz and not semafor.locked():
                await semafor.acquire()
                zadanie = asyncio.create_task(jedno(numer))
                numer += 1
                zadania.add(zadanie)
                zadanie.add_done_callback(zadania.discard)
                nastepny += 1 / zdarzen_s
            if nastepny < teraz - 1:
                nastepny = teraz  # nie nadrabiamy zaległości seriami
            await asyncio.sleep(0.001)
        await asyncio.gather(*zadania, return_exceptions=True)
    return {"wyslane": wyslane, "bledy": bledy, "opoznienia_ms": opoznienia[:: max(1, len(opoznienia) // 2000)], "cpu_s": time.process_time()}


def nadawca_proces(adres: str, device_id: str, klucz_hex: str, zdarzen_s: float, czas_s: float, wyniki: Any) -> None:
    wyniki.put(asyncio.run(_nadawca_asynchronicznie(adres, device_id, klucz_hex, zdarzen_s, czas_s)))


async def nowy_klient(serwer: SerwerProba, typ: str = "windows", nazwa: str = "proba") -> Any:
    """Rejestracja urządzenia w wątku (pomocnik bazy używa asyncio.run, niedozwolonego w działającej pętli)."""
    return await asyncio.to_thread(serwer.klient, typ, nazwa)


def percentyl(wartosci: list[float], p: float) -> float:
    if not wartosci:
        return float("nan")
    uporzadkowane = sorted(wartosci)
    indeks = min(len(uporzadkowane) - 1, max(0, round(p / 100 * (len(uporzadkowane) - 1))))
    return uporzadkowane[indeks]


class KlientWs:
    """Klient gniazda /ws zarejestrowanym urządzeniem; liczy zdarzenia według typu."""

    def __init__(self, serwer: SerwerProba, klient: Any) -> None:
        self.serwer = serwer
        self.klient = klient
        self.zdarzenia: dict[str, int] = {}
        self.kod_zamkniecia: int | None = None
        self.pierwsze_chunk_ts: float | None = None
        self._zadanie: asyncio.Task[None] | None = None
        self.ws: Any = None

    async def polacz(self) -> float:
        start = time.perf_counter()
        self.ws = await websockets.connect(self.serwer.adres.replace("http", "ws") + "/ws", max_size=None, ping_interval=None)
        wyzwanie = json.loads(await self.ws.recv())
        nonce = wyzwanie["payload"]["nonce"]
        podpis = self.klient.klucz.podpisz(auth.tekst_wyzwania(nonce, self.klient.id))
        await self.ws.send(json.dumps({
            "type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "status": "ok",
            "payload": {"deviceId": self.klient.id, "signature": podpis}, "timestamp": "2026-10-14T00:00:00.000Z",
        }))  # fmt: skip
        gotowe = json.loads(await self.ws.recv())
        assert gotowe["type"] == "stream.ready", gotowe
        return (time.perf_counter() - start) * 1000

    def nasluchuj(self) -> None:
        self._zadanie = asyncio.create_task(self._petla())

    async def _petla(self) -> None:
        try:
            async for tekst in self.ws:
                # tanie rozpoznanie najczęstszych zdarzeń (bez parsowania JSON przy tysiącach komunikatów na sekundę)
                if "queue.changed" in tekst[:200]:
                    typ = "queue.changed"
                else:
                    typ = json.loads(tekst)["type"]
                self.zdarzenia[typ] = self.zdarzenia.get(typ, 0) + 1
                if typ == "chat.chunk" and self.pierwsze_chunk_ts is None:
                    self.pierwsze_chunk_ts = time.perf_counter()
        except websockets.ConnectionClosed as wyjatek:
            self.kod_zamkniecia = wyjatek.rcvd.code if wyjatek.rcvd else 1006

    async def zamknij(self) -> None:
        if self.ws is not None:
            await self.ws.close()
        if self._zadanie:
            await asyncio.gather(self._zadanie, return_exceptions=True)


async def pomiar_ttfb(serwer: SerwerProba, proby: int = 200) -> dict[str, float]:
    klient = await nowy_klient(serwer)
    czasy = []
    for _ in range(proby):
        start = time.perf_counter()
        with klient.http.stream("GET", "/api/status", headers=klient.naglowki("GET", "/api/status", b"")) as odpowiedz:
            czasy.append((time.perf_counter() - start) * 1000)  # czas do nagłówków odpowiedzi (jak %{time_starttransfer})
            assert odpowiedz.status_code == 200
            odpowiedz.read()
    return {"p50_ms": percentyl(czasy, 50), "p95_ms": percentyl(czasy, 95), "max_ms": max(czasy), "proby": proby}


async def pomiar_polaczenia_ws(serwer: SerwerProba, proby: int = 30) -> dict[str, float]:
    klient = await nowy_klient(serwer)
    czasy = []
    for _ in range(proby):
        ws = KlientWs(serwer, klient)
        czasy.append(await ws.polacz())
        await ws.zamknij()
    return {"p50_ms": percentyl(czasy, 50), "p95_ms": percentyl(czasy, 95), "proby": proby}


def baza_mocka_ms() -> float:
    """Czas do pierwszego wiersza wyjścia samego procesu mock-model (poza rdzeniem) — odejmowany od pomiaru narzutu."""
    czasy = []
    for _ in range(10):
        start = time.perf_counter()
        proces = subprocess.Popen([sys.executable, str(MOCK_MODELU), "--name", "powitanie"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        proces.stdin.close()
        proces.stdout.readline()
        czasy.append((time.perf_counter() - start) * 1000)
        proces.communicate()
    return statistics.median(czasy)


async def pomiar_narzutu_strumienia(serwer: SerwerProba, proby: int = 20) -> dict[str, float]:
    klient = await nowy_klient(serwer)
    rozmowa = klient.post("/api/conversations", {"title": "narzut"}).json()["conversationId"]
    narzuty = []
    for i in range(proby):
        ws = KlientWs(serwer, klient)
        await ws.polacz()
        ws.nasluchuj()
        start = time.perf_counter()
        odpowiedz = await asyncio.to_thread(klient.post, f"/api/conversations/{rozmowa}/messages", {"text": f"pytanie {i}", "clientId": f"n-{i}"})
        assert odpowiedz.status_code == 202, odpowiedz.text
        for _ in range(400):
            if ws.pierwsze_chunk_ts is not None:
                break
            await asyncio.sleep(0.005)
        assert ws.pierwsze_chunk_ts is not None, "nie doczekano pierwszego fragmentu"
        narzuty.append((ws.pierwsze_chunk_ts - start) * 1000)
        await asyncio.sleep(0.3)  # domknięcie tury przed następną
        await ws.zamknij()
    baza = baza_mocka_ms()
    netto = [max(0.0, n - baza) for n in narzuty]
    return {"p50_ms": percentyl(netto, 50), "p95_ms": percentyl(netto, 95), "brutto_p50_ms": percentyl(narzuty, 50),
            "baza_mocka_ms": baza, "proby": proby}  # fmt: skip


async def obciazenie(serwer: SerwerProba, klienci: int, cel_zdarzen_s: int, czas_s: float) -> dict[str, Any]:
    """N klientów WS; źródło zdarzeń: POST /api/queue (każde = queue.changed rozsyłane do wszystkich klientów)."""
    nadawcy = [await nowy_klient(serwer, "windows", f"nadawca-{i}") for i in range(NADAWCY)]
    odbiorcy = []
    for i in range(klienci):
        ws = KlientWs(serwer, await nowy_klient(serwer, "android", f"odbiorca-{i}"))
        await ws.polacz()
        ws.nasluchuj()
        odbiorcy.append(ws)
    rss_start = serwer.rss_mb()
    cpu_rdzenia_start, cpu_odbiorcow_start = serwer.cpu_s(), time.process_time()
    # nadawcy w osobnych procesach (podpis Ed25519 i HTTP w jednym procesie Pythona nasycają jeden rdzeń już przy ~700 żądań/s)
    kontekst = multiprocessing.get_context("spawn")
    wyniki_nadawcow = kontekst.Queue()
    procesy = [
        kontekst.Process(target=nadawca_proces, args=(serwer.adres, k.id, k.klucz_prywatny_hex(), cel_zdarzen_s / NADAWCY, czas_s, wyniki_nadawcow))
        for k in nadawcy
    ]  # fmt: skip
    start = time.monotonic()
    for proces in procesy:
        proces.start()
    szczyt_rss = rss_start
    while time.monotonic() < start + czas_s:
        szczyt_rss = max(szczyt_rss, serwer.rss_mb())
        await asyncio.sleep(1)
    czas_faktyczny = time.monotonic() - start
    cpu_rdzenia = (serwer.cpu_s() - cpu_rdzenia_start) / czas_faktyczny
    cpu_odbiorcow = (time.process_time() - cpu_odbiorcow_start) / czas_faktyczny
    sumy = [await asyncio.to_thread(wyniki_nadawcow.get, True, 60) for _ in procesy]
    for proces in procesy:
        proces.join(30)
    wyslane = sum(s["wyslane"] for s in sumy)
    bledy = sum(s["bledy"] for s in sumy)
    opoznienia = [o for s in sumy for o in s["opoznienia_ms"]]
    cpu_generatora = (cpu_odbiorcow + sum(s["cpu_s"] for s in sumy) / czas_faktyczny)
    await asyncio.sleep(2)
    szczyt_rss = max(szczyt_rss, serwer.rss_mb(), serwer.szczyt_rss_mb())
    odebrane = [o.zdarzenia.get("queue.changed", 0) for o in odbiorcy]
    zamkniete = [o.kod_zamkniecia for o in odbiorcy if o.kod_zamkniecia is not None]
    for o in odbiorcy:
        await o.zamknij()
    return {
        "klienci": klienci, "cel_zdarzen_s": cel_zdarzen_s, "czas_s": round(czas_faktyczny, 1),
        "wyslane_ok": wyslane, "bledy_http": bledy, "osiagniete_zdarzen_s": round(wyslane / czas_faktyczny, 1),
        "api_p50_ms": percentyl(opoznienia, 50), "api_p95_ms": percentyl(opoznienia, 95),
        "odebrane_min": min(odebrane), "odebrane_max": max(odebrane),
        "klienci_z_utrata": sum(1 for o in odebrane if o < wyslane), "zamkniete_gniazda": zamkniete,
        "rss_start_mb": round(rss_start, 1), "rss_szczyt_mb": round(szczyt_rss, 1),
        "nadawcy_procesy": NADAWCY, "cpu_rdzenia_rdzenie": round(cpu_rdzenia, 2),
        "cpu_generatora_rdzenie": round(cpu_generatora, 2), "cpu_odbiorcow_rdzenie": round(cpu_odbiorcow, 2),
    }  # fmt: skip


SKRYPT_K6 = """import http from 'k6/http';
import { check } from 'k6';
export const options = { vus: 50, duration: '10s' };
export default function () {
  const zdrowie = http.get(`${__ENV.ADRES}/api/health`);
  check(zdrowie, { 'zdrowie 200': (r) => r.status === 200 });
  const bez_podpisu = http.get(`${__ENV.ADRES}/api/status`);
  check(bez_podpisu, { 'stan bez podpisu 401': (r) => r.status === 401 });
}
"""


def pomiar_k6_bez_podpisu(serwer: SerwerProba) -> dict[str, Any]:
    """k6 (jeśli dostępne): 50 użytkowników wirtualnych, 10 s — /api/health i odrzucanie żądań bez podpisu (401). Informacyjnie."""
    import shutil
    import tempfile

    if shutil.which("k6") is None:
        return {"pominieto": "k6 niedostępne"}
    katalog = Path(tempfile.mkdtemp(prefix="too-k6-"))
    (katalog / "zdrowie.js").write_text(SKRYPT_K6, encoding="utf-8")
    # nosemgrep: dangerous-subprocess-use-audit -- stała lista argumentów, bez powłoki
    wynik = subprocess.run(["k6", "run", "--quiet", "-e", f"ADRES={serwer.adres}", "--summary-export", str(katalog / "wynik.json"),
                            str(katalog / "zdrowie.js")], capture_output=True, text=True, timeout=120, check=False)  # fmt: skip
    try:
        podsumowanie = json.loads((katalog / "wynik.json").read_text(encoding="utf-8"))["metrics"]
    except (OSError, ValueError, KeyError):
        return {"blad": f"k6 kod {wynik.returncode}", "stderr": wynik.stderr[-300:]}
    czasy = podsumowanie["http_req_duration"]
    return {"zadan_s": round(podsumowanie["http_reqs"]["rate"], 1), "p95_ms": round(czasy["p(95)"], 2), "sprawdzenia_ok": podsumowanie["checks"].get("passes", 0),
            "sprawdzenia_bledne": podsumowanie["checks"].get("fails", 0)}  # fmt: skip


async def kolejka_offline(serwer: SerwerProba) -> dict[str, Any]:
    """Kolejka offline (część rdzenia): 5 wiadomości z kluczami idempotencji, powtórzone po „zabiciu procesu” klienta; wynik w historii."""
    klient = await nowy_klient(serwer)
    rozmowa = klient.post("/api/conversations", {"title": "offline"}).json()["conversationId"]
    klucze = [f"offline-{i}-{uuid.uuid4().hex[:8]}" for i in range(5)]
    start = time.perf_counter()
    for i, klucz in enumerate(klucze):
        klient.post(f"/api/conversations/{rozmowa}/messages", {"text": f"wiadomość {i}", "clientId": klucz})
    for i, klucz in enumerate(klucze):  # klient po restarcie nie wie, co dotarło — wysyła ponownie całą kolejkę
        ponowna = klient.post(f"/api/conversations/{rozmowa}/messages", {"text": f"wiadomość {i}", "clientId": klucz})
        assert ponowna.json()["duplicate"] is True, ponowna.text
    czas_s = time.perf_counter() - start
    await asyncio.sleep(1.5)
    historia = klient.get(f"/api/conversations/{rozmowa}/messages?limit=100").json()["items"]
    uzytkownika = [m["text"] for m in historia if m["role"] == "user"]
    return {"dostarczone": len(uzytkownika), "duplikaty": len(uzytkownika) - len(set(uzytkownika)),
            "kolejnosc_zachowana": uzytkownika == [f"wiadomość {i}" for i in range(5)], "czas_s": round(czas_s, 2)}  # fmt: skip


def ocena(wyniki: dict[str, Any], cele: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    obc = wyniki["obciazenie"]
    wiersze = [
        ("P14", "TTFB GET /api/status p95", wyniki["ttfb"]["p95_ms"], cele["P14"]["p95_max"], "ms"),
        ("P14", "połączenie WS p95", wyniki["ws"]["p95_ms"], cele["P14"]["ws_max"], "ms"),
        ("P14", "narzut rdzenia na strumień modelu p95 (netto)", wyniki["narzut"]["p95_ms"], cele["P14"]["narzut_max"], "ms"),
        ("P13", "RSS w spoczynku", wyniki["rss_spoczynek_mb"], cele["P13"]["max"], "MB"),
        ("P13", f"RSS pod obciążeniem ({obc['klienci']} WS)", obc["rss_szczyt_mb"], cele["P13"]["max_obciazenie"], "MB"),
        ("P09", "kolejka offline: utracone", 5 - wyniki["offline"]["dostarczone"], 0, "szt."),
        ("P09", "kolejka offline: zdublowane", wyniki["offline"]["duplikaty"], 0, "szt."),
        ("P09", "kolejka offline: czas opróżnienia", wyniki["offline"]["czas_s"], cele["P09"]["max"], "s"),
        ("P13", f"przepustowość: osiągnięte zdarzenia/s (cel {obc['cel_zdarzen_s']})", obc["osiagniete_zdarzen_s"], None, "zdarz./s"),
        ("P13", "klienci WS z utratą zdarzeń / zamknięte gniazda", len(obc["zamkniete_gniazda"]) + obc["klienci_z_utrata"], 0, "szt."),
    ]
    wynik = []
    for id_, nazwa, zmierzone, cel, jednostka in wiersze:
        if cel is None:
            zaliczone = zmierzone >= 0.9 * obc["cel_zdarzen_s"]
            cel_tekst = f"≥ {int(0.9 * obc['cel_zdarzen_s'])}"
        else:
            zaliczone = zmierzone <= cel
            cel_tekst = f"≤ {cel}"
        wynik.append({"id": id_, "metryka": nazwa, "zmierzone": round(float(zmierzone), 2), "cel": cel_tekst, "jednostka": jednostka,
                      "wynik": "PASS" if zaliczone else "FAIL"})  # fmt: skip
    return wynik


async def glowna(argumenty: argparse.Namespace) -> int:
    cele = {m["id"]: m for m in json.loads((Path(__file__).with_name("targets.json")).read_text(encoding="utf-8"))["metryki"]}
    wyniki: dict[str, Any] = {}
    serwer = SerwerProba(model_scenariusz="powitanie")
    await asyncio.to_thread(serwer.__enter__)
    try:
        wyniki["start_rdzenia_s"] = round(serwer.czas_startu_s, 2)
        await asyncio.sleep(1)
        wyniki["rss_spoczynek_mb"] = round(serwer.rss_mb(), 1)
        wyniki["ttfb"] = await pomiar_ttfb(serwer)
        wyniki["ws"] = await pomiar_polaczenia_ws(serwer)
        wyniki["narzut"] = await pomiar_narzutu_strumienia(serwer)
        wyniki["offline"] = await kolejka_offline(serwer)
        wyniki["obciazenie"] = await obciazenie(serwer, argumenty.klienci, argumenty.cel_zdarzen, argumenty.obciazenie_s)
        wyniki["k6_bez_podpisu"] = await asyncio.to_thread(pomiar_k6_bez_podpisu, serwer)
        wyniki["dziennik_bledow_serwera"] = sum(1 for w in serwer.dziennik().splitlines() if '"level": "ERROR"' in w)
    finally:
        await asyncio.to_thread(serwer.__exit__, None, None, None)
    tabela = ocena(wyniki, cele)
    wyniki["tabela"] = tabela
    katalog = Path(argumenty.wyniki)
    katalog.mkdir(parents=True, exist_ok=True)
    (katalog / "wydajnosc-rdzenia.json").write_text(json.dumps(wyniki, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{'ID':4} {'metryka':62} {'zmierzone':>10} {'cel':>10} wynik")
    for w in tabela:
        print(f"{w['id']:4} {w['metryka']:62} {w['zmierzone']:>10} {w['cel']:>10} {w['wynik']}")
    print(f"start rdzenia: {wyniki['start_rdzenia_s']} s; błędy ERROR w dzienniku serwera: {wyniki['dziennik_bledow_serwera']}")
    obc = wyniki["obciazenie"]
    print(f"obciążenie: {obc['wyslane_ok']} zdarzeń w {obc['czas_s']} s, API p50/p95 = {obc['api_p50_ms']:.0f}/{obc['api_p95_ms']:.0f} ms, "
          f"CPU rdzenia {obc['cpu_rdzenia_rdzenie']} rdzenia, generator {obc['cpu_generatora_rdzenie']} rdzenia")  # fmt: skip
    print(f"k6 (bez podpisu): {wyniki['k6_bez_podpisu']}")
    niezaliczone = [w for w in tabela if w["wynik"] != "PASS"]
    return 0 if argumenty.tylko_raport or not niezaliczone else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--obciazenie-s", type=float, default=120, help="czas obciążenia w sekundach (domyślnie 2 min)")
    parser.add_argument("--klienci", type=int, default=20)
    parser.add_argument("--cel-zdarzen", type=int, default=1000, help="docelowa liczba zdarzeń na sekundę")
    parser.add_argument("--wyniki", default=str(Path(__import__("os").environ.get("TMPDIR", "/tmp")) / "too-wydajnosc"))
    parser.add_argument("--tylko-raport", action="store_true", help="nie zwracaj kodu ≠ 0 przy niespełnionych celach")
    return asyncio.run(glowna(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
