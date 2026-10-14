"""Proste typy wspólne (bez zależności zewnętrznych)."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Device:
    """Uwierzytelnione urządzenie (wiersz rejestru bez dalszych pól)."""

    id: str
    type: str
    name: str
    level: str
    role: str
    public_key: str
    revoked_at: object = None
