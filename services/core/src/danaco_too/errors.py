# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/errors.py
# Responsibility:   Implements errors.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Błędy API zgodne z kodami z contracts/schemas/contract.json (typ pakietu danaco_too_contract.ERRORS)."""

from __future__ import annotations

from typing import Any

from danaco_too_contract import ERRORS


class ApiError(Exception):
    """Klasa opisuje błąd zwracany klientowi: kod z kontraktu plus opcjonalny opis (bez danych treści wiadomości)."""

    def __init__(self, code: str, message: str | None = None, *, details: dict[str, Any] | None = None):
        if code not in ERRORS:
            raise KeyError(f"kod błędu spoza kontraktu: {code}")
        self.code = code
        self.message = message or ERRORS[code]["message"]
        self.status = int(ERRORS[code]["httpStatus"])
        self.details = details or {}
        super().__init__(f"{code}: {self.message}")

    def as_payload(self) -> dict[str, Any]:
        return {"code": self.code, "message": self.message}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
