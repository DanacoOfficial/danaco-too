"""Uwierzytelnienie urządzeń (ADR-12): podpisy Ed25519 żądań, wyzwania WebSocket, kody rejestracji.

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
import re
import secrets
import time
import uuid
from collections import deque

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from .errors import ApiError

PREFIKS_ZADANIA = "DANACO-TOO-V1"
PREFIKS_WS = "DANACO-TOO-WS-V1"
PREFIKS_KLUCZA = "DANACO-TOO-KEY-V1"
WZORZEC_NONCE = re.compile(r"^[A-Za-z0-9_\-]{16,64}$")
ALFABET_KODU = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # bez I, O, 0, 1
DLUGOSC_KODU = 10
REJESTRACJA = "register"


def dekoduj_klucz_publiczny(klucz_b64: str) -> Ed25519PublicKey:
    """Klucz publiczny Ed25519: 32 bajty w Base64; inna długość lub format = E_BAD_REQUEST."""
    try:
        surowy = base64.b64decode(klucz_b64, validate=True)
        if len(surowy) != 32:
            raise ValueError("długość")
        return Ed25519PublicKey.from_public_bytes(surowy)
    except (binascii.Error, ValueError, TypeError) as blad:
        raise ApiError("E_BAD_REQUEST", "Klucz publiczny musi być kluczem Ed25519 (32 bajty, Base64).") from blad


def sprawdz_podpis(klucz_b64: str, wiadomosc: bytes, podpis_b64: str) -> bool:
    try:
        klucz = dekoduj_klucz_publiczny(klucz_b64)
        podpis = base64.b64decode(podpis_b64, validate=True)
        klucz.verify(podpis, wiadomosc)
        return True
    except (InvalidSignature, binascii.Error, ValueError, TypeError, ApiError):
        return False


def tekst_zadania(metoda: str, cel: str, cialo: bytes, czas: int, nonce: str, device_id: str) -> bytes:
    return "\n".join(
        [PREFIKS_ZADANIA, metoda.upper(), cel, hashlib.sha256(cialo).hexdigest(), str(czas), nonce, device_id]
    ).encode("utf-8")


def tekst_wyzwania(nonce: str, device_id: str) -> bytes:
    return f"{PREFIKS_WS}\n{nonce}\n{device_id}".encode()


def tekst_rotacji(device_id: str, nowy_klucz: str) -> bytes:
    return f"{PREFIKS_KLUCZA}\n{device_id}\n{nowy_klucz}".encode()


def identyfikator_nonce_rejestracji(klucz_publiczny: str) -> str:
    """Stały UUID do tabeli nonce dla żądań rejestracji (urządzenie nie ma jeszcze deviceId)."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"danaco-too:register:{klucz_publiczny}"))


def nowy_nonce() -> str:
    return secrets.token_urlsafe(24)


def nowy_kod_rejestracji() -> str:
    return "".join(secrets.choice(ALFABET_KODU) for _ in range(DLUGOSC_KODU))


def normalizuj_kod(kod: str) -> str:
    return re.sub(r"[\s\-]", "", kod).upper()


def skrot_kodu(kod: str) -> bytes:
    return hashlib.sha256(normalizuj_kod(kod).encode("utf-8")).digest()


def porownaj_stale(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def czas_unix() -> int:
    return int(time.time())


class RateLimiter:
    """Okno przesuwne w pamięci procesu: najwyżej `limit` zdarzeń na `okno_s` sekund."""

    def __init__(self, limit: int, okno_s: float) -> None:
        self.limit = limit
        self.okno_s = okno_s
        self._czasy: deque[float] = deque()

    def _przytnij(self, teraz: float) -> None:
        while self._czasy and teraz - self._czasy[0] > self.okno_s:
            self._czasy.popleft()

    def zablokowany(self) -> bool:
        self._przytnij(time.monotonic())
        return len(self._czasy) >= self.limit

    def zapisz(self) -> None:
        teraz = time.monotonic()
        self._przytnij(teraz)
        self._czasy.append(teraz)


# --- narzędzia dla klientów próbnych i testów (klient referencyjny podpisu) -----------------------------------------


class KluczUrzadzenia:
    """Para kluczy Ed25519 po stronie klienta (referencja dla testów i klientów w fazach C2–C4)."""

    def __init__(self, prywatny: Ed25519PrivateKey | None = None) -> None:
        self.prywatny = prywatny or Ed25519PrivateKey.generate()

    @property
    def publiczny_b64(self) -> str:
        surowy = self.prywatny.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        return base64.b64encode(surowy).decode("ascii")

    def podpisz(self, wiadomosc: bytes) -> str:
        return base64.b64encode(self.prywatny.sign(wiadomosc)).decode("ascii")

    def naglowki(self, metoda: str, cel: str, cialo: bytes, device_id: str, czas: int | None = None,
                 nonce: str | None = None) -> dict[str, str]:  # fmt: skip
        czas = czas_unix() if czas is None else czas
        nonce = nonce or nowy_nonce()
        return {
            "X-Too-Device": device_id,
            "X-Too-Timestamp": str(czas),
            "X-Too-Nonce": nonce,
            "X-Too-Signature": self.podpisz(tekst_zadania(metoda, cel, cialo, czas, nonce, device_id)),
        }
