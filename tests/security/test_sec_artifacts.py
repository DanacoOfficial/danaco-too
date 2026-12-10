# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/test_sec_artifacts.py
# Responsibility:   Implements test_sec_artifacts.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""SEC04 i SEC12: statyczna analiza wytworów klienta pod kątem kluczy, adresów wewnętrznych, sudo i kluczy SSH.

Zakres: źródła klientów w repozytorium (`apps/`, `packages/`) oraz rozpakowane artefakty z `DANACO_TOO_ARTIFACTS`
(katalogi rozdzielone dwukropkiem; APK po `jadx`/`apktool`, instalator NSIS po `7z x`, ZIP rozszerzenia).
Korzeń aplikacji można zmienić zmienną `DANACO_TOO_APPS`. Wartości trafień nie są wypisywane — tylko plik i nazwa wzorca.
Wyjątki: `tests/security/sec_allowed.txt` (globy ścieżek względem korzenia repozytorium).
"""

import fnmatch
import os
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from config import apps_directory, artifact_directories

APPS = apps_directory(ROOT / "apps")
ARTIFACTS = artifact_directories()
TEST_DIRECTORY = Path(__file__).parent
EXTENSIONS = {".kt", ".java", ".rs", ".ts", ".tsx", ".js", ".mjs", ".json", ".xml", ".html", ".toml", ".gradle", ".kts",
                ".properties", ".yaml", ".yml", ".txt", ".md", ".nsi", ".nsh", ".cfg", ".conf", ".smali"}  # fmt: skip
SKIPPED = {"node_modules", "target", "build", ".gradle", ".git", "__pycache__"}
# Nazwy i adresy składane z części, by sam plik testu nie był trafieniem własnych wzorców.
SU = "su" + "do"
PROVIDER_KEY = "sk" + "-ant-"
MODEL_GATE = r"127\.0\.0\.1:" + "18" + "480"
MODEL_GATE_HOST = r"localhost:" + "18" + "480"

PATTERNS_KEYS = {
    "klucz API dostawcy modelu": re.compile(PROVIDER_KEY.encode() + rb"[A-Za-z0-9_\-]{6,}"),
    "nagłówek Bearer z tokenem": re.compile(rb"Bearer\s+[A-Za-z0-9._\-]{16,}"),
    "klucz prywatny PEM": re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "ścieżka sekretów serwera": re.compile(rb"/etc/danaco/(secrets|klucze|haslo)"),
    "adres bramy modelu": re.compile((MODEL_GATE + "|" + MODEL_GATE_HOST).encode()),
    "hasło keystore w kodzie": re.compile(rb"(store|key)Password\s*[=:]\s*[\"'][^\"']{3,}[\"']"),
    "token GitHub": re.compile(rb"gh[pousr]_[A-Za-z0-9]{20,}"),
    "klucz AWS": re.compile(rb"AKIA[0-9A-Z]{16}"),
}
UI_TEXTS = ROOT / "contracts" / "schemas" / "text-pl.json"


def _ui_words_after_su() -> list[bytes]:
    """Funkcja zwraca słowa, które w etykietach interfejsu stoją po słowie „sudo” (na przykład „Hasło sudo jest…” i „sudo bez hasła”).

    Etykiety trafiają do każdej paczki klienta (web, Windows, rozszerzenie, APK), więc wzorzec polecenia pomija tylko te
    połączenia; polecenie w rodzaju „sudo systemctl” jest nadal wykrywane w źródłach i artefaktach.
    """
    if not UI_TEXTS.exists():
        return []
    words = set(re.findall(SU + r"\s+([^\W\d_]+)", UI_TEXTS.read_text(encoding="utf-8")))
    return sorted(w.encode() for w in words if w.isascii())


UI_WORDS_AFTER_SU = _ui_words_after_su()
_UI_EXCLUSION = rb"(?!(?:" + b"|".join(UI_WORDS_AFTER_SU) + rb")\b)" if UI_WORDS_AFTER_SU else b""
PATTERNS_PRIVILEGE = {
    "klucz SSH (nazwa pliku)": re.compile(rb"id_(ed25519|rsa|ecdsa)"),
    "klucz publiczny SSH": re.compile(rb"ssh-(rsa|ed25519|dss) AAAA"),
    "polecenie z podwyższeniem uprawnień": re.compile(rb"\b" + SU.encode() + rb"\s+" + _UI_EXCLUSION + rb"-?[a-z]"),
    "polecenie zdalne": re.compile(rb"\b(ssh|scp)\s+-[a-zA-Z]\s+\S+"),
}


def _allowed() -> list[tuple[str, str | None]]:
    """Funkcja zwraca wyjątki (glob, nazwa wzorca); wpis bez „ :: nazwa” obejmuje wszystkie wzorce."""
    file = TEST_DIRECTORY / "sec_allowed.txt"
    if not file.exists():
        return []
    entries = []
    for line in file.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        glob, _, name = line.partition(" :: ")
        entries.append((glob.strip(), name.strip() or None))
    return entries


def files_to_scan(roots: list[Path]) -> list[Path]:
    result: list[Path] = []
    for root in roots:
        if not root.exists():
            continue
        artifact = root in ARTIFACTS
        for directory, subdirectories, files in os.walk(root):
            subdirectories[:] = [d for d in subdirectories if d not in SKIPPED]
            for name in files:
                path = Path(directory) / name
                if artifact or path.suffix.lower() in EXTENSIONS:
                    result.append(path)
    return result


def scan(patterns: dict[str, re.Pattern[bytes]], roots: list[Path]) -> list[str]:
    """Lista „plik: wzorzec” (bez wartości trafień); pomija wpisy z sec_allowed.txt."""
    allowed = _allowed()
    hits = []
    for file in files_to_scan(roots):
        relative = str(file.relative_to(ROOT)) if file.is_relative_to(ROOT) else str(file)
        exempt = {name for glob, name in allowed if fnmatch.fnmatch(relative, glob)}
        if None in exempt:
            continue
        try:
            content = file.read_bytes()
        except OSError:
            continue
        hits.extend(f"{relative}: {name}" for name, pattern in patterns.items() if name not in exempt and pattern.search(content))
    return hits


CLIENT_SOURCES = [APPS, ROOT / "packages" / "typescript", ROOT / "packages" / "kotlin"]


class TestKeysDoNotLeaveServer(unittest.TestCase):
    def test_client_sources_without_keys_and_internal_addresses(self) -> None:
        self.assertEqual(scan(PATTERNS_KEYS, CLIENT_SOURCES), [], "trafienia (klucze i adresy wewnętrzne) w źródłach klientów")

    @unittest.skipUnless(ARTIFACTS, "brak DANACO_TOO_ARTIFACTS (rozpakowane APK/NSIS/ZIP) — krok `ladder release`")
    def test_unpacked_artifacts_without_keys_and_internal_addresses(self) -> None:
        self.assertEqual(scan(PATTERNS_KEYS, ARTIFACTS), [], "trafienia (klucze i adresy wewnętrzne) w artefaktach")

    def test_patterns_detect_samples(self) -> None:
        """Test testu: wzorce trafiają w sztuczne próbki (inaczej 0 trafień nic nie znaczy)."""
        samples = {
            "klucz API dostawcy modelu": PROVIDER_KEY.encode() + b"abcdef123456",
            "adres bramy modelu": b"http://127.0.0.1:" + b"18" + b"480/x",
            "klucz prywatny PEM": b"-----BEGIN " + b"PRIVATE KEY-----",
            "hasło keystore w kodzie": b'storePassword = "abc123"',
            "ścieżka sekretów serwera": b"/etc/danaco/secrets/x",
            "nagłówek Bearer z tokenem": b"Bearer " + b"a" * 30,
        }
        for name, sample in samples.items():
            with self.subTest(pattern=name):
                self.assertTrue(PATTERNS_KEYS[name].search(sample))


class TestClientWithoutPrivilegeEscalationAndSshKeys(unittest.TestCase):
    def test_client_sources_clean(self) -> None:
        self.assertEqual(scan(PATTERNS_PRIVILEGE, [APPS]), [], "trafienia (sudo, klucze SSH) w źródłach klientów")

    @unittest.skipUnless(ARTIFACTS, "brak DANACO_TOO_ARTIFACTS — krok `ladder release`")
    def test_unpacked_artifacts_clean(self) -> None:
        self.assertEqual(scan(PATTERNS_PRIVILEGE, ARTIFACTS), [])

    def test_patterns_detect_samples(self) -> None:
        self.assertTrue(PATTERNS_PRIVILEGE["klucz SSH (nazwa pliku)"].search(b"~/.ssh/id_ed25519"))
        self.assertTrue(PATTERNS_PRIVILEGE["polecenie z podwyższeniem uprawnień"].search((SU + " systemctl restart x").encode()))
        # Etykiety interfejsu nie są poleceniami, a polecenie zaczynające się tak samo jak etykieta nadal jest trafieniem.
        self.assertIn(b"jest", UI_WORDS_AFTER_SU)
        self.assertFalse(PATTERNS_PRIVILEGE["polecenie z podwyższeniem uprawnień"].search(("Hasło " + SU + " jest nieprawidłowe.").encode()))
        self.assertTrue(PATTERNS_PRIVILEGE["polecenie z podwyższeniem uprawnień"].search((SU + " bezpieczny-skrypt").encode()))
        self.assertTrue(PATTERNS_PRIVILEGE["polecenie zdalne"].search(b"ssh -o BatchMode=yes host"))


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
