# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Prawdziwy proces rdzenia (uvicorn) na bazie próbnej — wspólne narzędzie testów bezpieczeństwa i wydajności.

Wymaga klastra PostgreSQL z `tools/klaster-testowy.sh` (zmienne DANACO_TOO_TEST_PG_*) oraz zależności rdzenia
(+ `websockets` dla gniazda /ws w uvicorn). Proces ma własną bazę (tworzoną z migracjami i usuwaną po teście).

    with SerwerProba(model_scenariusz="powitanie") as serwer:
        klient = serwer.klient()           # zarejestrowane urządzenie typu full, podpisuje żądania Ed25519
        odpowiedz = klient.get("/api/stan")
        print(serwer.rss_mb(), serwer.dziennik())
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Self

import httpx
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

KORZEN = Path(__file__).resolve().parents[1]
for sciezka in (KORZEN / "tests" / "integration" / "core", KORZEN / "services" / "core" / "src", KORZEN / "packages" / "python"):
    if str(sciezka) not in sys.path:
        sys.path.insert(0, str(sciezka))

from danaco_too import auth
from pomocnik import MOCK_MODELU, BazaTestowa


def wolny_port() -> int:
    with socket.socket() as gniazdo:
        gniazdo.bind(("127.0.0.1", 0))
        return int(gniazdo.getsockname()[1])


class KlientHttp:
    """Urządzenie referencyjne dla prawdziwego serwera: podpisuje żądania jak klienty."""

    def __init__(self, adres: str, typ: str = "windows", nazwa: str = "proba") -> None:
        self.adres = adres
        self.typ = typ
        self.nazwa = nazwa
        self.klucz = auth.KluczUrzadzenia()
        self.id: str | None = None
        self.http = httpx.Client(base_url=adres, timeout=30)

    def zarejestruj(self, kod: str) -> httpx.Response:
        dane = {"pairingCode": kod, "deviceName": self.nazwa, "deviceType": self.typ, "publicKey": self.klucz.publiczny_b64}
        cialo = json.dumps(dane, separators=(",", ":")).encode()
        naglowki = self.klucz.naglowki("POST", "/api/urzadzenia/rejestracja", cialo, auth.REJESTRACJA)
        odpowiedz = self.http.post("/api/urzadzenia/rejestracja", content=cialo,
                                   headers={**naglowki, "content-type": "application/json"})  # fmt: skip
        if odpowiedz.status_code == 201:
            self.id = odpowiedz.json()["deviceId"]
        return odpowiedz

    def klucz_prywatny_hex(self) -> str:
        """Klucz prywatny urządzenia (32 bajty, hex) — do przekazania procesom nadawców obciążenia."""
        return self.klucz.prywatny.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption()).hex()

    def naglowki(self, metoda: str, cel: str, cialo: bytes) -> dict[str, str]:
        return {**self.klucz.naglowki(metoda, cel, cialo, self.id or ""), "content-type": "application/json"}

    def zadanie(self, metoda: str, cel: str, dane: Any = None) -> httpx.Response:
        cialo = b"" if dane is None else json.dumps(dane, separators=(",", ":"), ensure_ascii=False).encode()
        return self.http.request(metoda, cel, content=cialo, headers=self.naglowki(metoda, cel, cialo))

    def get(self, cel: str) -> httpx.Response:
        return self.zadanie("GET", cel)

    def post(self, cel: str, dane: Any = None) -> httpx.Response:
        return self.zadanie("POST", cel, dane)


class SerwerProba:
    def __init__(self, model_scenariusz: str | None = "powitanie", poziom_logu: str = "INFO", **konfiguracja: Any) -> None:
        self.baza = BazaTestowa(**konfiguracja)
        self.model_scenariusz = model_scenariusz
        self.poziom_logu = poziom_logu
        self.port = wolny_port()
        self.adres = f"http://127.0.0.1:{self.port}"
        self.proces: subprocess.Popen[bytes] | None = None
        self._plik_logu = Path(tempfile.mkdtemp(prefix="too-serwer-", dir=os.environ.get("TMPDIR") or None)) / "serwer.log"
        self.czas_startu_s = 0.0

    def __enter__(self) -> Self:
        self.baza.utworz()
        srodowisko = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "TMPDIR")}
        srodowisko.update({
            "DANACO_TOO_PG_HOST": os.environ["DANACO_TOO_TEST_PG_HOST"],
            "DANACO_TOO_PG_PORT": os.environ["DANACO_TOO_TEST_PG_PORT"],
            "DANACO_TOO_PG_USER": os.environ.get("DANACO_TOO_TEST_PG_USER", "admin"),
            "DANACO_TOO_PG_DATABASE": self.baza.nazwa, "DANACO_TOO_PORT": str(self.port),
            "DANACO_TOO_LOG_LEVEL": self.poziom_logu, "DANACO_TOO_SYNC_INTERVAL_S": "0", "DANACO_TOO_EMBEDDER": "hash",
            "PYTHONPATH": os.pathsep.join(str(p) for p in (KORZEN / "services" / "core" / "src", KORZEN / "packages" / "python")),
            "PYTHONDONTWRITEBYTECODE": "1",
        })  # fmt: skip
        if self.model_scenariusz:
            srodowisko["DANACO_TOO_MODEL_MODE"] = "cli"
            srodowisko["DANACO_TOO_MODEL_COMMAND"] = json.dumps([sys.executable, str(MOCK_MODELU), "--name", self.model_scenariusz])
        plik = self._plik_logu.open("wb")
        start = time.monotonic()
        # nosemgrep: dangerous-subprocess-use-audit -- stała lista argumentów (interpreter testowy), bez powłoki i bez danych zewnętrznych
        self.proces = subprocess.Popen([sys.executable, "-m", "danaco_too"], env=srodowisko, stdout=plik, stderr=subprocess.STDOUT)
        koniec = start + 40
        while time.monotonic() < koniec:
            if self.proces.poll() is not None:
                raise RuntimeError(f"serwer próbny zakończył się kodem {self.proces.returncode}:\n{self.dziennik()[-2000:]}")
            try:
                if httpx.get(f"{self.adres}/api/zdrowie", timeout=1).status_code == 200:
                    self.czas_startu_s = time.monotonic() - start
                    return self
            except httpx.HTTPError:
                time.sleep(0.05)
        raise RuntimeError("serwer próbny nie wystartował w 40 s")

    def __exit__(self, *wyjatek: object) -> None:
        if self.proces is not None and self.proces.poll() is None:
            self.proces.terminate()
            try:
                self.proces.wait(10)
            except subprocess.TimeoutExpired:
                self.proces.kill()
        self.baza.usun()

    def klient(self, typ: str = "windows", nazwa: str = "proba") -> KlientHttp:
        kod = auth.nowy_kod_rejestracji()
        from datetime import UTC, datetime, timedelta

        self.baza.sql("INSERT INTO pairing_codes (code_hash, expires_at, created_by) VALUES ($1, $2, 'admin:test')",
                      auth.skrot_kodu(kod), datetime.now(UTC) + timedelta(seconds=600))  # fmt: skip
        klient = KlientHttp(self.adres, typ, nazwa)
        odpowiedz = klient.zarejestruj(kod)
        assert odpowiedz.status_code == 201, odpowiedz.text
        return klient

    def dziennik(self) -> str:
        return self._plik_logu.read_text(encoding="utf-8", errors="replace") if self._plik_logu.exists() else ""

    def rss_mb(self) -> float:
        """Rezydentna pamięć procesu rdzenia (VmRSS z /proc) w MB."""
        assert self.proces is not None
        for wiersz in Path(f"/proc/{self.proces.pid}/status").read_text().splitlines():
            if wiersz.startswith("VmRSS:"):
                return int(wiersz.split()[1]) / 1024
        return 0.0

    def cpu_s(self) -> float:
        """Skumulowany czas procesora procesu rdzenia (utime + stime z /proc) w sekundach."""
        assert self.proces is not None
        pola = Path(f"/proc/{self.proces.pid}/stat").read_text().rsplit(")", 1)[1].split()
        return (int(pola[11]) + int(pola[12])) / os.sysconf("SC_CLK_TCK")

    def szczyt_rss_mb(self) -> float:
        assert self.proces is not None
        for wiersz in Path(f"/proc/{self.proces.pid}/status").read_text().splitlines():
            if wiersz.startswith("VmHWM:"):
                return int(wiersz.split()[1]) / 1024
        return 0.0
