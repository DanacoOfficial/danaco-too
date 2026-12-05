# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/test_sec_manifests.py
# Responsibility:   Implements test_sec_manifests.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kontrola manifestów klientów: uprawnienia Androida, CSP rozszerzenia (MV3) i CSP Tauri.

Korzeń aplikacji można zmienić zmienną `DANACO_TOO_APPS` (na przykład kopia gałęzi z klientem); rozpakowane artefakty
rozszerzenia wskazuje `DANACO_TOO_ARTIFACTS` (katalogi rozdzielone dwukropkiem). Testy Androida i Tauri pomijają się, gdy
odpowiedniego manifestu nie ma. Manifesty rozszerzenia (apps/extension, Chromium i Firefox) powstają z `buildManifest`
przez `node` (oraz z dist/*/manifest.json, gdy istnieją); bez `node` test się pomija, a przy `DANACO_TOO_LADDER_RELEASE=1` kończy błędem.
Na końcu regresja `tools/secret-scan.sh` dla nazw plików z polskimi znakami (repozytorium tymczasowe).
"""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import ClassVar

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from config import apps_directory, artifact_directories, release_gate

APPS = apps_directory(ROOT / "apps")
ARTIFACTS = artifact_directories()
SKIPPED = {"node_modules", "target", "build", ".gradle", ".git"}


def _android_manifests() -> list[Path]:
    return sorted(p for p in APPS.rglob("AndroidManifest.xml") if not (SKIPPED & set(p.parts)))


@unittest.skipUnless(_android_manifests(), "brak AndroidManifest.xml (klient Android niedostępny)")
class TestAndroidPermissions(unittest.TestCase):
    """Uprawnienia Androida: tylko z listy odbioru; ruch jawny, kopie zapasowe i debugowanie wyłączone."""

    ANDROID = "{http://schemas.android.com/apk/res/android}"
    ALLOWED: ClassVar[set[str]] = {"INTERNET", "ACCESS_NETWORK_STATE", "POST_NOTIFICATIONS", "RECORD_AUDIO", "RECEIVE_SMS", "READ_SMS", "SEND_SMS",
                 "READ_PHONE_STATE", "READ_CALL_LOG", "SYSTEM_ALERT_WINDOW", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE",
                 "FOREGROUND_SERVICE_SPECIAL_USE", "FOREGROUND_SERVICE_DATA_SYNC", "USE_BIOMETRIC", "RECEIVE_BOOT_COMPLETED",
                 "WAKE_LOCK", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "BIND_NOTIFICATION_LISTENER_SERVICE",
                 "BIND_ACCESSIBILITY_SERVICE", "VIBRATE", "READ_CONTACTS", "MODIFY_AUDIO_SETTINGS", "BLUETOOTH_CONNECT",
                 "ACCESS_NOTIFICATION_POLICY", "USE_FULL_SCREEN_INTENT", "SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM",
                 # Decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Głos jest trybem głównym”: panel asystenta włącza ekran przy przytrzymaniu przycisku —
                 # wymaga TURN_SCREEN_ON. CoreConnectionService ma typ remoteMessaging (SMS/połączenia do rdzenia w tle),
                 # co na API 34+ wymaga FOREGROUND_SERVICE_REMOTE_MESSAGING. Oba uprawnienia są ograniczone do tych zastosowań.
                 "TURN_SCREEN_ON", "FOREGROUND_SERVICE_REMOTE_MESSAGING",
                 # ADR-15 (decyzja Danaco Official — pełna autonomia na jego polecenie): model dzwoni wprost (CALL_PHONE)
                 # oraz odbiera i odrzuca połączenia (ANSWER_PHONE_CALLS), wyłącznie na polecenie Danaco Official.
                 "CALL_PHONE", "ANSWER_PHONE_CALLS"}  # fmt: skip
    FORBIDDEN: ClassVar[set[str]] = {"ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "CAMERA", "READ_EXTERNAL_STORAGE",
                "WRITE_EXTERNAL_STORAGE", "MANAGE_EXTERNAL_STORAGE", "REQUEST_INSTALL_PACKAGES", "QUERY_ALL_PACKAGES", "READ_MEDIA_IMAGES",
                "READ_MEDIA_VIDEO", "READ_MEDIA_AUDIO", "WRITE_SETTINGS", "PROCESS_OUTGOING_CALLS", "READ_CALENDAR",
                "WRITE_CALENDAR", "GET_ACCOUNTS", "BODY_SENSORS"}  # fmt: skip

    def _main(self) -> ET.Element:
        main = [p for p in _android_manifests() if "main" in p.parts] or _android_manifests()
        return ET.parse(main[0]).getroot()

    def test_permissions_only_from_acceptance_list(self) -> None:
        requested = {u.get(f"{self.ANDROID}name", "").rsplit(".", 1)[-1] for u in self._main().iter("uses-permission")}
        self.assertEqual(requested & self.FORBIDDEN, set(), "uprawnienia zakazane")
        self.assertEqual(requested - self.ALLOWED - self.FORBIDDEN, set(), "uprawnienia spoza listy dozwolonych (wymaga decyzji)")

    def test_cleartext_traffic_backups_and_debug_disabled(self) -> None:
        app = self._main().find("application")
        self.assertIsNotNone(app)
        self.assertNotEqual(app.get(f"{self.ANDROID}usesCleartextTraffic"), "true")
        self.assertNotEqual(app.get(f"{self.ANDROID}allowBackup"), "true", "allowBackup=true pozwala wyciągnąć dane przez kopię adb")
        self.assertNotEqual(app.get(f"{self.ANDROID}debuggable"), "true")

    # Systemowe punkty wejścia asystenta: system (Android) wywołuje je przez akcje ASSIST/VOICE_COMMAND
    # i RecognitionService, więc muszą być `exported` z intent-filterem i nie mogą być chronione uprawnieniem
    # (żadna aplikacja nie posiada uprawnienia systemu). Treść przychodząca tą drogą jest traktowana jak dane
    # (ochrona przed wstrzyknięciem w AssistantActivity: nie przyjmuje dowolnego EXTRA_TEXT od obcych aplikacji).
    SYSTEM_ENTRIES: ClassVar[set[str]] = {".assistant.AssistantActivity", ".assistant.TooRecognitionService"}

    def test_externally_accessible_components_are_protected(self) -> None:
        app = self._main().find("application")
        for component in list(app):
            if component.tag not in {"activity", "service", "receiver", "provider"}:
                continue
            name = component.get(f"{self.ANDROID}name")
            open_item = component.get(f"{self.ANDROID}exported") == "true" or component.find("intent-filter") is not None
            main_input = any(a.get(f"{self.ANDROID}name") == "android.intent.action.MAIN" for a in component.iter("action"))
            protected_item = component.get(f"{self.ANDROID}permission") is not None
            with self.subTest(component=name):
                if open_item and not main_input and not protected_item and name not in self.SYSTEM_ENTRIES:
                    self.assertEqual(component.get(f"{self.ANDROID}exported"), "false", "komponent dostępny z zewnątrz bez uprawnienia")


EXTENSION = APPS / "extension"
MANIFEST_MJS = EXTENSION / "scripts" / "manifest.mjs"
REQUIRE_NODE = release_gate()


def _extension_manifests() -> dict[str, dict]:
    """Manifesty Chromium i Firefox rozszerzenia (apps/extension): z `buildManifest` (node), a gdy istnieją — także z dist/*/manifest.json."""
    result: dict[str, dict] = {}
    node = shutil.which("node")
    if node and MANIFEST_MJS.exists():
        version = json.loads((ROOT / "contracts" / "schemas" / "version.json").read_text(encoding="utf-8"))["version"]
        code = (
            f"import {{ buildManifest }} from {json.dumps(MANIFEST_MJS.as_uri())};\n"
            f"const v = {json.dumps(version)};\n"
            "console.log(JSON.stringify({ chromium: buildManifest('chromium', { version: v }), firefox: buildManifest('firefox', { version: v }) }));\n"
        )
        run = subprocess.run([node, "--input-type=module", "-e", code], capture_output=True, text=True, timeout=60, check=False)
        if run.returncode != 0:
            raise RuntimeError(f"buildManifest nie działa: {run.stderr.strip()}")
        for target, manifest in json.loads(run.stdout).items():
            result[f"{target} (buildManifest)"] = manifest
    for target in ("chromium", "firefox"):
        file = EXTENSION / "dist" / target / "manifest.json"
        if file.exists():
            result[f"{target} (dist)"] = json.loads(file.read_text(encoding="utf-8"))
    for directory in ARTIFACTS:
        if (directory / "manifest.json").exists():
            result[f"artefakt {directory.name}"] = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    return result


def _directives(csp: str) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    for directive in csp.split(";"):
        parts = directive.split()
        if parts:
            result[parts[0]] = parts[1:]
    return result


class TestExtensionCsp(unittest.TestCase):
    """Testy sprawdzają CSP i uprawnienia rozszerzenia (decyzja „Rozszerzenie przeglądarki (Manifest V3)”): manifesty Chromium i Firefox z apps/extension.

    Bez `node` testy pomijają się; przy `DANACO_TOO_LADDER_RELEASE=1` (kontrola wydania) brak `node` jest błędem.
    """

    manifests: ClassVar[dict[str, dict]] = {}

    @classmethod
    def setUpClass(cls) -> None:
        if not shutil.which("node"):
            if REQUIRE_NODE:
                raise AssertionError("DANACO_TOO_LADDER_RELEASE=1: brak `node` — nie można zbudować manifestów rozszerzenia")
            raise unittest.SkipTest("brak `node` — manifesty rozszerzenia nie zostały sprawdzone")
        if not MANIFEST_MJS.exists():
            raise AssertionError(f"brak {MANIFEST_MJS.relative_to(ROOT)}")
        cls.manifests = _extension_manifests()
        if not cls.manifests:
            raise AssertionError("nie udało się odczytać żadnego manifestu rozszerzenia")

    def test_manifest_v3_and_csp_without_unsafe(self) -> None:
        for name, manifest in self.manifests.items():
            with self.subTest(manifest=name):
                self.assertEqual(manifest.get("manifest_version"), 3)
                csp = (manifest.get("content_security_policy") or {}).get("extension_pages", "")
                self.assertTrue(csp, "brak content_security_policy.extension_pages")
                directives = _directives(csp)
                for forbidden in ("'unsafe-eval'", "'unsafe-inline'"):
                    self.assertNotIn(forbidden, directives.get("script-src", []), f"script-src zawiera {forbidden}")
                self.assertEqual(directives.get("script-src"), ["'self'"])
                self.assertEqual(directives.get("object-src"), ["'none'"])
                self.assertIn("data:", directives.get("img-src", []), "decyzja „Rozszerzenie przeglądarki (Manifest V3)”: obrazy data: są dopuszczone w img-src")
                for directive, sources in directives.items():
                    if directive != "img-src":
                        self.assertNotIn("data:", sources, f"data: poza img-src ({directive})")
                    self.assertNotIn("*", sources, f"{directive}: źródło-wieloznacznik")
                    self.assertNotIn("'unsafe-eval'", sources, f"{directive}: unsafe-eval")
                # Połączenia są dozwolone tylko do 'self' i adresu rdzenia po TLS (https/wss); jawne http:/ws: tylko w buildzie E2E (dist-e2e, nie wydawanym).
                connections = " ".join(directives.get("connect-src", []))
                self.assertNotRegex(connections, r"(?<![a-z])(http|ws):", "connect-src dopuszcza ruch jawny")

    def test_host_permissions(self) -> None:
        # Decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Poziom urządzeń”: rozszerzenie ma poziom full i maksymalne uprawnienia — <all_urls>, stały skrypt treści
        # i `tabs` są świadomie dopuszczone (model wykonuje polecenia Danaco Official na dowolnej stronie).
        # Nadal zakazane pozostają uprawnienia spoza tej potrzeby oraz przyjmowanie wiadomości ze stron.
        for name, manifest in self.manifests.items():
            with self.subTest(manifest=name):
                for forbidden in ("debugger", "management", "proxy", "webRequestBlocking", "cookies", "history"):
                    self.assertNotIn(forbidden, manifest.get("permissions", []))
                self.assertNotIn("externally_connectable", manifest, "rozszerzenie nie powinno przyjmować wiadomości ze stron")


def _tauri_configs() -> list[Path]:
    return sorted(p for p in (APPS / "windows").rglob("tauri.conf.json") if not (SKIPPED & set(p.parts)))


@unittest.skipUnless(_tauri_configs(), "brak tauri.conf.json (klient Windows niedostępny)")
class TestCspTauri(unittest.TestCase):
    def test_csp_and_window_permissions(self) -> None:
        path = _tauri_configs()[0]
        configuration = json.loads(path.read_text(encoding="utf-8"))
        security = (configuration.get("app") or configuration.get("tauri") or {}).get("security", {})
        csp = security.get("csp")
        csp = json.dumps(csp) if isinstance(csp, dict) else (csp or "")
        self.assertTrue(csp, "brak CSP w konfiguracji Tauri (csp: null wyłącza ochronę)")
        # Rozbij na dyrektywy: 'unsafe-inline' dla style-src jest dopuszczone (koncesja na style natywne Tauri,
        # nie daje wykonania skryptu); dla script-src pozostaje zakazane. unsafe-eval, ruch jawny i wildcard
        # zakazane wszędzie.
        directives = {d.split()[0]: d for d in csp.split(";") if d.strip()}
        script = directives.get("script-src", "")
        for forbidden in ("unsafe-eval", "unsafe-inline"):
            self.assertNotIn(forbidden, script, f"script-src dopuszcza {forbidden}")
        # Http://ipc.localhost to standardowy kanał IPC Tauri 2 (nie sieć) — dopuszczony; inny ruch jawny zakazany.
        csp_without_ipc = csp.replace("http://ipc.localhost", "")
        for forbidden in ("unsafe-eval", "http://", " *"):
            self.assertNotIn(forbidden, csp_without_ipc)
        self.assertFalse(security.get("dangerousDisableAssetCspModification"))
        for file in path.parent.rglob("capabilities/*.json"):
            data = json.loads(file.read_text(encoding="utf-8"))
            text = json.dumps(data)
            for forbidden in ("shell:allow-execute", "shell:allow-spawn", "fs:allow-write", "fs:scope"):
                self.assertNotIn(forbidden, text, f"{file.name}: szerokie uprawnienie {forbidden}")
            # Http:default jest dopuszczone wyłącznie z zawężeniem `allow` do adresu rdzenia (decyzja „Windows: Tauri 2, aktualizacje, program przy kursorze”: HTTP rdzenia
            # wykonuje Rust, nie webview). Bez listy `allow` oznacza dostęp do dowolnego hosta i jest zakazane.
            for permission in data.get("permissions", []):
                if isinstance(permission, dict) and permission.get("identifier") == "http:default":
                    self.assertTrue(permission.get("allow"), f"{file.name}: http:default bez zawężenia allow")
                else:
                    self.assertNotEqual(permission, "http:default", f"{file.name}: http:default bez zawężenia allow")


@unittest.skipUnless(shutil.which("git") and shutil.which("bash"), "brak git albo bash")
class TestSecretScanFileNames(unittest.TestCase):
    """Regresja ustalenia „Skan sekretów pomija nazwy spoza ASCII”: `tools/secret-scan.sh` widzi pliki o nazwach z polskimi znakami (bez cytowania ścieżek przez git)."""

    def _repository(self, directory: Path) -> None:
        (directory / "tools").mkdir()
        for name in ("secret-scan.sh", "secret-patterns.txt"):
            shutil.copy(ROOT / "tools" / name, directory / "tools" / name)
        subprocess.run(["git", "init", "-q"], cwd=directory, check=True)

    def _scan(self, directory: Path) -> subprocess.CompletedProcess[str]:
        return subprocess.run(["bash", "tools/secret-scan.sh"], cwd=directory, capture_output=True, text=True, check=False)

    def test_private_key_in_file_with_polish_chars_gives_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            self._repository(directory)
            (directory / "dostępy-żółć.txt").write_text("-----BEG" + "IN OPENSSH PRIV" + "ATE KEY-----\nAAAA\n", encoding="utf-8")
            subprocess.run(["git", "add", "-A"], cwd=directory, check=True)
            result = self._scan(directory)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("dostępy-żółć.txt", result.stderr)
            self.assertNotIn("AAAA", result.stdout + result.stderr, "skan nie może wypisywać wartości")

    def test_clean_file_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            self._repository(directory)
            (directory / "żółć.txt").write_text("zwykły tekst\n", encoding="utf-8")
            subprocess.run(["git", "add", "-A"], cwd=directory, check=True)
            self.assertEqual(self._scan(directory).returncode, 0)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
