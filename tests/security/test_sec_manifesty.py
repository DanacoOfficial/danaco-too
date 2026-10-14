"""Kontrola manifestów klientów: uprawnienia Androida, CSP rozszerzenia (MV3) i CSP Tauri.

Korzeń aplikacji można zmienić zmienną `DANACO_TOO_APPS` (np. kopia gałęzi z klientem); rozpakowane artefakty
rozszerzenia wskazuje `DANACO_TOO_ARTEFAKTY` (katalogi rozdzielone dwukropkiem). Testy pomijają się, gdy odpowiedniego
manifestu jeszcze nie ma — włączają się po scaleniu faz C2–C4.
"""

import json
import os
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


@unittest.skipUnless(_manifesty_android(), "brak AndroidManifest.xml (faza C2 nie jest scalona)")
class TestAndroidUprawnienia(unittest.TestCase):
    """Uprawnienia Androida: tylko z listy odbioru (PC3 §T4.2); ruch jawny, kopie zapasowe i debugowanie wyłączone."""

    ANDROID = "{http://schemas.android.com/apk/res/android}"
    DOZWOLONE: ClassVar[set[str]] = {"INTERNET", "ACCESS_NETWORK_STATE", "POST_NOTIFICATIONS", "RECORD_AUDIO", "RECEIVE_SMS", "READ_SMS", "SEND_SMS",
                 "READ_PHONE_STATE", "READ_CALL_LOG", "SYSTEM_ALERT_WINDOW", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE",
                 "FOREGROUND_SERVICE_SPECIAL_USE", "FOREGROUND_SERVICE_DATA_SYNC", "USE_BIOMETRIC", "RECEIVE_BOOT_COMPLETED",
                 "WAKE_LOCK", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "BIND_NOTIFICATION_LISTENER_SERVICE",
                 "BIND_ACCESSIBILITY_SERVICE", "VIBRATE", "READ_CONTACTS", "MODIFY_AUDIO_SETTINGS", "BLUETOOTH_CONNECT",
                 "ACCESS_NOTIFICATION_POLICY", "USE_FULL_SCREEN_INTENT", "SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM"}  # fmt: skip
    ZAKAZANE: ClassVar[set[str]] = {"ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "CAMERA", "READ_EXTERNAL_STORAGE",
                "WRITE_EXTERNAL_STORAGE", "MANAGE_EXTERNAL_STORAGE", "REQUEST_INSTALL_PACKAGES", "QUERY_ALL_PACKAGES", "READ_MEDIA_IMAGES",
                "READ_MEDIA_VIDEO", "READ_MEDIA_AUDIO", "WRITE_SETTINGS", "CALL_PHONE", "PROCESS_OUTGOING_CALLS", "READ_CALENDAR",
                "WRITE_CALENDAR", "GET_ACCOUNTS", "BODY_SENSORS"}  # fmt: skip

    def _glowny(self) -> ET.Element:
        glowne = [p for p in _manifesty_android() if "main" in p.parts] or _manifesty_android()
        return ET.parse(glowne[0]).getroot()

    def test_uprawnienia_tylko_z_listy_odbioru(self) -> None:
        zadane = {u.get(f"{self.ANDROID}name", "").rsplit(".", 1)[-1] for u in self._glowny().iter("uses-permission")}
        self.assertEqual(zadane & self.ZAKAZANE, set(), "uprawnienia zakazane")
        self.assertEqual(zadane - self.DOZWOLONE - self.ZAKAZANE, set(), "uprawnienia spoza listy T4.2 (wymaga decyzji)")

    def test_ruch_jawny_kopie_i_debug_wylaczone(self) -> None:
        aplikacja = self._glowny().find("application")
        self.assertIsNotNone(aplikacja)
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}usesCleartextTraffic"), "true")
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}allowBackup"), "true", "allowBackup=true pozwala wyciągnąć dane przez kopię adb")
        self.assertNotEqual(aplikacja.get(f"{self.ANDROID}debuggable"), "true")

    def test_komponenty_dostepne_z_zewnatrz_sa_chronione(self) -> None:
        aplikacja = self._glowny().find("application")
        for komponent in list(aplikacja):
            if komponent.tag not in {"activity", "service", "receiver", "provider"}:
                continue
            otwarty = komponent.get(f"{self.ANDROID}exported") == "true" or komponent.find("intent-filter") is not None
            glowne_wejscie = any(a.get(f"{self.ANDROID}name") == "android.intent.action.MAIN" for a in komponent.iter("action"))
            chroniony = komponent.get(f"{self.ANDROID}permission") is not None
            with self.subTest(komponent=komponent.get(f"{self.ANDROID}name")):
                if otwarty and not glowne_wejscie and not chroniony:
                    self.assertEqual(komponent.get(f"{self.ANDROID}exported"), "false", "komponent dostępny z zewnątrz bez uprawnienia")


def _manifesty_rozszerzenia() -> list[Path]:
    wynik = [p for p in (APPS / "browser-extension").rglob("manifest.json") if not (POMIJANE & set(p.parts))]
    wynik += [p / "manifest.json" for p in ARTEFAKTY if (p / "manifest.json").exists()]
    return wynik


@unittest.skipUnless(_manifesty_rozszerzenia(), "brak manifest.json rozszerzenia (faza C4 nie jest scalona)")
class TestCspRozszerzenia(unittest.TestCase):
    def _manifest(self) -> dict:
        return json.loads(_manifesty_rozszerzenia()[0].read_text(encoding="utf-8"))

    def test_manifest_v3_i_csp_bez_unsafe(self) -> None:
        manifest = self._manifest()
        self.assertEqual(manifest.get("manifest_version"), 3)
        csp = (manifest.get("content_security_policy") or {}).get("extension_pages", "")
        self.assertTrue(csp, "brak content_security_policy.extension_pages")
        for zakazane in ("unsafe-eval", "unsafe-inline", "http:", "ws:", " *", "data:"):
            self.assertNotIn(zakazane, csp, f"CSP zawiera {zakazane!r}")
        self.assertIn("script-src 'self'", csp)
        self.assertIn("object-src 'self'", csp)

    def test_uprawnienia_hostow_sa_waskie(self) -> None:
        manifest = self._manifest()
        szerokie = {"<all_urls>", "*://*/*", "http://*/*", "https://*/*"}
        self.assertEqual(szerokie & set(manifest.get("host_permissions", [])), set(), "szerokie host_permissions")
        self.assertEqual(szerokie & set(manifest.get("permissions", [])), set())
        for zakazane in ("debugger", "nativeMessaging", "management", "proxy", "webRequestBlocking", "cookies", "history"):
            self.assertNotIn(zakazane, manifest.get("permissions", []))
        for zasob in manifest.get("web_accessible_resources", []):
            self.assertNotIn("<all_urls>", zasob.get("matches", []))
        self.assertNotIn("externally_connectable", manifest, "rozszerzenie nie powinno przyjmować wiadomości ze stron")

    def test_host_wyszukiwarki_jest_uprawnieniem_opcjonalnym(self) -> None:
        self.assertTrue(self._manifest().get("optional_host_permissions"), "domena wyszukiwarki wymaga zgody (T4.3 krok 7)")


def _konfiguracje_tauri() -> list[Path]:
    return sorted(p for p in (APPS / "windows").rglob("tauri.conf.json") if not (POMIJANE & set(p.parts)))


@unittest.skipUnless(_konfiguracje_tauri(), "brak tauri.conf.json (faza C3 nie jest scalona)")
class TestCspTauri(unittest.TestCase):
    def test_csp_i_uprawnienia_okna(self) -> None:
        sciezka = _konfiguracje_tauri()[0]
        konfiguracja = json.loads(sciezka.read_text(encoding="utf-8"))
        bezpieczenstwo = (konfiguracja.get("app") or konfiguracja.get("tauri") or {}).get("security", {})
        csp = bezpieczenstwo.get("csp")
        csp = json.dumps(csp) if isinstance(csp, dict) else (csp or "")
        self.assertTrue(csp, "brak CSP w konfiguracji Tauri (csp: null wyłącza ochronę)")
        for zakazane in ("unsafe-eval", "unsafe-inline", "http://", " *"):
            self.assertNotIn(zakazane, csp)
        self.assertFalse(bezpieczenstwo.get("dangerousDisableAssetCspModification"))
        for plik in sciezka.parent.rglob("capabilities/*.json"):
            tekst = plik.read_text(encoding="utf-8")
            for zakazane in ("shell:allow-execute", "shell:allow-spawn", "fs:allow-write", "fs:scope", "http:default"):
                self.assertNotIn(zakazane, tekst, f"{plik.name}: szerokie uprawnienie {zakazane}")


if __name__ == "__main__":
    unittest.main()
