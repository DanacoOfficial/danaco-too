# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Dziennik techniczny w formacie JSON (jeden obiekt na wiersz). Nigdy nie zawiera treści wiadomości."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime

# Klucze, które mogłyby nieść treść wiadomości — odrzucane z dodatkowych pól rekordu.
ZAKAZANE_POLA = frozenset(
    {"text", "tresc", "body", "message_text", "payload", "content", "transcript", "audio"}
)
_STANDARDOWE = frozenset(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {
    "message",
    "asctime",
    "taskName",
}


class FormaterJson(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        wpis: dict[str, object] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for klucz, wartosc in record.__dict__.items():
            if klucz in _STANDARDOWE or klucz in ZAKAZANE_POLA or klucz.startswith("_"):
                continue
            wpis[klucz] = wartosc
        if record.exc_info:
            wpis["exc_type"] = record.exc_info[0].__name__ if record.exc_info[0] else None
        return json.dumps(wpis, ensure_ascii=False, default=str)


def skonfiguruj_dziennik(poziom: str = "INFO") -> None:
    """Ustawia logowanie JSON na standardowym wyjściu dla całego procesu (w tym uvicorn)."""
    obsluga = logging.StreamHandler()
    obsluga.setFormatter(FormaterJson())
    korzen = logging.getLogger()
    korzen.handlers[:] = [obsluga]
    korzen.setLevel(poziom)
