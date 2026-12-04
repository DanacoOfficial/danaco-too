# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Znane błędy rdzenia znalezione przez testy bezpieczeństwa: test opisuje oczekiwane, bezpieczne zachowanie i jest oznaczony
`@znany_blad("BLAD-C6-NN")` (unittest.expectedFailure). Po poprawce kodu test zaczyna przechodzić i unittest zgłasza
„unexpected success” — wtedy znacznik się usuwa. Lista błędów: `ZNANE_BLEDY` poniżej."""

from __future__ import annotations

import unittest
from collections.abc import Callable
from typing import Any

ZNANE_BLEDY: dict[str, str] = {}


def znany_blad(identyfikator: str, opis: str = "") -> Callable[[Any], Any]:
    def dekorator(funkcja: Any) -> Any:
        ZNANE_BLEDY[identyfikator] = opis or (funkcja.__doc__ or "").strip()
        return unittest.expectedFailure(funkcja)

    return dekorator
