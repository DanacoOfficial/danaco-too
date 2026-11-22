# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""SEC04 i SEC12: statyczna analiza wytworów klienta pod kątem kluczy, adresów wewnętrznych, sudo i kluczy SSH.

Zakres: źródła klientów w repozytorium (`apps/`, `packages/`) oraz rozpakowane artefakty z `DANACO_TOO_ARTEFAKTY`
(katalogi rozdzielone dwukropkiem; APK po `jadx`/`apktool`, instalator NSIS po `7z x`, ZIP rozszerzenia).
Korzeń aplikacji można zmienić zmienną `DANACO_TOO_APPS`. Wartości trafień nie są wypisywane — tylko plik i nazwa wzorca.
Wyjątki: `tests/security/sec_dozwolone.txt` (globy ścieżek względem korzenia repozytorium).
"""

import fnmatch
import os
import re
import unittest
from pathlib import Path

KORZEN = Path(__file__).resolve().parents[2]
APPS = Path(os.environ.get("DANACO_TOO_APPS", KORZEN / "apps"))
ARTEFAKTY = [Path(p) for p in os.environ.get("DANACO_TOO_ARTEFAKTY", "").split(":") if p]
KATALOG_TESTU = Path(__file__).parent
ROZSZERZENIA = {".kt", ".java", ".rs", ".ts", ".tsx", ".js", ".mjs", ".json", ".xml", ".html", ".toml", ".gradle", ".kts",
                ".properties", ".yaml", ".yml", ".txt", ".md", ".nsi", ".nsh", ".cfg", ".conf", ".smali"}  # fmt: skip
POMIJANE = {"node_modules", "target", "build", ".gradle", ".git", "__pycache__"}
# Nazwy i adresy składane z części, by sam plik testu nie był trafieniem własnych wzorców.
SU = "su" + "do"
KLUCZ_DOSTAWCY = "sk" + "-ant-"
BRAMA_MODELU = r"127\.0\.0\.1:" + "18" + "480"
BRAMA_MODELU_HOST = r"localhost:" + "18" + "480"

WZORCE_SEC04 = {
    "klucz API dostawcy modelu": re.compile(KLUCZ_DOSTAWCY.encode() + rb"[A-Za-z0-9_\-]{6,}"),
    "nagłówek Bearer z tokenem": re.compile(rb"Bearer\s+[A-Za-z0-9._\-]{16,}"),
    "klucz prywatny PEM": re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "ścieżka sekretów serwera": re.compile(rb"/etc/danaco/(secrets|klucze|haslo)"),
    "adres bramy modelu": re.compile((BRAMA_MODELU + "|" + BRAMA_MODELU_HOST).encode()),
    "hasło keystore w kodzie": re.compile(rb"(store|key)Password\s*[=:]\s*[\"'][^\"']{3,}[\"']"),
    "token GitHub": re.compile(rb"gh[pousr]_[A-Za-z0-9]{20,}"),
    "klucz AWS": re.compile(rb"AKIA[0-9A-Z]{16}"),
}
WZORCE_SEC12 = {
    "klucz SSH (nazwa pliku)": re.compile(rb"id_(ed25519|rsa|ecdsa)"),
    "klucz publiczny SSH": re.compile(rb"ssh-(rsa|ed25519|dss) AAAA"),
    "polecenie z podwyższeniem uprawnień": re.compile(rb"\b" + SU.encode() + rb"\s+-?[a-z]"),
    "polecenie zdalne": re.compile(rb"\b(ssh|scp)\s+-[a-zA-Z]\s+\S+"),
}


def _dozwolone() -> list[str]:
    plik = KATALOG_TESTU / "sec_dozwolone.txt"
    if not plik.exists():
        return []
    return [w.strip() for w in plik.read_text(encoding="utf-8").splitlines() if w.strip() and not w.startswith("#")]


def pliki_do_skanu(korzenie: list[Path]) -> list[Path]:
    wynik: list[Path] = []
    for korzen in korzenie:
        if not korzen.exists():
            continue
        artefakt = korzen in ARTEFAKTY
        for katalog, podkatalogi, pliki in os.walk(korzen):
            podkatalogi[:] = [d for d in podkatalogi if d not in POMIJANE]
            for nazwa in pliki:
                sciezka = Path(katalog) / nazwa
                if artefakt or sciezka.suffix.lower() in ROZSZERZENIA:
                    wynik.append(sciezka)
    return wynik


def skanuj(wzorce: dict[str, re.Pattern[bytes]], korzenie: list[Path]) -> list[str]:
    """Lista „plik: wzorzec” (bez wartości trafień); pomija wpisy z sec_dozwolone.txt."""
    dozwolone = _dozwolone()
    trafienia = []
    for plik in pliki_do_skanu(korzenie):
        wzgledna = str(plik.relative_to(KORZEN)) if plik.is_relative_to(KORZEN) else str(plik)
        if any(fnmatch.fnmatch(wzgledna, wzor) for wzor in dozwolone):
            continue
        try:
            tresc = plik.read_bytes()
        except OSError:
            continue
        trafienia.extend(f"{wzgledna}: {nazwa}" for nazwa, wzorzec in wzorce.items() if wzorzec.search(tresc))
    return trafienia


ZRODLA_KLIENTOW = [APPS, KORZEN / "packages" / "typescript", KORZEN / "packages" / "kotlin"]


class TestSec04KluczeNieOpuszczajaSerwera(unittest.TestCase):
    def test_zrodla_klientow_bez_kluczy_i_adresow_wewnetrznych(self) -> None:
        self.assertEqual(skanuj(WZORCE_SEC04, ZRODLA_KLIENTOW), [], "trafienia (klucze i adresy wewnętrzne) w źródłach klientów")

    @unittest.skipUnless(ARTEFAKTY, "brak DANACO_TOO_ARTEFAKTY (rozpakowane APK/NSIS/ZIP) — krok `ladder release`")
    def test_rozpakowane_artefakty_bez_kluczy_i_adresow_wewnetrznych(self) -> None:
        self.assertEqual(skanuj(WZORCE_SEC04, ARTEFAKTY), [], "trafienia (klucze i adresy wewnętrzne) w artefaktach")

    def test_wzorce_wykrywaja_probki(self) -> None:
        """Test testu: wzorce trafiają w sztuczne próbki (inaczej 0 trafień nic nie znaczy)."""
        probki = {
            "klucz API dostawcy modelu": KLUCZ_DOSTAWCY.encode() + b"abcdef123456",
            "adres bramy modelu": b"http://127.0.0.1:" + b"18" + b"480/x",
            "klucz prywatny PEM": b"-----BEGIN " + b"PRIVATE KEY-----",
            "hasło keystore w kodzie": b'storePassword = "abc123"',
            "ścieżka sekretów serwera": b"/etc/danaco/secrets/x",
            "nagłówek Bearer z tokenem": b"Bearer " + b"a" * 30,
        }
        for nazwa, probka in probki.items():
            with self.subTest(wzorzec=nazwa):
                self.assertTrue(WZORCE_SEC04[nazwa].search(probka))


class TestSec12KlientBezPodwyzszaniaUprawnienIKluczySsh(unittest.TestCase):
    def test_zrodla_klientow_czyste(self) -> None:
        self.assertEqual(skanuj(WZORCE_SEC12, [APPS]), [], "trafienia (sudo, klucze SSH) w źródłach klientów")

    @unittest.skipUnless(ARTEFAKTY, "brak DANACO_TOO_ARTEFAKTY — krok `ladder release`")
    def test_rozpakowane_artefakty_czyste(self) -> None:
        self.assertEqual(skanuj(WZORCE_SEC12, ARTEFAKTY), [])

    def test_wzorce_wykrywaja_probki(self) -> None:
        self.assertTrue(WZORCE_SEC12["klucz SSH (nazwa pliku)"].search(b"~/.ssh/id_ed25519"))
        self.assertTrue(WZORCE_SEC12["polecenie z podwyższeniem uprawnień"].search((SU + " systemctl restart x").encode()))
        self.assertTrue(WZORCE_SEC12["polecenie zdalne"].search(b"ssh -o BatchMode=yes host"))


if __name__ == "__main__":
    unittest.main()
