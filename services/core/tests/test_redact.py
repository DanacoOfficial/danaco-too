# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy redakcji parametrów audytu: żadnej treści wiadomości i żadnych sekretów w dzienniku."""

import json
import unittest

from danaco_too import redact

KLUCZ_TESTOWY = "sk" + "-ant-abcdefghijklmnop"  # sztuczna wartość o kształcie klucza (zapis rozbity, by nie wyzwalać kontroli sekretów)


class TestRedakcja(unittest.TestCase):
    def test_tresc_jest_usuwana_a_zostaje_tylko_dlugosc(self) -> None:
        wynik = redact.zredaguj({"text": "TAJNA TRESC", "conversationId": "c1", "nested": {"content": "TAJNE"}})
        serializacja = json.dumps(wynik, ensure_ascii=False)
        self.assertNotIn("TAJN", serializacja)
        self.assertEqual(wynik["conversationId"], "c1")
        self.assertEqual(wynik["text"], "[treść: 11]")

    def test_klucze_wielkosc_liter_i_odmiany_nazw(self) -> None:
        wynik = redact.zredaguj({"Text": "a", "message-text": "b", "Task": "c", "pairingCode": "ABCDEFGHJK", "Authorization": "Bearer xyz"})
        self.assertNotIn("ABCDEFGHJK", json.dumps(wynik))
        for klucz in wynik:
            self.assertIn(wynik[klucz], ("[treść: 1]", redact.MASKA), klucz)

    def test_sekrety_w_zwyklych_polach_sa_maskowane(self) -> None:
        wynik = redact.zredaguj({"note_id": KLUCZ_TESTOWY, "url": "https://x/?t=ghp" + "_" + "A" * 30})
        serializacja = json.dumps(wynik)
        self.assertNotIn(KLUCZ_TESTOWY[:16], serializacja)
        self.assertNotIn("ghp" + "_AAAA", serializacja)
        self.assertIn(redact.MASKA, serializacja)

    def test_sekrety_po_fragmencie_nazwy_klucza(self) -> None:
        # nazwa klucza niosąca fragment (token/secret/key/pass/auth) maskuje wartość, nawet gdy to nie dokładna nazwa
        wynik = redact.zredaguj({
            "api_token": "jawny", "access_token": "jawny", "aws_secret_key": "jawny", "db_password": "jawny",
            "x_auth_token": "jawny", "oauthKey": "jawny", "podpis_zadania": "jawny",
            "conversationId": "c1", "accountId": "a1",
        })  # fmt: skip
        for klucz in ("api_token", "access_token", "aws_secret_key", "db_password", "x_auth_token", "oauthKey", "podpis_zadania"):
            self.assertEqual(wynik[klucz], redact.MASKA, klucz)
        self.assertEqual((wynik["conversationId"], wynik["accountId"]), ("c1", "a1"))  # zwykłe pola bez fragmentu zostają

    def test_klucz_prywatny_i_bearer_sa_maskowane(self) -> None:
        self.assertEqual(redact.maskuj_sekrety("-----BEGIN OPENSSH" + " PRIVATE KEY-----"), redact.MASKA)
        self.assertEqual(redact.maskuj_sekrety("Bearer abcdefghijklmnopqrstuv"), redact.MASKA)
        self.assertEqual(redact.maskuj_sekrety("zwykły tekst"), "zwykły tekst")

    def test_dlugie_teksty_i_struktury_sa_ograniczone(self) -> None:
        wynik = redact.zredaguj({"opis": "x" * 500, "lista": list(range(100))})
        self.assertLessEqual(len(wynik["opis"]), redact.LIMIT_TEKSTU + 1)
        self.assertEqual(len(wynik["lista"]), 20)

    def test_liczby_i_logiczne_przechodza(self) -> None:
        self.assertEqual(redact.zredaguj({"n": 3, "b": True, "x": None, "f": 1.5}), {"n": 3, "b": True, "x": None, "f": 1.5})

    def test_skrot_jest_stabilny_i_zalezy_od_tresci(self) -> None:
        a = redact.skrot_parametrow({"b": 1, "a": "x"})
        self.assertEqual(a, redact.skrot_parametrow({"a": "x", "b": 1}))
        self.assertNotEqual(a, redact.skrot_parametrow({"a": "y", "b": 1}))
        self.assertEqual(len(a), 32)

    def test_skroc_tekst_do_limitu_po_zamaskowaniu(self) -> None:
        wynik = redact.skroc_tekst(KLUCZ_TESTOWY[:24] + " " + "a" * 400, 300)
        self.assertEqual(len(wynik), 300)
        self.assertNotIn(KLUCZ_TESTOWY[:7], wynik)


if __name__ == "__main__":
    unittest.main()
