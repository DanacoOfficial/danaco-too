# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wspólne wektory podpisów ADR-12 (contracts/fixtures/signatures.json) względem funkcji rdzenia `danaco_too.auth`.

Ten sam plik czyta klient webowy (apps/web/tests/vectors.test.ts); Rust i Kotlin dołączą później. Tekst do podpisu,
skrót ciała, kanoniczny JSON potwierdzenia i prawdziwe podpisy Ed25519 muszą być bajt w bajt takie same w każdym języku.
"""

import json
import unittest
from pathlib import Path

try:
    from danaco_too import auth

    BRAK = None
except ImportError as blad:  # brak pakietu cryptography
    BRAK = blad

WEKTORY = json.loads((Path(__file__).resolve().parents[3] / "contracts" / "fixtures" / "signatures.json").read_text(encoding="utf-8"))


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestWektoryPodpisow(unittest.TestCase):
    def test_plik_wektorow_ma_wszystkie_rodzaje(self) -> None:
        for sekcja in ("zadania", "wyzwania", "rotacje", "potwierdzenia", "podpisy"):
            self.assertTrue(WEKTORY[sekcja], f"pusta sekcja {sekcja}")
        self.assertEqual({p["rodzaj"] for p in WEKTORY["podpisy"]}, {"zadanie", "wyzwanie", "rotacja", "potwierdzenie"})

    def test_tekst_zadania_i_skrot_ciala(self) -> None:
        for w in WEKTORY["zadania"]:
            with self.subTest(w["nazwa"]):
                we = w["wejscie"]
                cialo = we["cialo"].encode("utf-8")
                tekst = auth.tekst_zadania(we["metoda"], we["cel"], cialo, we["czas"], we["nonce"], we["deviceId"]).decode()
                self.assertEqual(tekst, w["tekst"])
                self.assertEqual(tekst.split("\n")[3], w["skrotCiala"])
                self.assertTrue(auth.WZORZEC_NONCE.match(we["nonce"]), "nonce poza wzorcem rdzenia")

    def test_tekst_wyzwania_ws(self) -> None:
        for w in WEKTORY["wyzwania"]:
            with self.subTest(w["nazwa"]):
                self.assertEqual(auth.tekst_wyzwania(w["wejscie"]["nonce"], w["wejscie"]["deviceId"]).decode(), w["tekst"])

    def test_tekst_rotacji_klucza(self) -> None:
        for w in WEKTORY["rotacje"]:
            with self.subTest(w["nazwa"]):
                self.assertEqual(auth.tekst_rotacji(w["wejscie"]["deviceId"], w["wejscie"]["nowyKlucz"]).decode(), w["tekst"])

    def test_potwierdzenie_kanon_skrot_i_tekst(self) -> None:
        for w in WEKTORY["potwierdzenia"]:
            with self.subTest(w["nazwa"]):
                we = w["wejscie"]
                bez = {k: v for k, v in we["cialo"].items() if k != "confirmation"}
                self.assertEqual(json.dumps(bez, sort_keys=True, ensure_ascii=False, separators=(",", ":")), w["kanonicznyJson"])
                skrot = auth.skrot_ciala_potwierdzenia(we["cialo"])
                self.assertEqual(skrot, w["skrotCiala"])
                self.assertEqual(auth.tekst_potwierdzenia(we["deviceId"], we["akcja"], skrot, we["czas"]).decode(), w["tekst"])

    def test_pole_confirmation_nie_zmienia_skrotu(self) -> None:
        sa = {w["nazwa"]: w for w in WEKTORY["potwierdzenia"]}
        self.assertEqual(sa["cialo-z-polskimi-znakami"]["skrotCiala"], sa["pole-confirmation-poza-skrotem"]["skrotCiala"])

    def test_podpisy_ed25519_przechodza_weryfikacje_rdzenia(self) -> None:
        teksty = {w["tekst"] for sekcja in ("zadania", "wyzwania", "rotacje", "potwierdzenia") for w in WEKTORY[sekcja]}
        for p in WEKTORY["podpisy"]:
            with self.subTest(p["nazwa"]):
                self.assertIn(p["tekst"], teksty, "podpis dotyczy tekstu spoza wektorów")
                self.assertTrue(auth.sprawdz_podpis(p["kluczPubliczny"], p["tekst"].encode("utf-8"), p["podpis"]))
                self.assertFalse(auth.sprawdz_podpis(p["kluczPubliczny"], (p["tekst"] + "x").encode("utf-8"), p["podpis"]), "zmieniony tekst nie może przejść")


if __name__ == "__main__":
    unittest.main()
