#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/performance/core_benchmark.py
# Responsibility:   Implements core_benchmark.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Pomiar wydajności rdzenia: prawdziwy proces uvicorn na tymczasowej bazie PostgreSQL.

    tools/test-cluster.sh python tests/performance/core_benchmark.py [--load-s 120] [--clients 20] [--target-events 1000]
                                                                         [--results katalog] [--only-report]

Mierzy: TTFB GET /api/status (200 prób), czas połączenia WS (30 prób), narzut rdzenia na strumień modelu (mock-model),
RSS w spoczynku i pod obciążeniem (N klientów WS, wskazana liczba zdarzeń/s przez wskazany czas), kolejkę offline
(5 wiadomości, powtórzenia po „zabiciu procesu”, brak duplikatów, kolejność, czas opróżnienia).
Wynik: <results>/performance-core.json i tabela „zmierzone vs cel” na wyjściu. Kod wyjścia 1, gdy którykolwiek cel nie jest spełniony
(chyba że --only-report). Wymaga zależności rdzenia oraz pakietu `websockets` (tests/performance/requirements.txt).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import multiprocessing
import statistics
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT / "tests" / "integration" / "core"))
sys.path.insert(0, str(ROOT / "services" / "core" / "src"))
sys.path.insert(0, str(ROOT / "packages" / "python"))
from danaco_too import auth
from helpers import MODEL_MOCK
from server_probe import ProbeServer

try:
    import websockets
except ImportError:  # pragma: no cover
    raise SystemExit("brak pakietu websockets (uv pip install -r tests/performance/requirements.txt)") from None


SENDERS = 4  # To są procesy nadawców zdarzeń w obciążeniu.


async def _sender_asynchronously(address: str, device_id: str, key_hex: str, events_s: float, time_s: float) -> dict[str, Any]:
    """Pętla jednego procesu nadawcy wysyła żądania POST /api/queue z równomiernym tempem, do 64 równoległych."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    key = auth.DeviceKey(Ed25519PrivateKey.from_private_bytes(bytes.fromhex(key_hex)))
    sent = errors = 0
    delay: list[float] = []
    semaphore = asyncio.Semaphore(64)
    tasks: set[asyncio.Task[None]] = set()
    async with httpx.AsyncClient(base_url=address, timeout=30, limits=httpx.Limits(max_connections=80)) as pool:

        async def one_item(number: int) -> None:
            nonlocal sent, errors
            body = json.dumps({"kind": "test.load", "payload": {"n": number}}, separators=(",", ":")).encode()
            headers = {**key.headers("POST", "/api/queue", body, device_id), "content-type": "application/json"}
            start = time.perf_counter()
            try:
                answer = await pool.post("/api/queue", content=body, headers=headers)
                delay.append((time.perf_counter() - start) * 1000)
                if answer.status_code == 201:
                    sent += 1
                else:
                    errors += 1
            except httpx.HTTPError:
                errors += 1
            finally:
                semaphore.release()

        start = time.monotonic()
        next_item = start
        number = 0
        while time.monotonic() < start + time_s:
            now = time.monotonic()
            while next_item <= now and not semaphore.locked():
                await semaphore.acquire()
                task = asyncio.create_task(one_item(number))
                number += 1
                tasks.add(task)
                task.add_done_callback(tasks.discard)
                next_item += 1 / events_s
            if next_item < now - 1:
                next_item = now  # Nie nadrabiamy zaległości seriami.
            await asyncio.sleep(0.001)
        await asyncio.gather(*tasks, return_exceptions=True)
    return {"sent": sent, "errors": errors, "delay_ms": delay[:: max(1, len(delay) // 2000)], "cpu_s": time.process_time()}


def sender_process(address: str, device_id: str, key_hex: str, events_s: float, time_s: float, results: Any) -> None:
    results.put(asyncio.run(_sender_asynchronously(address, device_id, key_hex, events_s, time_s)))


async def new_client(server: ProbeServer, kind: str = "windows", name: str = "attempt") -> Any:
    """Rejestracja urządzenia w wątku (program bazy używa asyncio.run, niedozwolonego w działającej pętli)."""
    return await asyncio.to_thread(server.client, kind, name)


def percentile(values: list[float], p: float) -> float:
    if not values:
        return float("nan")
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(p / 100 * (len(ordered) - 1))))
    return ordered[index]


class WsClient:
    """Klient gniazda /ws zarejestrowanym urządzeniem; liczy zdarzenia według typu."""

    def __init__(self, server: ProbeServer, client: Any) -> None:
        self.server = server
        self.client = client
        self.events: dict[str, int] = {}
        self.close_code: int | None = None
        self.first_chunk_ts: float | None = None
        self._task: asyncio.Task[None] | None = None
        self.ws: Any = None

    async def connect(self) -> float:
        start = time.perf_counter()
        self.ws = await websockets.connect(self.server.address.replace("http", "ws") + "/ws", max_size=None, ping_interval=None)
        challenge = json.loads(await self.ws.recv())
        nonce = challenge["payload"]["nonce"]
        signature = self.client.key.sign(auth.challenge_text(nonce, self.client.id))
        await self.ws.send(json.dumps({
            "type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "status": "ok",
            "payload": {"deviceId": self.client.id, "signature": signature}, "timestamp": "2026-10-14T00:00:00.000Z",
        }))  # fmt: skip
        ready = json.loads(await self.ws.recv())
        assert ready["type"] == "stream.ready", ready
        return (time.perf_counter() - start) * 1000

    def listen(self) -> None:
        self._task = asyncio.create_task(self._loop())

    async def _loop(self) -> None:
        try:
            async for text in self.ws:
                # To jest tanie rozpoznanie najczęstszych zdarzeń (bez parsowania JSON przy tysiącach komunikatów na sekundę).
                if "queue.changed" in text[:200]:
                    kind = "queue.changed"
                else:
                    kind = json.loads(text)["type"]
                self.events[kind] = self.events.get(kind, 0) + 1
                if kind == "chat.chunk" and self.first_chunk_ts is None:
                    self.first_chunk_ts = time.perf_counter()
        except websockets.ConnectionClosed as exception:
            self.close_code = exception.rcvd.code if exception.rcvd else 1006

    async def close(self) -> None:
        if self.ws is not None:
            await self.ws.close()
        if self._task:
            await asyncio.gather(self._task, return_exceptions=True)


async def ttfb_measurement(server: ProbeServer, attempts: int = 200) -> dict[str, float]:
    client = await new_client(server)
    times = []
    for _ in range(attempts):
        start = time.perf_counter()
        with client.http.stream("GET", "/api/status", headers=client.headers("GET", "/api/status", b"")) as answer:
            times.append((time.perf_counter() - start) * 1000)  # Mierzymy czas do nagłówków odpowiedzi (jak %{time_starttransfer}).
            assert answer.status_code == 200
            answer.read()
    return {"p50_ms": percentile(times, 50), "p95_ms": percentile(times, 95), "max_ms": max(times), "attempts": attempts}


async def ws_connection_measurement(server: ProbeServer, attempts: int = 30) -> dict[str, float]:
    client = await new_client(server)
    times = []
    for _ in range(attempts):
        ws = WsClient(server, client)
        times.append(await ws.connect())
        await ws.close()
    return {"p50_ms": percentile(times, 50), "p95_ms": percentile(times, 95), "attempts": attempts}


def mock_base_ms() -> float:
    """Mierzymy czas do pierwszego wiersza wyjścia samego procesu mock-model (poza rdzeniem), odejmowany od pomiaru narzutu."""
    times = []
    for _ in range(10):
        start = time.perf_counter()
        process = subprocess.Popen([sys.executable, str(MODEL_MOCK), "--name", "welcome"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        process.stdin.close()
        process.stdout.readline()
        times.append((time.perf_counter() - start) * 1000)
        process.communicate()
    return statistics.median(times)


async def stream_overhead_measurement(server: ProbeServer, attempts: int = 20) -> dict[str, float]:
    client = await new_client(server)
    conversation = client.post("/api/conversations", {"title": "overhead"}).json()["conversationId"]
    overheads = []
    for i in range(attempts):
        ws = WsClient(server, client)
        await ws.connect()
        ws.listen()
        start = time.perf_counter()
        answer = await asyncio.to_thread(client.post, f"/api/conversations/{conversation}/messages", {"text": f"pytanie {i}", "clientId": f"n-{i}"})
        assert answer.status_code == 202, answer.text
        for _ in range(400):
            if ws.first_chunk_ts is not None:
                break
            await asyncio.sleep(0.005)
        assert ws.first_chunk_ts is not None, "nie doczekano pierwszego fragmentu"
        overheads.append((ws.first_chunk_ts - start) * 1000)
        await asyncio.sleep(0.3)  # Tura jest domknięta przed następną.
        await ws.close()
    base = mock_base_ms()
    net = [max(0.0, n - base) for n in overheads]
    return {"p50_ms": percentile(net, 50), "p95_ms": percentile(net, 95), "gross_p50_ms": percentile(overheads, 50),
            "mock_base_ms": base, "attempts": attempts}  # fmt: skip


async def load(server: ProbeServer, clients: int, event_target_s: int, time_s: float) -> dict[str, Any]:
    """Test uruchamia N klientów WS; źródłem zdarzeń jest POST /api/queue (każde wywołanie daje queue.changed rozsyłane do wszystkich klientów)."""
    senders = [await new_client(server, "windows", f"sender-{i}") for i in range(SENDERS)]
    receivers = []
    for i in range(clients):
        ws = WsClient(server, await new_client(server, "android", f"recipient-{i}"))
        await ws.connect()
        ws.listen()
        receivers.append(ws)
    rss_start = server.rss_mb()
    core_cpu_start, cpu_recipients_start = server.cpu_s(), time.process_time()
    # Nadawcy w osobnych procesach (podpis Ed25519 i HTTP w jednym procesie Pythona nasycają jeden rdzeń już przy ~700 żądań/s).
    context = multiprocessing.get_context("spawn")
    sender_results = context.Queue()
    processes = [
        context.Process(target=sender_process, args=(server.address, k.id, k.private_key_hex(), event_target_s / SENDERS, time_s, sender_results))
        for k in senders
    ]  # fmt: skip
    start = time.monotonic()
    for process in processes:
        process.start()
    peak_rss = rss_start
    while time.monotonic() < start + time_s:
        peak_rss = max(peak_rss, server.rss_mb())
        await asyncio.sleep(1)
    actual_time = time.monotonic() - start
    core_cpu = (server.cpu_s() - core_cpu_start) / actual_time
    cpu_recipients = (time.process_time() - cpu_recipients_start) / actual_time
    sums = [await asyncio.to_thread(sender_results.get, True, 60) for _ in processes]
    for process in processes:
        process.join(30)
    sent = sum(s["sent"] for s in sums)
    errors = sum(s["errors"] for s in sums)
    delay = [o for s in sums for o in s["delay_ms"]]
    generator_cpu = (cpu_recipients + sum(s["cpu_s"] for s in sums) / actual_time)
    await asyncio.sleep(2)
    peak_rss = max(peak_rss, server.rss_mb(), server.peak_rss_mb())
    received = [o.events.get("queue.changed", 0) for o in receivers]
    closed = [o.close_code for o in receivers if o.close_code is not None]
    for o in receivers:
        await o.close()
    return {
        "clients": clients, "event_target_s": event_target_s, "time_s": round(actual_time, 1),
        "sent_ok": sent, "errors_http": errors, "reached_events_s": round(sent / actual_time, 1),
        "api_p50_ms": percentile(delay, 50), "api_p95_ms": percentile(delay, 95),
        "received_min": min(received), "received_max": max(received),
        "clients_from_loss": sum(1 for o in received if o < sent), "closed_sockets": closed,
        "rss_start_mb": round(rss_start, 1), "rss_peak_mb": round(peak_rss, 1),
        "senders_processes": SENDERS, "cpu_core_cores": round(core_cpu, 2),
        "cpu_generator_cores": round(generator_cpu, 2), "cpu_recipients_cores": round(cpu_recipients, 2),
    }  # fmt: skip


K6_SCRIPT = """import http from 'k6/http';
import { check } from 'k6';
export const options = { vus: 50, duration: '10s' };
export default function () {
  const health = http.get(`${__ENV.ADDRESS}/api/health`);
  check(health, { 'health 200': (r) => r.status === 200 });
  const without_signature = http.get(`${__ENV.ADDRESS}/api/status`);
  check(without_signature, { 'status without signature 401': (r) => r.status === 401 });
}
"""


def k6_measurement_without_signature(server: ProbeServer) -> dict[str, Any]:
    """`k6` (jeśli dostępne) obciąża 50 użytkownikami wirtualnymi przez 10 s — /api/health i odrzucanie żądań bez podpisu (401). Informacyjnie."""
    import shutil
    import tempfile

    if shutil.which("k6") is None:
        return {"skipped": "k6 niedostępne"}
    directory = Path(tempfile.mkdtemp(prefix="too-k6-"))
    (directory / "health.js").write_text(K6_SCRIPT, encoding="utf-8")
    # Nosemgrep: dangerous-subprocess-use-audit -- stała lista argumentów, bez powłoki.
    result = subprocess.run(["k6", "run", "--quiet", "-e", f"ADDRESS={server.address}", "--summary-export", str(directory / "result.json"),
                            str(directory / "health.js")], capture_output=True, text=True, timeout=120, check=False)  # fmt: skip
    try:
        summary = json.loads((directory / "result.json").read_text(encoding="utf-8"))["metrics"]
    except (OSError, ValueError, KeyError):
        return {"error": f"k6 kod {result.returncode}", "stderr": result.stderr[-300:]}
    times = summary["http_req_duration"]
    return {"requests_s": round(summary["http_reqs"]["rate"], 1), "p95_ms": round(times["p(95)"], 2), "checks_ok": summary["checks"].get("passes", 0),
            "checks_failed": summary["checks"].get("fails", 0)}  # fmt: skip


async def offline_queue(server: ProbeServer) -> dict[str, Any]:
    """Kolejka offline (część rdzenia): 5 wiadomości z kluczami idempotencji jest powtórzonych po „zabiciu procesu” klienta; wynik jest w historii."""
    client = await new_client(server)
    conversation = client.post("/api/conversations", {"title": "offline"}).json()["conversationId"]
    keys = [f"offline-{i}-{uuid.uuid4().hex[:8]}" for i in range(5)]
    start = time.perf_counter()
    for i, key in enumerate(keys):
        client.post(f"/api/conversations/{conversation}/messages", {"text": f"wiadomość {i}", "clientId": key})
    for i, key in enumerate(keys):  # Klient po restarcie nie wie, co dotarło — wysyła ponownie całą kolejkę.
        repeated = client.post(f"/api/conversations/{conversation}/messages", {"text": f"wiadomość {i}", "clientId": key})
        assert repeated.json()["duplicate"] is True, repeated.text
    time_s = time.perf_counter() - start
    await asyncio.sleep(1.5)
    history = client.get(f"/api/conversations/{conversation}/messages?limit=100").json()["items"]
    user = [m["text"] for m in history if m["role"] == "user"]
    return {"delivered": len(user), "duplicates": len(user) - len(set(user)),
            "order_preserved": user == [f"wiadomość {i}" for i in range(5)], "time_s": round(time_s, 2)}  # fmt: skip


def rating(results: dict[str, Any], targets: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    load_result = results["load"]
    lines = [
        ("P14", "TTFB GET /api/status p95", results["ttfb"]["p95_ms"], targets["P14"]["p95_max"], "ms"),
        ("P14", "połączenie WS p95", results["ws"]["p95_ms"], targets["P14"]["ws_max"], "ms"),
        ("P14", "narzut rdzenia na strumień modelu p95 (netto)", results["overhead"]["p95_ms"], targets["P14"]["overhead_max"], "ms"),
        ("P13", "RSS w spoczynku", results["rss_resting_mb"], targets["P13"]["max"], "MB"),
        ("P13", f"RSS pod obciążeniem ({load_result['clients']} WS)", load_result["rss_peak_mb"], targets["P13"]["max_load"], "MB"),
        ("P09", "kolejka offline: utracone", 5 - results["offline"]["delivered"], 0, "szt."),
        ("P09", "kolejka offline: zdublowane", results["offline"]["duplicates"], 0, "szt."),
        ("P09", "kolejka offline: czas opróżnienia", results["offline"]["time_s"], targets["P09"]["max"], "s"),
        ("P13", f"przepustowość: osiągnięte zdarzenia/s (cel {load_result['event_target_s']})", load_result["reached_events_s"], None, "zdarz./s"),
        ("P13", "klienci WS z utratą zdarzeń / zamknięte gniazda", len(load_result["closed_sockets"]) + load_result["clients_from_loss"], 0, "szt."),
        # Zwykłe rozłączenia klientów i obciążenie nie mogą dawać wpisów ERROR (wcześniej każde rozłączenie WS dawało jeden).
        ("P14", "wpisy ERROR w dzienniku rdzenia", results["log_errors_server"], 0, "szt."),
    ]
    k6_result = results.get("k6_without_signature") or {}
    if "checks_failed" in k6_result:
        # Pod obciążeniem /api/health odpowiada 200, a żądanie bez podpisu dostaje 401, nie 429 ani 5xx.
        lines.append(("P14", "k6: niespełnione sprawdzenia (health 200, bez podpisu 401)", k6_result["checks_failed"], 0, "szt."))
    result = []
    for id_, name, measured_items, target, unit in lines:
        if target is None:
            passed_items = measured_items >= 0.9 * load_result["event_target_s"]
            text_target = f"≥ {int(0.9 * load_result['event_target_s'])}"
        else:
            passed_items = measured_items <= target
            text_target = f"≤ {target}"
        result.append({"id": id_, "metric": name, "measured": round(float(measured_items), 2), "target": text_target, "unit": unit,
                      "result": "PASS" if passed_items else "FAIL"})  # fmt: skip
    return result


async def run_benchmark(args: argparse.Namespace) -> int:
    targets = {m["id"]: m for m in json.loads((Path(__file__).with_name("targets.json")).read_text(encoding="utf-8"))["metrics"]}
    results: dict[str, Any] = {}
    server = ProbeServer(model_scenario="welcome")
    await asyncio.to_thread(server.__enter__)
    try:
        results["start_core_s"] = round(server.start_time_s, 2)
        await asyncio.sleep(1)
        results["rss_resting_mb"] = round(server.rss_mb(), 1)
        results["ttfb"] = await ttfb_measurement(server)
        results["ws"] = await ws_connection_measurement(server)
        results["overhead"] = await stream_overhead_measurement(server)
        results["offline"] = await offline_queue(server)
        results["load"] = await load(server, args.clients, args.target_events, args.load_s)
        results["k6_without_signature"] = await asyncio.to_thread(k6_measurement_without_signature, server)
        error_lines = [w for w in server.log().splitlines() if '"level": "ERROR"' in w]
        results["log_errors_server"] = len(error_lines)
        # Wynik zawiera rodzaje błędów z liczbą wystąpień (komunikat dziennika, najwyżej 200 znaków), bez pełnych wierszy dziennika.
        kinds: dict[str, int] = {}
        for line in error_lines:
            try:
                entry = json.loads(line)
                message = f"{entry.get('logger', '')}: {entry.get('msg', '')}"[:200]
            except ValueError:
                message = line[:200]
            kinds[message] = kinds.get(message, 0) + 1
        results["log_errors_kinds"] = dict(sorted(kinds.items(), key=lambda k: -k[1])[:10])
    finally:
        await asyncio.to_thread(server.__exit__, None, None, None)
    table = rating(results, targets)
    results["table"] = table
    directory = Path(args.results)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "performance-core.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{'ID':4} {'metric':62} {'measured':>10} {'target':>10} wynik")
    for w in table:
        print(f"{w['id']:4} {w['metric']:62} {w['measured']:>10} {w['target']:>10} {w['result']}")
    print(f"start rdzenia: {results['start_core_s']} s; błędy ERROR w dzienniku serwera: {results['log_errors_server']}")
    for message, count in results["log_errors_kinds"].items():
        print(f"  {count} × {message}")
    load_result = results["load"]
    print(f"obciążenie: {load_result['sent_ok']} zdarzeń w {load_result['time_s']} s, API p50/p95 = {load_result['api_p50_ms']:.0f}/{load_result['api_p95_ms']:.0f} ms, "
          f"CPU rdzenia {load_result['cpu_core_cores']} rdzenia, generator {load_result['cpu_generator_cores']} rdzenia")  # fmt: skip
    print(f"k6 (bez podpisu): {results['k6_without_signature']}")
    failed_items = [w for w in table if w["result"] != "PASS"]
    return 0 if args.only_report or not failed_items else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--load-s", type=float, default=120, help="czas obciążenia w sekundach (domyślnie 2 min)")
    parser.add_argument("--clients", type=int, default=20)
    parser.add_argument("--target-events", type=int, default=1000, help="docelowa liczba zdarzeń na sekundę")
    parser.add_argument("--results", default=str(Path(tempfile.gettempdir()) / "too-performance"))
    parser.add_argument("--only-report", action="store_true", help="nie zwracaj kodu ≠ 0 przy niespełnionych celach")
    return asyncio.run(run_benchmark(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
