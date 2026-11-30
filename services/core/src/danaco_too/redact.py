# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Redakcja parametrów do dziennika audytowego i technicznego: bez treści wiadomości i bez sekretów."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

# Klucze niosące treść użytkownika — wartość nigdy nie trafia do dziennika.
KLUCZE_TRESCI = frozenset(
    {
        "text", "tresc", "content", "body", "message", "message_text", "payload", "transcript",
        "audio", "summary", "task", "zadanie", "note", "uwaga", "prompt", "result",
    }
)  # fmt: skip
KLUCZE_SEKRETOW = frozenset(
    {"password", "haslo", "token", "secret", "sekret", "signature", "private_key", "authorization", "publickey",
     "public_key", "code", "pairingcode", "privatekey", "passphrase", "confirmation"}
)  # fmt: skip
# Fragmenty nazwy klucza: wystarczy, że znormalizowana nazwa je zawiera (np. api_token, access_token, aws_secret_key,
# db_password, x_auth_token, oauth_key) — redakcja woli zamaskować za dużo niż przepuścić sekret.
FRAGMENTY_SEKRETOW = (
    "token", "secret", "sekret", "key", "klucz", "pass", "haslo", "auth", "signature", "podpis", "credential",
)
WZORCE_SEKRETOW = (
    re.compile(r"sk-ant[-][A-Za-z0-9_\-]{8,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE[ ]KEY-----"),
    re.compile(r"Bearer\s+[A-Za-z0-9._\-]{16,}", re.IGNORECASE),
)
MASKA = "[ukryto]"
LIMIT_TEKSTU = 120


def _normalizuj_klucz(klucz: str) -> str:
    return re.sub(r"[^a-z_]", "", klucz.replace("-", "_").lower())


def maskuj_sekrety(tekst: str) -> str:
    """Zastępuje w tekście wzorce kluczy i tokenów maską."""
    for wzorzec in WZORCE_SEKRETOW:
        tekst = wzorzec.sub(MASKA, tekst)
    return tekst


def zredaguj(wartosc: Any, glebokosc: int = 0) -> Any:
    """Kopia parametrów bez treści i sekretów; długie teksty skrócone, struktury ograniczone."""
    if glebokosc > 4:
        return "[...]"
    if isinstance(wartosc, dict):
        wynik: dict[str, Any] = {}
        for klucz, element in list(wartosc.items())[:50]:
            nazwa = str(klucz)
            norm = _normalizuj_klucz(nazwa)
            if norm in KLUCZE_TRESCI:
                dlugosc = len(element) if isinstance(element, str | list | dict) else 0
                wynik[nazwa] = f"[treść: {dlugosc}]" if dlugosc else MASKA
            elif norm in KLUCZE_SEKRETOW or any(fragment in norm for fragment in FRAGMENTY_SEKRETOW):
                wynik[nazwa] = MASKA
            else:
                wynik[nazwa] = zredaguj(element, glebokosc + 1)
        return wynik
    if isinstance(wartosc, list | tuple):
        return [zredaguj(x, glebokosc + 1) for x in list(wartosc)[:20]]
    if isinstance(wartosc, str):
        tekst = maskuj_sekrety(wartosc)
        return tekst if len(tekst) <= LIMIT_TEKSTU else tekst[:LIMIT_TEKSTU] + "…"
    if isinstance(wartosc, bool | int | float) or wartosc is None:
        return wartosc
    return str(wartosc)[:LIMIT_TEKSTU]


def skrot_parametrow(parametry: Any) -> bytes:
    """SHA-256 kanonicznego JSON parametrów (do dziennika audytowego; treść nie jest odtwarzalna ze skrótu)."""
    kanon = json.dumps(parametry, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str)
    return hashlib.sha256(kanon.encode("utf-8")).digest()


def skroc_tekst(tekst: str, limit: int) -> str:
    """Streszczenie ≤ limit znaków po zamaskowaniu sekretów."""
    tekst = maskuj_sekrety(tekst)
    return tekst if len(tekst) <= limit else tekst[: limit - 1] + "…"
