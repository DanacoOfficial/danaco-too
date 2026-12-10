# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_redact.py
# Responsibility:   Implements test_redact.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy redakcji parametrów audytu: żadnej treści wiadomości i żadnych sekretów w dzienniku."""

import json
import unittest

from danaco_too import redact

TEST_KEY = "sk" + "-ant-abcdefghijklmnop"  # To jest sztuczna wartość o kształcie klucza (zapis jest rozbity, by nie wyzwalać kontroli sekretów).


class TestRedaction(unittest.TestCase):
    def test_content_is_removed_and_only_length_remains(self) -> None:
        result = redact.redact({"text": "TAJNA TRESC", "conversationId": "c1", "nested": {"content": "SECRET"}})
        serialization = json.dumps(result, ensure_ascii=False)
        self.assertNotIn("TAJN", serialization)
        self.assertEqual(result["conversationId"], "c1")
        self.assertEqual(result["text"], "[treść: 11]")

    def test_keys_case_and_name_variants(self) -> None:
        result = redact.redact({"Text": "a", "message-text": "b", "Task": "c", "pairingCode": "ABCDEFGHJK", "Authorization": "Bearer xyz"})
        self.assertNotIn("ABCDEFGHJK", json.dumps(result))
        for key in result:
            self.assertIn(result[key], ("[treść: 1]", redact.MASK), key)

    def test_secrets_in_plain_fields_are_masked(self) -> None:
        result = redact.redact({"note_id": TEST_KEY, "url": "https://x/?t=ghp" + "_" + "A" * 30})
        serialization = json.dumps(result)
        self.assertNotIn(TEST_KEY[:16], serialization)
        self.assertNotIn("ghp" + "_AAAA", serialization)
        self.assertIn(redact.MASK, serialization)

    def test_url_password_is_masked_and_account_and_host_remain(self) -> None:
        masked = redact.mask_secrets("postgres://admin:" + "Haslo123@db.example:5432/too")
        self.assertEqual(masked, f"postgres://admin:{redact.MASK}@db.example:5432/too")

    def test_mail_and_search_fields_are_content(self) -> None:
        result = redact.redact({"draft": "abc", "reply": "abc", "subject": "abc", "snippet": "abc", "query": "abc", "q": "abc"})
        self.assertEqual(set(result.values()), {"[treść: 3]"})

    def test_secrets_by_key_name_fragment(self) -> None:
        # Nazwa klucza niosąca fragment (token/secret/key/pass/auth) maskuje wartość, nawet gdy to nie dokładna nazwa.
        result = redact.redact({
            "api_token": "public", "access_token": "public", "aws_secret_key": "public", "db_password": "public",
            "x_auth_token": "public", "oauthKey": "public", "signature_tasks": "public",
            "conversationId": "c1", "accountId": "a1",
        })  # fmt: skip
        for key in ("api_token", "access_token", "aws_secret_key", "db_password", "x_auth_token", "oauthKey", "signature_tasks"):
            self.assertEqual(result[key], redact.MASK, key)
        self.assertEqual((result["conversationId"], result["accountId"]), ("c1", "a1"))  # Zwykłe pola bez fragmentu zostają.

    def test_private_key_and_bearer_are_masked(self) -> None:
        self.assertEqual(redact.mask_secrets("-----BEGIN OPENSSH" + " PRIVATE KEY-----"), redact.MASK)
        self.assertEqual(redact.mask_secrets("Bearer abcdefghijklmnopqrstuv"), redact.MASK)
        self.assertEqual(redact.mask_secrets("zwykły tekst"), "zwykły tekst")

    def test_long_texts_and_structures_are_limited(self) -> None:
        result = redact.redact({"description": "x" * 500, "list": list(range(100))})
        self.assertLessEqual(len(result["description"]), redact.TEXT_LIMIT + 1)
        self.assertEqual(len(result["list"]), 20)

    def test_numbers_and_booleans_pass(self) -> None:
        self.assertEqual(redact.redact({"n": 3, "b": True, "x": None, "f": 1.5}), {"n": 3, "b": True, "x": None, "f": 1.5})

    def test_hash_is_stable_and_depends_on_content(self) -> None:
        a = redact.hash_params({"b": 1, "a": "x"})
        self.assertEqual(a, redact.hash_params({"a": "x", "b": 1}))
        self.assertNotEqual(a, redact.hash_params({"a": "y", "b": 1}))
        self.assertEqual(len(a), 32)

    def test_truncate_text_to_limit_after_masking(self) -> None:
        result = redact.truncate_text(TEST_KEY[:24] + " " + "a" * 400, 300)
        self.assertEqual(len(result), 300)
        self.assertNotIn(TEST_KEY[:7], result)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
