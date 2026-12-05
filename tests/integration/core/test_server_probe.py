# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Próbna instancja rdzenia na wolnym porcie lokalnym (uvicorn jako osobny proces) + mock procesu Code CLI.

Sprawdza to, co widzi Danaco Official: start z konfiguracji środowiska, /api/health, rejestrację kodem z konsoli admin,
podpisane żądania po prawdziwym HTTP, strumień SSE na żywo, dziennik techniczny bez treści i łagodne zakończenie (SIGTERM).
"""

import http.client
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import uuid

from danaco_too import auth
from helpers import KORZEN, MOCK_MODELU, BazaTestowa, wymagaj_bazy


def wolny_port() -> int:
    with socket.socket() as gniazdo:
        gniazdo.bind(("127.0.0.1", 0))
        return gniazdo.getsockname()[1]


@wymagaj_bazy
class TestInstancjaProbna(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.baza = BazaTestowa()
        cls.config = cls.baza.utworz()
        cls.port = wolny_port()
        cls.srodowisko = {
            **{k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL") if k in os.environ},
            "PYTHONPATH": f"{KORZEN / 'services/core/src'}:{KORZEN / 'packages/python'}", "PYTHONDONTWRITEBYTECODE": "1",
            "DANACO_TOO_HOST": "127.0.0.1", "DANACO_TOO_PORT": str(cls.port), "DANACO_TOO_LOG_LEVEL": "INFO",
            "DANACO_TOO_PG_HOST": cls.config.pg_host, "DANACO_TOO_PG_PORT": str(cls.config.pg_port),
            "DANACO_TOO_PG_USER": cls.config.pg_user, "DANACO_TOO_PG_DATABASE": cls.baza.nazwa,
            "DANACO_TOO_EMBEDDER": "hash", "DANACO_TOO_SYNC_INTERVAL_S": "0",
            "DANACO_TOO_MODEL_MODE": "cli",
            "DANACO_TOO_MODEL_COMMAND": json.dumps([sys.executable, str(MOCK_MODELU), "--name", "strumien_dlugi"]),
        }  # fmt: skip
        # Wyjście serwera trafia do pliku tymczasowego, a nie do rury: nieczytana rura zapełniłaby bufor i zablokowała serwer (ustalenie „Nieczytany stdout=PIPE serwera”).
        cls.dziennik = tempfile.TemporaryFile(mode="w+", encoding="utf-8")  # noqa: SIM115 - zamykany w tearDownClass
        cls.proces = subprocess.Popen(
            [sys.executable, "-m", "danaco_too"], env=cls.srodowisko, stdout=cls.dziennik, stderr=subprocess.STDOUT
        )
        cls.adres = f"http://127.0.0.1:{cls.port}"
        koniec = time.monotonic() + 30
        while time.monotonic() < koniec:
            if cls.proces.poll() is not None:
                raise AssertionError("rdzeń zakończył się przy starcie: " + cls.wyjscie_serwera())
            try:
                with urllib.request.urlopen(f"{cls.adres}/api/health", timeout=1):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise AssertionError("rdzeń nie odpowiada na /api/health")

    @classmethod
    def wyjscie_serwera(cls) -> str:
        """Dotychczasowe wyjście serwera (stdout i stderr) z pliku tymczasowego."""
        cls.dziennik.flush()
        cls.dziennik.seek(0)
        return cls.dziennik.read()

    @classmethod
    def tearDownClass(cls) -> None:
        if cls.proces.poll() is None:
            cls.proces.send_signal(signal.SIGTERM)
            try:
                cls.proces.wait(timeout=15)
            except subprocess.TimeoutExpired:
                cls.proces.kill()
        cls.dziennik.close()
        cls.baza.usun()

    # --- pomocnicze ------------------------------------------------------------------------------------------

    def zadanie(self, klucz: auth.KluczUrzadzenia, device_id: str, metoda: str, sciezka: str, dane=None):
        cialo = b"" if dane is None else json.dumps(dane, separators=(",", ":")).encode()
        naglowki = klucz.naglowki(metoda, sciezka, cialo, device_id)
        zadanie = urllib.request.Request(f"{self.adres}{sciezka}", data=cialo or None, method=metoda,
                                         headers={**naglowki, "Content-Type": "application/json"})  # fmt: skip
        try:
            with urllib.request.urlopen(zadanie, timeout=15) as odpowiedz:
                return odpowiedz.status, json.loads(odpowiedz.read() or b"{}")
        except urllib.error.HTTPError as blad:
            return blad.code, json.loads(blad.read() or b"{}")

    def zarejestruj(self) -> tuple[auth.KluczUrzadzenia, str]:
        konsola = subprocess.run(
            [sys.executable, "-m", "danaco_too.admin", "pair"], env=self.srodowisko, capture_output=True, text=True, timeout=60, check=False
        )
        self.assertEqual(konsola.returncode, 0, konsola.stderr)
        kod = konsola.stdout.split("Kod rejestracji: ")[1].split()[0]
        klucz = auth.KluczUrzadzenia()
        dane = {"pairingCode": kod, "deviceName": "próbne", "deviceType": "windows", "publicKey": klucz.publiczny_b64}
        status, odpowiedz = self.zadanie(klucz, auth.REJESTRACJA, "POST", "/api/devices/registration", dane)
        self.assertEqual(status, 201, odpowiedz)
        return klucz, odpowiedz["deviceId"]

    # --- testy ------------------------------------------------------------------------------------------------

    def test_zdrowie_i_nieznane_sciezki(self) -> None:
        with urllib.request.urlopen(f"{self.adres}/api/health", timeout=5) as odpowiedz:
            dane = json.loads(odpowiedz.read())
        self.assertEqual((dane["status"], dane["version"]), ("ok", "0.2.0"))
        with self.assertRaises(urllib.error.HTTPError) as kontekst:
            urllib.request.urlopen(f"{self.adres}/api/nie-ma", timeout=5)
        self.assertEqual(kontekst.exception.code, 404)
        with self.assertRaises(urllib.error.HTTPError) as kontekst:
            urllib.request.urlopen(f"{self.adres}/api/conversations", timeout=5)  # bez podpisu
        self.assertEqual(kontekst.exception.code, 401)

    def test_pelna_sciezka_klienta_rejestracja_wiadomosc_strumien_sse_na_zywo(self) -> None:
        klucz, id_urzadzenia = self.zarejestruj()
        status, rozmowa = self.zadanie(klucz, id_urzadzenia, "POST", "/api/conversations", {"title": "próba"})
        self.assertEqual(status, 201)
        id_rozmowy = rozmowa["conversationId"]

        polaczenie = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        polaczenie.request("GET", "/api/events", headers=klucz.naglowki("GET", "/api/events", b"", id_urzadzenia))
        odpowiedz = polaczenie.getresponse()
        self.assertEqual(odpowiedz.status, 200)
        self.assertTrue(odpowiedz.getheader("Content-Type").startswith("text/event-stream"))

        def nastepne_zdarzenie() -> tuple[str, dict]:
            nazwa, dane = None, None
            while True:
                linia = odpowiedz.readline().decode("utf-8").rstrip("\n")
                if linia.startswith("event: "):
                    nazwa = linia[7:]
                elif linia.startswith("data: "):
                    dane = json.loads(linia[6:])
                elif linia == "" and nazwa:
                    return nazwa, dane

        try:
            self.assertEqual(nastepne_zdarzenie()[0], "stream.ready")
            status, przyjeta = self.zadanie(klucz, id_urzadzenia, "POST", f"/api/conversations/{id_rozmowy}/messages",
                                            {"text": "TAJNA-TRESC-SERWER-PROBNY", "clientId": "p-1"})  # fmt: skip
            self.assertEqual(status, 202, przyjeta)
            fragmenty = []
            while True:
                nazwa, koperta = nastepne_zdarzenie()
                if nazwa == "chat.chunk":
                    fragmenty.append(koperta["payload"]["text"])
                if nazwa == "chat.end":
                    break
            self.assertEqual("".join(fragmenty), "abcdefgh")
            self.assertGreaterEqual(len(fragmenty), 3)
        finally:
            polaczenie.close()
        status, historia = self.zadanie(klucz, id_urzadzenia, "GET", f"/api/conversations/{id_rozmowy}/messages")
        self.assertEqual([m["role"] for m in historia["items"]], ["user", "assistant"])
        liczba_audytu = self.baza.sql("SELECT count(*) FROM audit_log WHERE conversation_id = $1", uuid.UUID(id_rozmowy), wartosc=True)
        self.assertGreaterEqual(liczba_audytu, 2)  # dowód z planu: ≥ 2 wpisy audytu na rozmowę

    def test_zzz_dziennik_techniczny_nie_zawiera_tresci_a_zakonczenie_jest_lagodne(self) -> None:
        """Ostatni test klasy (kolejność alfabetyczna): SIGTERM, czysty kod wyjścia, zwolniony port, dziennik JSON."""
        self.proces.send_signal(signal.SIGTERM)
        kod = self.proces.wait(timeout=30)
        # uvicorn po łagodnym zamknięciu ponownie podnosi przechwycony sygnał, więc kod bywa 0 albo −SIGTERM;
        # systemd traktuje SIGTERM wysłany przez siebie jako zakończenie prawidłowe
        self.assertIn(kod, (0, -signal.SIGTERM))
        wyjscie = self.wyjscie_serwera()
        self.assertIn("Application shutdown complete", wyjscie)  # wyłączenie aplikacji (zamknięcie puli bazy) wykonane
        self.assertNotIn("TAJNA-TRESC-SERWER-PROBNY", wyjscie)
        wiersze = [w for w in wyjscie.splitlines() if w.strip()]
        self.assertTrue(wiersze)
        for wiersz in wiersze:
            if wiersz.startswith("{"):
                json.loads(wiersz)  # dziennik techniczny to JSON jeden obiekt na wiersz
        with socket.socket() as gniazdo:
            gniazdo.settimeout(1)
            self.assertNotEqual(gniazdo.connect_ex(("127.0.0.1", self.port)), 0, "port nadal zajęty po zakończeniu")


if __name__ == "__main__":
    unittest.main()
