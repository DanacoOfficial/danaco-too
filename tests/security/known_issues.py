# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/known_issues.py
# Responsibility:   Implements known_issues.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Znane błędy rdzenia znalezione przez testy bezpieczeństwa: test opisuje oczekiwane, bezpieczne zachowanie i jest oznaczony
`@znany_blad("ERROR-C6-NN")` (unittest.expectedFailure). Po poprawce kodu test zaczyna przechodzić i unittest zgłasza
„unexpected success” — wtedy znacznik się usuwa. Lista błędów: `KNOWN_ISSUES` poniżej."""

from __future__ import annotations

import unittest
from collections.abc import Callable
from typing import Any

KNOWN_ISSUES: dict[str, str] = {}


def known_issue(identifier: str, description: str = "") -> Callable[[Any], Any]:
    def decorator(fn: Any) -> Any:
        KNOWN_ISSUES[identifier] = description or (fn.__doc__ or "").strip()
        return unittest.expectedFailure(fn)

    return decorator

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
