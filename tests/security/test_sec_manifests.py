# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kontrola manifestów klientów: uprawnienia Androida, CSP rozszerzenia (MV3) i CSP Tauri.

Korzeń aplikacji można zmienić zmienną `DANACO_TOO_APPS` (np. kopia gałęzi z klientem); rozpakowane artefakty
rozszerzenia wskazuje `DANACO_TOO_ARTEFAKTY` (katalogi rozdzielone dwukropkiem). Testy Androida i Tauri pomijają się, gdy
odpowiedniego manifestu nie ma. Manifesty rozszerzenia (apps/extension, Chromium i Firefox) powstają z `zbudujManifest`
przez `node` (oraz z dist/*/manifest.json, gdy istnieją); bez `node` test się pomija, a przy `LADDER_RELEASE=1` kończy błędem.
Na końcu regresja `tools/secret-scan.sh` dla nazw plików z polskimi znakami (repozytorium tymczasowe).
"""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import ClassVar

KORZEN = Path(__file__).resolve().parents[2]
APPS = Path(os.environ.get("DANACO_TOO_APPS", KORZEN / "apps"))
ARTEFAKTY = [Path(p) for p in os.environ.get("DANACO_TOO_ARTEFAKTY", "").split(":") if p]
POMIJANE = {"node_modules", "target", "build", ".gradle", ".git"}


def _manifesty_android() -> list[Path]:
    return sorted(p for p in APPS.rglob("AndroidManifest.xml") if not (POMIJANE & set(p.parts)))


@unittest.skipUnless(_manifesty_android(), "brak AndroidManifest.xml (klient Android niedostępny)")
class TestAndroidUprawnienia(unittest.TestCase):
    """Uprawnienia Androida: tylko z listy odbioru; ruch jawny, kopie zapasowe i debugowanie wyłączone."""

    ANDROID = "{http://schemas.android.com/apk/res/android}"
    DOZWOLONE: ClassVar[set[str]] = {"INTERNET", "ACCESS_NETWORK_STATE", "POST_NOTIFICATIONS", "RECORD_AUDIO", "RECEIVE_SMS", "READ_SMS", "SEND_SMS",
                 "READ_PHONE_STATE", "READ_CALL_LOG", "SYSTEM_ALERT_WINDOW", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE",
                 "FOREGROUND_SERVICE_SPECIAL_USE", "FOREGROUND_SERVICE_DATA_SYNC", "USE_BIOMETRIC", "RECEIVE_BOOT_COMPLETED",
                 "WAKE_LOCK", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "BIND_NOTIFICATION_LISTENER_SERVICE",
                 "BIND_ACCESSIBILITY_SERVICE", "VIBRATE", "READ_CONTACTS", "MODIFY_AUDIO_SETTINGS", "BLUETOOTH_CONNECT",
                 "ACCESS_NOTIFICATION_POLICY", "USE_FULL_SCREEN_INTENT", "SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM",
                 # decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Głos jest trybem głównym”: panel asystenta włącza ekran przy przytrzymaniu przycisku —
                 # wymaga TURN_SCREEN_ON. CoreConnectionService ma typ remoteMessaging (SMS/połączenia do rdzenia w tle),
                 # co na API 34+ wymaga FOREGROUND_SERVICE_REMOTE_MESSAGING. Oba ograniczone do tych zastosowań.
                 "TURN_SCREEN_ON", "FOREGROUND_SERVICE_REMOTE_MESSAGING",
                 # ADR-15 (decyzja właściciela — pełna autonomia na jego polecenie): model dzwoni wprost (CALL_PHONE)
                 # oraz odbiera i odrzuca połączenia (ANSWER_PHONE_CALLS), wyłącznie na polecenie właściciela.
                 "CALL_PHONE", "ANSWER_PHONE_CALLS"}  # fmt: skip
    ZAKAZANE: ClassVar[set[str]] = {"ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "CAMERA", "READ_EXTERNAL_STORAGE",
                "WRITE_EXTERNAL_STORAGE", "MANAGE_EXTERNAL_STORAGE", "REQUEST_INSTALL_PACKAGES", "QUERY_ALL_PACKAGES", "READ_MEDIA_IMAGES",
                "READ_MEDIA_VIDEO", "READ_MEDIA_AUDIO", "WRITE_SETTINGS", "PROCESS_OUTGOING_CALLS", "READ_CALENDAR",
                "WRITE_CALENDAR", "GET_ACCOUNTS", "BODY_SENSORS"}  # fmt: skip

    def _glowny(self) -> ET.Element:
        glowne = [p for p in _manifesty_android() if "main" in p.parts] or _manifesty_android()
        return ET.parse(glowne[0]).getroot()

    def test_uprawnienia_tylko_z_listy_odbioru(self) -> None:
        zadane = {u.get(f"{self.ANDROID}name", "").rsplit(".", 1)[-1] for u in self._glowny().iter("uses-permission")}
        self.assertEqual(zadane & self.ZAKAZANE, set(), "uprawnienia zakazane")
        self.assertEqual(zadane - self.DOZWOLONE - self.ZAKAZANE, set(), "uprawnienia spoza listy dozwolonych (wymaga decyzji)")

    def test_ruch_jawny_kopie_i_debug_wylaczone(self) -> None:
        aplikacja = self._glowny().find("application")
        self.assertIsNotNone(aplikacja)
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}usesCleartextTraffic"), "true")
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}allowBackup"), "true", "allowBackup=true pozwala wyciągnąć dane przez kopię adb")
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}debuggable"), "true")

    # Systemowe punkty wejścia asystenta: system (Android) wywołuje je przez akcje ASSIST/VOICE_COMMAND
    # i RecognitionService, więc muszą być `exported` z intent-filterem i nie mogą być chronione uprawnieniem
    # (żadna aplikacja nie posiada uprawnienia systemu). Treść przychodząca tą drogą jest traktowana jak dane
    # (ochrona przed wstrzyknięciem w AsystentActivity: nie przyjmuje dowolnego EXTRA_TEKST od obcych aplikacji).
    WEJSCIA_SYSTEMOWE: ClassVar[set[str]] = {".asystent.AsystentActivity", ".asystent.TooRozpoznawanieService"}

    def test_komponenty_dostepne_z_zewnatrz_sa_chronione(self) -> None:
        aplikacja = self._glowny().find("application")
        for komponent in list(aplikacja):
            if komponent.tag not in {"activity", "service", "receiver", "provider"}:
                continue
            nazwa = komponent.get(f"{self.ANDROID}name")
            otwarty = komponent.get(f"{self.ANDROID}exported") == "true" or komponent.find("intent-filter") is not None
            glowne_wejscie = any(a.get(f"{self.ANDROID}name") == "android.intent.action.MAIN" for a in komponent.iter("action"))
            chroniony = komponent.get(f"{self.ANDROID}permission") is not None
            with self.subTest(komponent=nazwa):
                if otwarty and not glowne_wejscie and not chroniony and nazwa not in self.WEJSCIA_SYSTEMOWE:
                    self.assertEqual(komponent.get(f"{self.ANDROID}exported"), "false", "komponent dostępny z zewnątrz bez uprawnienia")


ROZSZERZENIE = APPS / "extension"
MANIFEST_MJS = ROZSZERZENIE / "scripts" / "manifest.mjs"
WYMAGAJ_NODE = os.environ.get("LADDER_RELEASE") == "1"


def _manifesty_rozszerzenia() -> dict[str, dict]:
    """Manifesty Chromium i Firefox rozszerzenia (apps/extension): z `zbudujManifest` (node), a gdy istnieją — także z dist/*/manifest.json."""
    wynik: dict[str, dict] = {}
    node = shutil.which("node")
    if node and MANIFEST_MJS.exists():
        wersja = json.loads((KORZEN / "contracts" / "schemas" / "version.json").read_text(encoding="utf-8"))["wersja"]
        kod = (
            f"import {{ zbudujManifest }} from {json.dumps(MANIFEST_MJS.as_uri())};\n"
            f"const w = {json.dumps(wersja)};\n"
            "console.log(JSON.stringify({ chromium: zbudujManifest('chromium', { wersja: w }), firefox: zbudujManifest('firefox', { wersja: w }) }));\n"
        )
        przebieg = subprocess.run([node, "--input-type=module", "-e", kod], capture_output=True, text=True, timeout=60, check=False)
        if przebieg.returncode != 0:
            raise RuntimeError(f"zbudujManifest nie działa: {przebieg.stderr.strip()}")
        for cel, manifest in json.loads(przebieg.stdout).items():
            wynik[f"{cel} (zbudujManifest)"] = manifest
    for cel in ("chromium", "firefox"):
        plik = ROZSZERZENIE / "dist" / cel / "manifest.json"
        if plik.exists():
            wynik[f"{cel} (dist)"] = json.loads(plik.read_text(encoding="utf-8"))
    for katalog in ARTEFAKTY:
        if (katalog / "manifest.json").exists():
            wynik[f"artefakt {katalog.name}"] = json.loads((katalog / "manifest.json").read_text(encoding="utf-8"))
    return wynik


def _dyrektywy(csp: str) -> dict[str, list[str]]:
    wynik: dict[str, list[str]] = {}
    for dyrektywa in csp.split(";"):
        czesci = dyrektywa.split()
        if czesci:
            wynik[czesci[0]] = czesci[1:]
    return wynik


class TestCspRozszerzenia(unittest.TestCase):
    """CSP i uprawnienia rozszerzenia (decyzja „Rozszerzenie przeglądarki (Manifest V3)”): manifesty Chromium i Firefox z apps/extension.

    Bez `node` testy pomijają się; przy `LADDER_RELEASE=1` (bramka wydania) brak `node` jest błędem.
    """

    manifesty: ClassVar[dict[str, dict]] = {}

    @classmethod
    def setUpClass(cls) -> None:
        if not shutil.which("node"):
            if WYMAGAJ_NODE:
                raise AssertionError("LADDER_RELEASE=1: brak `node` — nie można zbudować manifestów rozszerzenia")
            raise unittest.SkipTest("brak `node` — manifesty rozszerzenia nie zostały sprawdzone")
        if not MANIFEST_MJS.exists():
            raise AssertionError(f"brak {MANIFEST_MJS.relative_to(KORZEN)}")
        cls.manifesty = _manifesty_rozszerzenia()
        if not cls.manifesty:
            raise AssertionError("nie udało się odczytać żadnego manifestu rozszerzenia")

    def test_manifest_v3_i_csp_bez_unsafe(self) -> None:
        for nazwa, manifest in self.manifesty.items():
            with self.subTest(manifest=nazwa):
                self.assertEqual(manifest.get("manifest_version"), 3)
                csp = (manifest.get("content_security_policy") or {}).get("extension_pages", "")
                self.assertTrue(csp, "brak content_security_policy.extension_pages")
                dyrektywy = _dyrektywy(csp)
                for zakazane in ("'unsafe-eval'", "'unsafe-inline'"):
                    self.assertNotIn(zakazane, dyrektywy.get("script-src", []), f"script-src zawiera {zakazane}")
                self.assertEqual(dyrektywy.get("script-src"), ["'self'"])
                self.assertEqual(dyrektywy.get("object-src"), ["'none'"])
                self.assertIn("data:", dyrektywy.get("img-src", []), "decyzja „Rozszerzenie przeglądarki (Manifest V3)”: obrazy data: są dopuszczone w img-src")
                for dyrektywa, zrodla in dyrektywy.items():
                    if dyrektywa != "img-src":
                        self.assertNotIn("data:", zrodla, f"data: poza img-src ({dyrektywa})")
                    self.assertNotIn("*", zrodla, f"{dyrektywa}: źródło-wieloznacznik")
                    self.assertNotIn("'unsafe-eval'", zrodla, f"{dyrektywa}: unsafe-eval")
                # Połączenia: tylko 'self' i adres rdzenia po TLS (https/wss); jawne http:/ws: tylko w buildzie E2E (dist-e2e, nie wydawanym).
                polaczenia = " ".join(dyrektywy.get("connect-src", []))
                self.assertNotRegex(polaczenia, r"(?<![a-z])(http|ws):", "connect-src dopuszcza ruch jawny")

    def test_uprawnienia_hostow(self) -> None:
        # decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Poziom urządzeń”: rozszerzenie ma poziom full i maksymalne uprawnienia — <all_urls>, stały skrypt treści
        # i `tabs` są świadomie dopuszczone (model wykonuje polecenia właściciela na dowolnej stronie).
        # Nadal zakazane pozostają uprawnienia spoza tej potrzeby oraz przyjmowanie wiadomości ze stron.
        for nazwa, manifest in self.manifesty.items():
            with self.subTest(manifest=nazwa):
                for zakazane in ("debugger", "management", "proxy", "webRequestBlocking", "cookies", "history"):
                    self.assertNotIn(zakazane, manifest.get("permissions", []))
                self.assertNotIn("externally_connectable", manifest, "rozszerzenie nie powinno przyjmować wiadomości ze stron")


def _konfiguracje_tauri() -> list[Path]:
    return sorted(p for p in (APPS / "windows").rglob("tauri.conf.json") if not (POMIJANE & set(p.parts)))


@unittest.skipUnless(_konfiguracje_tauri(), "brak tauri.conf.json (klient Windows niedostępny)")
class TestCspTauri(unittest.TestCase):
    def test_csp_i_uprawnienia_okna(self) -> None:
        sciezka = _konfiguracje_tauri()[0]
        konfiguracja = json.loads(sciezka.read_text(encoding="utf-8"))
        bezpieczenstwo = (konfiguracja.get("app") or konfiguracja.get("tauri") or {}).get("security", {})
        csp = bezpieczenstwo.get("csp")
        csp = json.dumps(csp) if isinstance(csp, dict) else (csp or "")
        self.assertTrue(csp, "brak CSP w konfiguracji Tauri (csp: null wyłącza ochronę)")
        # Rozbij na dyrektywy: 'unsafe-inline' dla style-src jest dopuszczone (koncesja na style natywne Tauri,
        # nie daje wykonania skryptu); dla script-src pozostaje zakazane. unsafe-eval, ruch jawny i wildcard
        # zakazane wszędzie.
        dyrektywy = {d.split()[0]: d for d in csp.split(";") if d.strip()}
        skrypt = dyrektywy.get("script-src", "")
        for zakazane in ("unsafe-eval", "unsafe-inline"):
            self.assertNotIn(zakazane, skrypt, f"script-src dopuszcza {zakazane}")
        # http://ipc.localhost to standardowy kanał IPC Tauri 2 (nie sieć) — dopuszczony; inny ruch jawny zakazany.
        csp_bez_ipc = csp.replace("http://ipc.localhost", "")
        for zakazane in ("unsafe-eval", "http://", " *"):
            self.assertNotIn(zakazane, csp_bez_ipc)
        self.assertFalse(bezpieczenstwo.get("dangerousDisableAssetCspModification"))
        for plik in sciezka.parent.rglob("capabilities/*.json"):
            dane = json.loads(plik.read_text(encoding="utf-8"))
            tekst = json.dumps(dane)
            for zakazane in ("shell:allow-execute", "shell:allow-spawn", "fs:allow-write", "fs:scope"):
                self.assertNotIn(zakazane, tekst, f"{plik.name}: szerokie uprawnienie {zakazane}")
            # http:default jest dopuszczone wyłącznie z zawężeniem `allow` do adresu rdzenia (decyzja „Windows: Tauri 2, aktualizacje, pomocnik przy kursorze”: HTTP rdzenia
            # wykonuje Rust, nie webview). Bez listy `allow` oznacza dostęp do dowolnego hosta i jest zakazane.
            for upr in dane.get("permissions", []):
                if isinstance(upr, dict) and upr.get("identifier") == "http:default":
                    self.assertTrue(upr.get("allow"), f"{plik.name}: http:default bez zawężenia allow")
                else:
                    self.assertNotEqual(upr, "http:default", f"{plik.name}: http:default bez zawężenia allow")


@unittest.skipUnless(shutil.which("git") and shutil.which("bash"), "brak git albo bash")
class TestSkanSekretowNazwyPlikow(unittest.TestCase):
    """Regresja ustalenia „Skan sekretów pomija nazwy spoza ASCII”: `tools/secret-scan.sh` widzi pliki o nazwach z polskimi znakami (bez cytowania ścieżek przez git)."""

    def _repozytorium(self, katalog: Path) -> None:
        (katalog / "tools").mkdir()
        for nazwa in ("secret-scan.sh", "secret-patterns.txt"):
            shutil.copy(KORZEN / "tools" / nazwa, katalog / "tools" / nazwa)
        subprocess.run(["git", "init", "-q"], cwd=katalog, check=True)

    def _skan(self, katalog: Path) -> subprocess.CompletedProcess[str]:
        return subprocess.run(["bash", "tools/secret-scan.sh"], cwd=katalog, capture_output=True, text=True, check=False)

    def test_klucz_prywatny_w_pliku_z_polskimi_znakami_daje_blad(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            katalog = Path(tmp)
            self._repozytorium(katalog)
            (katalog / "dostępy-żółć.txt").write_text("-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n", encoding="utf-8")
            subprocess.run(["git", "add", "-A"], cwd=katalog, check=True)
            wynik = self._skan(katalog)
            self.assertNotEqual(wynik.returncode, 0, wynik.stdout + wynik.stderr)
            self.assertIn("dostępy-żółć.txt", wynik.stderr)
            self.assertNotIn("AAAA", wynik.stdout + wynik.stderr, "skan nie może wypisywać wartości")

    def test_czysty_plik_przechodzi(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            katalog = Path(tmp)
            self._repozytorium(katalog)
            (katalog / "żółć.txt").write_text("zwykły tekst\n", encoding="utf-8")
            subprocess.run(["git", "add", "-A"], cwd=katalog, check=True)
            self.assertEqual(self._skan(katalog).returncode, 0)


if __name__ == "__main__":
    unittest.main()
