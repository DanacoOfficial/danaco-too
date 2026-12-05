# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Dziennik techniczny w formacie JSON (jeden obiekt na wiersz). Nigdy nie zawiera treści wiadomości."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime

# Klucze, które mogłyby nieść treść wiadomości — odrzucane z dodatkowych pól rekordu.
FORBIDDEN_FIELDS = frozenset(
    {"text", "tresc", "body", "message_text", "payload", "content", "transcript", "audio"}
)
_STANDARD = frozenset(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {
    "message",
    "asctime",
    "taskName",
}


class FormatterJson(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for key, value in record.__dict__.items():
            if key in _STANDARD or key in FORBIDDEN_FIELDS or key.startswith("_"):
                continue
            entry[key] = value
        if record.exc_info:
            entry["exc_type"] = record.exc_info[0].__name__ if record.exc_info[0] else None
        return json.dumps(entry, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Ustawia logowanie JSON na standardowym wyjściu dla całego procesu (w tym uvicorn)."""
    handling = logging.StreamHandler()
    handling.setFormatter(FormatterJson())
    root = logging.getLogger()
    root.handlers[:] = [handling]
    root.setLevel(level)
