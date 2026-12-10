# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_auth.py
# Responsibility:   Implements test_auth.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy uwierzytelnienia urządzeń: podpisy Ed25519, kanoniczny tekst żądania, kody rejestracji, ogranicznik."""

import base64
import time
import unittest

try:
    from danaco_too import auth
    from danaco_too.errors import ApiError

    MISSING = None
except ImportError as error:  # Pakiet cryptography jest niedostępny.
    MISSING = error


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestSignatures(unittest.TestCase):
    def setUp(self) -> None:
        self.key = auth.DeviceKey()
        self.id = "7d9a1a9e-0000-4000-8000-000000000001"

    def _headers(self, **changes):
        body = b'{"a":1}'
        headers = self.key.headers("POST", "/api/memory?x=1", body, self.id, **changes)
        return body, headers

    def _check(self, method, target, body, headers, key=None) -> bool:
        text = auth.request_text(
            method, target, body, int(headers["X-Too-Timestamp"]), headers["X-Too-Nonce"], headers["X-Too-Device"]
        )
        return auth.verify_signature(key or self.key.public_b64, text, headers["X-Too-Signature"])

    def test_valid_signature(self) -> None:
        body, headers = self._headers()
        self.assertTrue(self._check("POST", "/api/memory?x=1", body, headers))

    def test_any_change_breaks_signature(self) -> None:
        body, headers = self._headers()
        self.assertFalse(self._check("PUT", "/api/memory?x=1", body, headers), "method")
        self.assertFalse(self._check("POST", "/api/memory?x=2", body, headers), "request")
        self.assertFalse(self._check("POST", "/api/memory?x=1", b'{"a":2}', headers), "ciało")
        other = dict(headers, **{"X-Too-Nonce": "b" * 20})
        self.assertFalse(self._check("POST", "/api/memory?x=1", body, other), "nonce")
        other = dict(headers, **{"X-Too-Device": "7d9a1a9e-0000-4000-8000-000000000002"})
        self.assertFalse(self._check("POST", "/api/memory?x=1", body, other), "urządzenie")
        other = dict(headers, **{"X-Too-Timestamp": str(int(headers["X-Too-Timestamp"]) + 1)})
        self.assertFalse(self._check("POST", "/api/memory?x=1", body, other), "time")

    def test_signature_with_other_key_is_rejected(self) -> None:
        body, headers = self._headers()
        foreign = auth.DeviceKey()
        self.assertFalse(self._check("POST", "/api/memory?x=1", body, headers, key=foreign.public_b64))

    def test_garbage_instead_of_signature_or_key(self) -> None:
        self.assertFalse(auth.verify_signature(self.key.public_b64, b"x", "to-nie-base64!"))
        self.assertFalse(auth.verify_signature("invalid-key", b"x", self.key.sign(b"x")))
        self.assertFalse(auth.verify_signature(self.key.public_b64, b"x", base64.b64encode(b"short").decode()))

    def test_public_key_must_have_32_bytes(self) -> None:
        for invalid in ("", "AAAA", base64.b64encode(b"x" * 31).decode(), base64.b64encode(b"x" * 33).decode()):
            with self.subTest(invalid=invalid), self.assertRaises(ApiError) as context:
                auth.decode_public_key(invalid)
            self.assertEqual(context.exception.code, "E_BAD_REQUEST")
        auth.decode_public_key(self.key.public_b64)

    def test_public_key_must_be_canonical(self) -> None:
        # Niekanoniczny zapis (niezerowe bity końcowe) dekoduje się do tych samych 32 bajtów, ale musi być odrzucony,
        # żeby jedno urządzenie nie dało się zapisać pod wieloma tożsamościami.
        raw = bytes(range(32))
        canon = base64.b64encode(raw).decode()
        noncanonical = canon[:-2] + chr(ord(canon[-2]) + 1) + canon[-1]
        self.assertEqual(base64.b64decode(noncanonical, validate=True), raw)  # Bajty są te same.
        self.assertNotEqual(noncanonical, canon)
        auth.decode_public_key(canon)  # Kanoniczny przechodzi.
        with self.assertRaises(ApiError) as context:
            auth.decode_public_key(noncanonical)
        self.assertEqual(context.exception.code, "E_BAD_REQUEST")

    def test_challenge_and_rotation_texts_have_separate_prefixes(self) -> None:
        self.assertNotEqual(auth.challenge_text("n" * 20, self.id), auth.rotation_text(self.id, "n" * 20))
        signature = self.key.sign(auth.challenge_text("n" * 20, self.id))
        self.assertFalse(auth.verify_signature(self.key.public_b64, auth.rotation_text(self.id, "n" * 20), signature))

    def test_nonce_has_valid_format(self) -> None:
        for _ in range(20):
            self.assertRegex(auth.new_nonce(), auth.NONCE_PATTERN)
        self.assertNotRegex("short", auth.NONCE_PATTERN)
        self.assertNotRegex("zly znak!" * 3, auth.NONCE_PATTERN)


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestRegistrationCodes(unittest.TestCase):
    def test_code_has_10_chars_without_ambiguous(self) -> None:
        codes = {auth.new_registration_code() for _ in range(200)}
        self.assertGreater(len(codes), 190)
        for code in codes:
            self.assertEqual(len(code), 10)
            self.assertTrue(set(code) <= set(auth.CODE_ALPHABET))
            self.assertFalse(set(code) & set("IO01"))

    def test_hash_ignores_case_spaces_and_hyphens(self) -> None:
        self.assertEqual(auth.code_hash("abcde-fghjk"), auth.code_hash("ABCDE FGHJK"))
        self.assertEqual(len(auth.code_hash("ABCDEFGHJK")), 32)
        self.assertNotEqual(auth.code_hash("ABCDEFGHJK"), auth.code_hash("ABCDEFGHJL"))

    def test_compare_constant_time(self) -> None:
        self.assertTrue(auth.compare_constant_time("abc", "abc"))
        self.assertFalse(auth.compare_constant_time("abc", "abd"))

    def test_registration_nonce_depends_on_key(self) -> None:
        self.assertEqual(auth.registration_nonce_identifier("k1"), auth.registration_nonce_identifier("k1"))
        self.assertNotEqual(auth.registration_nonce_identifier("k1"), auth.registration_nonce_identifier("k2"))


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestLimiter(unittest.TestCase):
    def test_blocks_after_exceeding_limit_and_unblocks_after_window(self) -> None:
        limiter = auth.RateLimiter(limit=3, window_s=0.15)
        for _ in range(3):
            self.assertFalse(limiter.locked())
            limiter.record()
        self.assertTrue(limiter.locked())
        time.sleep(0.2)
        self.assertFalse(limiter.locked())

    def test_keyed_limiter_separates_keys_and_bounds_memory(self) -> None:
        limiter = auth.KeyedRateLimiter(2, 60, max_keys=3)
        limiter.record("a")
        limiter.record("a")
        self.assertTrue(limiter.locked("a"))
        self.assertFalse(limiter.locked("b"))
        for key in ("b", "c", "d"):
            limiter.record(key)
        self.assertEqual(len(limiter._limiters), 3)
        self.assertFalse(limiter.locked("a"), "klucz najdawniej użyty powinien zostać usunięty")


@unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
class TestEnvelopeFormats(unittest.TestCase):
    def test_uuid_and_rfc3339_pass(self) -> None:
        from danaco_too.envelope import check_formats

        check_formats("7d9a1a9e-0000-4000-8000-000000000001", "2026-12-10T08:00:00.000Z")
        check_formats("7d9a1a9e-0000-4000-8000-000000000001", "2026-12-10T09:00:00+01:00")

    def test_other_forms_are_rejected(self) -> None:
        from danaco_too.envelope import check_formats

        valid_id = "7d9a1a9e-0000-4000-8000-000000000001"
        for identifier, moment in (("nie-uuid", "2026-12-10T08:00:00Z"), ("x" * 1_000_000, "2026-12-10T08:00:00Z"),
                                   (valid_id, "today"), (valid_id, "2026-12-10"), (valid_id, "2026-12-10T08:00:00")):  # fmt: skip
            with self.subTest(identifier=identifier[:12], moment=moment), self.assertRaises(ValueError):
                check_formats(identifier, moment)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
