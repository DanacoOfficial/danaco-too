# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_signature_vectors.py
# Responsibility:   Implements test_signature_vectors.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Wspólne wektory podpisów ADR-12 (contracts/fixtures/signatures.json) względem funkcji rdzenia `danaco_too.auth`.

Ten sam plik czyta klient webowy (apps/web/tests/vectors.test.ts); Rust i Kotlin dołączą później. Tekst do podpisu,
skrót ciała, kanoniczny JSON potwierdzenia i prawdziwe podpisy Ed25519 muszą być bajt w bajt takie same w każdym języku.
"""

import json
import unittest
from pathlib import Path

try:
    from danaco_too import auth

    MISSING = None
except ImportError as error:  # brak pakietu cryptography
    MISSING = error

VECTORS = json.loads((Path(__file__).resolve().parents[3] / "contracts" / "fixtures" / "signatures.json").read_text(encoding="utf-8"))


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestSignatureVectors(unittest.TestCase):
    def test_vector_file_has_all_kinds(self) -> None:
        for section in ("requests", "challenges", "rotations", "confirmations", "signatures"):
            self.assertTrue(VECTORS[section], f"pusta sekcja {section}")
        self.assertEqual({p["kind"] for p in VECTORS["signatures"]}, {"request", "challenge", "rotation", "confirmation"})

    def test_request_text_and_body_hash(self) -> None:
        for w in VECTORS["requests"]:
            with self.subTest(w["name"]):
                we = w["input"]
                body = we["body"].encode("utf-8")
                text = auth.request_text(we["method"], we["target"], body, we["time"], we["nonce"], we["deviceId"]).decode()
                self.assertEqual(text, w["text"])
                self.assertEqual(text.split("\n")[3], w["bodyHash"])
                self.assertTrue(auth.NONCE_PATTERN.match(we["nonce"]), "nonce poza wzorcem rdzenia")

    def test_ws_challenge_text(self) -> None:
        for w in VECTORS["challenges"]:
            with self.subTest(w["name"]):
                self.assertEqual(auth.challenge_text(w["input"]["nonce"], w["input"]["deviceId"]).decode(), w["text"])

    def test_key_rotation_text(self) -> None:
        for w in VECTORS["rotations"]:
            with self.subTest(w["name"]):
                self.assertEqual(auth.rotation_text(w["input"]["deviceId"], w["input"]["newPublicKey"]).decode(), w["text"])

    def test_confirmation_canon_hash_and_text(self) -> None:
        for w in VECTORS["confirmations"]:
            with self.subTest(w["name"]):
                we = w["input"]
                without = {k: v for k, v in we["body"].items() if k != "confirmation"}
                self.assertEqual(json.dumps(without, sort_keys=True, ensure_ascii=False, separators=(",", ":")), w["canonicalJson"])
                hash_value = auth.confirmation_body_hash(we["body"])
                self.assertEqual(hash_value, w["bodyHash"])
                self.assertEqual(auth.confirmation_text(we["deviceId"], we["action"], hash_value, we["time"]).decode(), w["text"])

    def test_confirmation_field_does_not_change_hash(self) -> None:
        sa = {w["name"]: w for w in VECTORS["confirmations"]}
        self.assertEqual(sa["body-with-polish-characters"]["bodyHash"], sa["confirmation-field-outside-hash"]["bodyHash"])

    def test_ed25519_signatures_pass_core_verification(self) -> None:
        texts = {w["text"] for section in ("requests", "challenges", "rotations", "confirmations") for w in VECTORS[section]}
        for p in VECTORS["signatures"]:
            with self.subTest(p["name"]):
                self.assertIn(p["text"], texts, "podpis dotyczy tekstu spoza wektorów")
                self.assertTrue(auth.verify_signature(p["publicKey"], p["text"].encode("utf-8"), p["signature"]))
                self.assertFalse(auth.verify_signature(p["publicKey"], (p["text"] + "x").encode("utf-8"), p["signature"]), "zmieniony tekst nie może przejść")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
