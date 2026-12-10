# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/redact.py
# Responsibility:   Implements redact.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Redakcja parametrów do dziennika audytowego i technicznego: bez treści wiadomości i bez sekretów."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from .constants import TEXT_LIMIT

# Klucze niosące treść użytkownika — wartość nigdy nie trafia do dziennika.
CONTENT_KEYS = frozenset(
    {
        "text", "content", "body", "message", "message_text", "payload", "transcript",
        "audio", "summary", "task", "note", "prompt", "result",
        "draft", "reply", "subject", "snippet", "query", "q",
    }
)  # fmt: skip
SECRET_KEYS = frozenset(
    {"password", "token", "secret", "signature", "private_key", "authorization", "publickey",
     "public_key", "code", "pairingcode", "privatekey", "passphrase", "confirmation"}
)  # fmt: skip
# Fragmenty nazwy klucza: wystarczy, że znormalizowana nazwa je zawiera (na przykład api_token, access_token, aws_secret_key,
# db_password, x_auth_token, oauth_key) — redakcja woli zamaskować za dużo niż przepuścić sekret.
SECRET_FRAGMENTS = (
    "token", "secret", "key", "pass", "auth", "signature", "credential",
)
SECRET_PATTERNS = (
    re.compile(r"sk-ant[-][A-Za-z0-9_\-]{8,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE[ ]KEY-----"),
    re.compile(r"Bearer\s+[A-Za-z0-9._\-]{16,}", re.IGNORECASE),
    re.compile(r"\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}"),
    re.compile(r"\bxox[abposr]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{16,}"),
)
# Hasło w adresie URL (schemat://konto:hasło@host) jest maskowane, a nazwa konta i host zostają do diagnostyki.
URL_PASSWORD = re.compile(r"(://[^/\s:@]+:)[^/\s@]+@")
MASK = "[ukryto]"


def _normalize_key(key: str) -> str:
    return re.sub(r"[^a-z_]", "", key.replace("-", "_").lower())


def mask_secrets(text: str) -> str:
    """Zastępuje w tekście wzorce kluczy i tokenów maską."""
    for pattern in SECRET_PATTERNS:
        text = pattern.sub(MASK, text)
    return URL_PASSWORD.sub(rf"\g<1>{MASK}@", text)


def redact(value: Any, depth: int = 0) -> Any:
    """Funkcja zwraca kopię parametrów bez treści i sekretów; długie teksty są skrócone, struktury ograniczone."""
    if depth > 4:
        return "[...]"
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for key, element in list(value.items())[:50]:
            name = str(key)
            norm = _normalize_key(name)
            if norm in CONTENT_KEYS:
                length = len(element) if isinstance(element, str | list | dict) else 0
                result[name] = f"[treść: {length}]" if length else MASK
            elif norm in SECRET_KEYS or any(fragment in norm for fragment in SECRET_FRAGMENTS):
                result[name] = MASK
            else:
                result[name] = redact(element, depth + 1)
        return result
    if isinstance(value, list | tuple):
        return [redact(x, depth + 1) for x in list(value)[:20]]
    if isinstance(value, str):
        text = mask_secrets(value)
        return text if len(text) <= TEXT_LIMIT else text[:TEXT_LIMIT] + "…"
    if isinstance(value, bool | int | float) or value is None:
        return value
    return str(value)[:TEXT_LIMIT]


def hash_params(params: Any) -> bytes:
    """SHA-256 kanonicznego JSON parametrów (do dziennika audytowego; treść nie jest odtwarzalna ze skrótu)."""
    canon = json.dumps(params, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str)
    return hashlib.sha256(canon.encode("utf-8")).digest()


def truncate_text(text: str, limit: int) -> str:
    """Funkcja zwraca streszczenie o długości do limitu znaków po zamaskowaniu sekretów."""
    text = mask_secrets(text)
    return text if len(text) <= limit else text[: limit - 1] + "…"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
