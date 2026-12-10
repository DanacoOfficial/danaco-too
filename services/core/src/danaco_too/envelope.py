# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/envelope.py
# Responsibility:   Implements envelope.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Budowa i walidacja koperty zgodnej z contracts/schemas/contract.json (typy z pakietu danaco_too_contract)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any


def timestamp() -> str:
    """Funkcja zwraca bieżący czas RFC 3339 w UTC z milisekundami (pole timestamp koperty)."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def check_formats(identifier: str, moment: str) -> None:
    """Sprawdza, czy identyfikator koperty jest UUID, a znacznik czasu ma postać RFC 3339 ze strefą.

    Generowany pakiet kontraktu sprawdza tylko typy pól, a identyfikator polecenia trafia do bazy jako klucz
    idempotencji, więc rdzeń odrzuca inne postacie przed zapisem. Niezgodność zgłasza wyjątek ValueError.
    """
    if len(identifier) != 36:
        raise ValueError("Identyfikator koperty musi być UUID.")
    uuid.UUID(identifier)
    if len(moment) > 40 or "T" not in moment.upper():
        raise ValueError("Znacznik czasu koperty musi mieć postać RFC 3339.")
    parsed = datetime.fromisoformat(moment.replace("z", "Z"))
    if parsed.tzinfo is None:
        raise ValueError("Znacznik czasu koperty musi zawierać strefę czasu.")


def new_envelope(
    kind: str, session_id: str, payload: Any, status: str = "ok", id_: str | None = None
) -> dict[str, Any]:
    """Zwraca kopertę jako słownik gotowy do serializacji; waliduje ją według kontraktu."""
    from danaco_too_contract import Envelope

    data = {
        "type": kind,
        "id": id_ or str(uuid.uuid4()),
        "sessionId": session_id,
        "payload": payload,
        "status": status,
        "timestamp": timestamp(),
    }
    return Envelope.from_dict(data).to_dict()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
