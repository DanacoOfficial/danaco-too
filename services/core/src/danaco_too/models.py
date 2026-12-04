# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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
