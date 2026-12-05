# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Budowa i walidacja koperty zgodnej z contracts/schemas/contract.json (typy z pakietu danaco_too_contract)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any


def znacznik_czasu() -> str:
    """Bieżący czas RFC 3339 w UTC z milisekundami (pole timestamp koperty)."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def nowa_koperta(
    typ: str, session_id: str, payload: Any, status: str = "ok", id_: str | None = None
) -> dict[str, Any]:
    """Zwraca kopertę jako słownik gotowy do serializacji; waliduje ją według kontraktu."""
    from danaco_too_contract import Envelope

    dane = {
        "type": typ,
        "id": id_ or str(uuid.uuid4()),
        "sessionId": session_id,
        "payload": payload,
        "status": status,
        "timestamp": znacznik_czasu(),
    }
    return Envelope.from_dict(dane).to_dict()
