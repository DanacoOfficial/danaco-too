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
        for sekcja in ("requests", "challenges", "rotations", "confirmations", "signatures"):
            self.assertTrue(WEKTORY[sekcja], f"pusta sekcja {sekcja}")
        self.assertEqual({p["kind"] for p in WEKTORY["signatures"]}, {"request", "challenge", "rotation", "confirmation"})

    def test_tekst_zadania_i_skrot_ciala(self) -> None:
        for w in WEKTORY["requests"]:
            with self.subTest(w["name"]):
                we = w["input"]
                cialo = we["body"].encode("utf-8")
                tekst = auth.tekst_zadania(we["method"], we["target"], cialo, we["time"], we["nonce"], we["deviceId"]).decode()
                self.assertEqual(tekst, w["text"])
                self.assertEqual(tekst.split("\n")[3], w["bodyHash"])
                self.assertTrue(auth.WZORZEC_NONCE.match(we["nonce"]), "nonce poza wzorcem rdzenia")

    def test_tekst_wyzwania_ws(self) -> None:
        for w in WEKTORY["challenges"]:
            with self.subTest(w["name"]):
                self.assertEqual(auth.tekst_wyzwania(w["input"]["nonce"], w["input"]["deviceId"]).decode(), w["text"])

    def test_tekst_rotacji_klucza(self) -> None:
        for w in WEKTORY["rotations"]:
            with self.subTest(w["name"]):
                self.assertEqual(auth.tekst_rotacji(w["input"]["deviceId"], w["input"]["newPublicKey"]).decode(), w["text"])

    def test_potwierdzenie_kanon_skrot_i_tekst(self) -> None:
        for w in WEKTORY["confirmations"]:
            with self.subTest(w["name"]):
                we = w["input"]
                bez = {k: v for k, v in we["body"].items() if k != "confirmation"}
                self.assertEqual(json.dumps(bez, sort_keys=True, ensure_ascii=False, separators=(",", ":")), w["canonicalJson"])
                skrot = auth.skrot_ciala_potwierdzenia(we["body"])
                self.assertEqual(skrot, w["bodyHash"])
                self.assertEqual(auth.tekst_potwierdzenia(we["deviceId"], we["action"], skrot, we["time"]).decode(), w["text"])

    def test_pole_confirmation_nie_zmienia_skrotu(self) -> None:
        sa = {w["name"]: w for w in WEKTORY["confirmations"]}
        self.assertEqual(sa["body-with-polish-characters"]["bodyHash"], sa["confirmation-field-outside-hash"]["bodyHash"])

    def test_podpisy_ed25519_przechodza_weryfikacje_rdzenia(self) -> None:
        teksty = {w["text"] for sekcja in ("requests", "challenges", "rotations", "confirmations") for w in WEKTORY[sekcja]}
        for p in WEKTORY["signatures"]:
            with self.subTest(p["name"]):
                self.assertIn(p["text"], teksty, "podpis dotyczy tekstu spoza wektorów")
                self.assertTrue(auth.sprawdz_podpis(p["publicKey"], p["text"].encode("utf-8"), p["signature"]))
                self.assertFalse(auth.sprawdz_podpis(p["publicKey"], (p["text"] + "x").encode("utf-8"), p["signature"]), "zmieniony tekst nie może przejść")


if __name__ == "__main__":
    unittest.main()
