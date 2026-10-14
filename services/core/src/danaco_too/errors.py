"""Błędy API zgodne z kodami z contracts/contract.json (typ pakietu danaco_too_contract.ERRORS)."""

from __future__ import annotations

from typing import Any

from danaco_too_contract import ERRORS


class ApiError(Exception):
    """Błąd zwracany klientowi: kod z kontraktu + opcjonalny opis (bez danych treści wiadomości)."""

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
