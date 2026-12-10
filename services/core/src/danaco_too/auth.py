# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/auth.py
# Responsibility:   Implements auth.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”): podpisy Ed25519 żądań, wyzwania WebSocket, kody rejestracji.

Podpisywany tekst żądania (znaki nowego wiersza między polami, kodowanie UTF-8):

    DANACO-TOO-V1
    <METODA wielkimi literami>
    <cel żądania: ścieżka z zapytaniem, dokładnie jak w linii żądania>
    <SHA-256 ciała w zapisie szesnastkowym (puste ciało = skrót pustego ciągu)>
    <czas Unix w sekundach>
    <nonce 16–64 znaków [A-Za-z0-9_-]>
    <deviceId>

Nagłówki: X-Too-Device, X-Too-Timestamp, X-Too-Nonce, X-Too-Signature (Base64 podpisu 64 bajty).
Rejestracja (urządzenie jeszcze nie ma deviceId) podpisuje w polu deviceId wartość `register`,
a kluczem jest klucz publiczny z ciała — dowód posiadania klucza.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import secrets
import time
import uuid
from collections import OrderedDict, deque

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from .errors import ApiError

REQUEST_PREFIX = "DANACO-TOO-V1"
WS_PREFIX = "DANACO-TOO-WS-V1"
KEY_PREFIX = "DANACO-TOO-KEY-V1"
NONCE_PATTERN = re.compile(r"^[A-Za-z0-9_\-]{16,64}$")
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # Bez I, O, 0, 1.
CODE_LENGTH = 10
REGISTRATION = "register"


def decode_public_key(key_b64: str) -> Ed25519PublicKey:
    """Klucz publiczny Ed25519 ma 32 bajty w Base64; inna długość lub format daje E_BAD_REQUEST."""
    try:
        raw = base64.b64decode(key_b64, validate=True)
        if len(raw) != 32:
            raise ValueError("długość")
        # Kanoniczny Base64: ten sam klucz nie może mieć wielu zapisów (niezerowe bity końcowe, inne dopełnienie) —
        # inaczej jedno urządzenie dałoby się zapisać pod różnymi tożsamościami i identyfikatorami nonce rejestracji.
        if base64.b64encode(raw).decode("ascii") != key_b64:
            raise ValueError("niekanoniczny Base64")
        return Ed25519PublicKey.from_public_bytes(raw)
    except (binascii.Error, ValueError, TypeError) as error:
        raise ApiError("E_BAD_REQUEST", "Klucz publiczny musi być kluczem Ed25519 (32 bajty, kanoniczny Base64).") from error


def verify_signature(key_b64: str, message: bytes, signature_b64: str) -> bool:
    try:
        key = decode_public_key(key_b64)
        signature = base64.b64decode(signature_b64, validate=True)
        key.verify(signature, message)
        return True
    except (InvalidSignature, binascii.Error, ValueError, TypeError, ApiError):
        return False


def request_text(method: str, target: str, body: bytes, time: int, nonce: str, device_id: str) -> bytes:
    return "\n".join(
        [REQUEST_PREFIX, method.upper(), target, hashlib.sha256(body).hexdigest(), str(time), nonce, device_id]
    ).encode("utf-8")


def challenge_text(nonce: str, device_id: str) -> bytes:
    return f"{WS_PREFIX}\n{nonce}\n{device_id}".encode()


def rotation_text(device_id: str, new_key: str) -> bytes:
    return f"{KEY_PREFIX}\n{device_id}\n{new_key}".encode()


CONFIRMATION_PREFIX = "DANACO-TOO-CONFIRM-V1"
CONFIRMATION_METHODS = ("biometric", "device_password")


def confirmation_body_hash(body: dict[str, object]) -> str:
    """Funkcja zwraca SHA-256 (hex) kanonicznego JSON ciała bez pola `confirmation` (klucze posortowane, bez spacji, UTF-8)."""
    without = {k: v for k, v in body.items() if k != "confirmation"}
    canon = json.dumps(without, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()


def confirmation_text(device_id: str, action: str, hash_body: str, time: int) -> bytes:
    """Funkcja zwraca tekst podpisywany przez urządzenie po biometrii albo haśle (potwierdzenie działania krytycznego)."""
    return "\n".join([CONFIRMATION_PREFIX, device_id, action, hash_body, str(time)]).encode("utf-8")


def verify_confirmation(key_b64: str, device_id: str, action: str, body: dict[str, object], window_s: int) -> str:
    """Weryfikuje pole `confirmation` ciała; zwraca użytą metodę (biometric | device_password).

    Brak pola, zła metoda, czas poza oknem albo zły podpis daje E_CONFIRMATION_REQUIRED. Podpis obejmuje działanie i skrót
    ciała, więc potwierdzenia nie da się użyć do innego żądania ani innej treści.
    """
    confirmation = body.get("confirmation")
    if not isinstance(confirmation, dict):
        raise ApiError("E_CONFIRMATION_REQUIRED")
    method, time, signature = confirmation.get("method"), confirmation.get("signedAt"), confirmation.get("signature")
    if method not in CONFIRMATION_METHODS or not isinstance(time, int) or isinstance(time, bool) or not isinstance(signature, str):
        raise ApiError("E_CONFIRMATION_REQUIRED")
    if abs(unix_time() - time) > window_s:
        raise ApiError("E_CONFIRMATION_REQUIRED", "Potwierdzenie z urządzenia jest nieaktualne; potwierdź ponownie.")
    text = confirmation_text(device_id, action, confirmation_body_hash(body), time)
    if not verify_signature(key_b64, text, signature):
        raise ApiError("E_CONFIRMATION_REQUIRED")
    return str(method)


def registration_nonce_identifier(public_key: str) -> str:
    """Stały UUID do tabeli nonce dla żądań rejestracji (urządzenie nie ma jeszcze deviceId)."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"danaco-too:register:{public_key}"))


def new_nonce() -> str:
    return secrets.token_urlsafe(24)


def new_registration_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(code: str) -> str:
    return re.sub(r"[\s\-]", "", code).upper()


def code_hash(code: str) -> bytes:
    return hashlib.sha256(normalize_code(code).encode("utf-8")).digest()


def compare_constant_time(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def unix_time() -> int:
    return int(time.time())


class RateLimiter:
    """Okno przesuwne w pamięci procesu dopuszcza najwyżej `limit` zdarzeń na `window_s` sekund."""

    def __init__(self, limit: int, window_s: float) -> None:
        self.limit = limit
        self.window_s = window_s
        self._times: deque[float] = deque()

    def _trim(self, now: float) -> None:
        while self._times and now - self._times[0] > self.window_s:
            self._times.popleft()

    def locked(self) -> bool:
        self._trim(time.monotonic())
        return len(self._times) >= self.limit

    def record(self) -> None:
        now = time.monotonic()
        self._trim(now)
        self._times.append(now)


class KeyedRateLimiter:
    """Zbiór okien przesuwnych, po jednym na klucz, z górną granicą liczby kluczy w pamięci.

    Po przekroczeniu `max_keys` usuwany jest klucz najdawniej użyty, więc zalew losowymi kluczami nie zwiększa pamięci
    procesu ponad tę granicę.
    """

    def __init__(self, limit: int, window_s: float, max_keys: int = 1024) -> None:
        self.limit = limit
        self.window_s = window_s
        self.max_keys = max_keys
        self._limiters: OrderedDict[str, RateLimiter] = OrderedDict()

    def locked(self, key: str) -> bool:
        limiter = self._limiters.get(key)
        return limiter is not None and limiter.locked()

    def record(self, key: str) -> None:
        limiter = self._limiters.pop(key, None) or RateLimiter(self.limit, self.window_s)
        limiter.record()
        self._limiters[key] = limiter
        while len(self._limiters) > self.max_keys:
            self._limiters.popitem(last=False)


# Ta sekcja dotyczy tematu: narzędzia dla klientów próbnych i testów (klient referencyjny podpisu).


class DeviceKey:
    """Para kluczy Ed25519 po stronie klienta (referencja dla testów i klientów)."""

    def __init__(self, signer: Ed25519PrivateKey | None = None) -> None:
        self.signer = signer or Ed25519PrivateKey.generate()

    @property
    def public_b64(self) -> str:
        raw = self.signer.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        return base64.b64encode(raw).decode("ascii")

    def sign(self, message: bytes) -> str:
        return base64.b64encode(self.signer.sign(message)).decode("ascii")

    def confirmation(self, device_id: str, action: str, body: dict[str, object], method: str = "biometric",
                      time: int | None = None) -> dict[str, object]:  # fmt: skip
        """Funkcja składa pole `confirmation` dla ciała żądania (klient referencyjny; w aplikacji składane po biometrii)."""
        time = unix_time() if time is None else time
        signature = self.sign(confirmation_text(device_id, action, confirmation_body_hash(body), time))
        return {"method": method, "signedAt": time, "signature": signature}

    def headers(self, method: str, target: str, body: bytes, device_id: str, time: int | None = None,
                 nonce: str | None = None) -> dict[str, str]:  # fmt: skip
        time = unix_time() if time is None else time
        nonce = nonce or new_nonce()
        return {
            "X-Too-Device": device_id,
            "X-Too-Timestamp": str(time),
            "X-Too-Nonce": nonce,
            "X-Too-Signature": self.sign(request_text(method, target, body, time, nonce, device_id)),
        }

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
