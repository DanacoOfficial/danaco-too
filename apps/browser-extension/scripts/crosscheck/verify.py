"""Weryfikuje wyjście emit.ts funkcjami rdzenia (services/core auth.py): ten sam tekst i ta sama weryfikacja podpisu."""
import json
import sys

from danaco_too import auth

d = json.load(sys.stdin)
oczekiwany = auth.tekst_zadania("POST", "/api/rozmowy", d["body"].encode(), d["timestamp"], d["nonce"], "dev-cross").decode()
assert oczekiwany == d["text"], "tekst żądania różni się od auth.tekst_zadania"
assert auth.sprawdz_podpis(d["publicKey"], oczekiwany.encode(), d["signature"]), "podpis żądania nie przechodzi"
assert auth.sprawdz_podpis(d["publicKey"], auth.tekst_wyzwania(d["challengeNonce"], "dev-cross"), d["challengeSignature"]), "podpis wyzwania nie przechodzi"
assert auth.WZORZEC_NONCE.match(d["nonce"]), "nonce poza wzorcem"
print("OK: podpis żądania i wyzwania zgodny z services/core auth.py")
