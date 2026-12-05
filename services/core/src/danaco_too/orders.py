# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/orders.py
# Responsibility:   Implements orders.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zlecenia agentów: odczyt eksportu work-orders/*.json i wykrywanie zmian stanu.

Schemat `work-orders.schema.json` leży w danaco-config (`hooks/work-mode/contracts/`); czytnik jest tolerancyjny:
oczekuje `{"version":1,"updated_at":…,"session":{id,account,…},"orders":[{id,role,state,title,cost_usd,…}]}`
i ignoruje nieznane pola.
"""

from __future__ import annotations

import hashlib
import json
import logging
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .decisions import FILE_LIMIT_B, KEY_PATTERN, TITLE_LIMIT, ExportSession
from .hub import EventHub
from .redact import truncate_text

log = logging.getLogger("danaco_too.orders")


class ExportOrder(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str | int
    role: str | None = None
    state: str = "unknown"
    title: str | None = None
    cost_usd: float | None = None


class OrderExport(BaseModel):
    model_config = ConfigDict(extra="ignore")
    version: int
    updated_at: str | None = None
    session: ExportSession = Field(default_factory=ExportSession)
    orders: list[ExportOrder] = Field(default_factory=list)


def load_orders(directory: str | Path) -> list[dict[str, Any]]:
    """Zlecenia ze wszystkich poprawnych plików eksportu jako OrderInfo; nieczytelne pliki są pomijane."""
    path = Path(directory)
    if not path.is_dir():
        return []
    result: list[dict[str, Any]] = []
    for file in sorted(path.glob("*.json")):
        if file.is_symlink() or not file.is_file() or not KEY_PATTERN.match(file.stem):
            continue
        try:
            if file.stat().st_size > FILE_LIMIT_B:
                raise ValueError("plik zbyt duży")
            export_data = OrderExport.model_validate(json.loads(file.read_text(encoding="utf-8")))
            if export_data.version != 1:
                raise ValueError("nieobsługiwana wersja eksportu")
        except (OSError, ValueError, ValidationError, RecursionError) as error:
            # RecursionError: zbyt głęboko zagnieżdżony JSON wywraca rekurencyjny dekoder — jeden zły plik nie może
            # wysypać całego odczytu zleceń (reszta plików ma być nadal wczytana)
            log.warning("odrzucono plik eksportu zleceń", extra={"file": file.name, "error": type(error).__name__})
            continue
        for order in export_data.orders:
            description = {
                "id": f"{file.stem}:{order.id}",
                "sessionId": export_data.session.id,
                "account": export_data.session.account,
                "role": order.role,
                "state": order.state,
                "title": truncate_text(order.title or "", TITLE_LIMIT) or None,
                "costUsd": order.cost_usd,
            }
            result.append({k: v for k, v in description.items() if v is not None})
    return result


def state_hash(orders: list[dict[str, Any]]) -> str:
    canon = json.dumps([(z["id"], z["state"], z.get("costUsd")) for z in orders], sort_keys=True)
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()


class OrderWatcher:
    """Wykrywa zmianę stanu zleceń i publikuje zdarzenie agents.state (stan agentów dla klientów)."""

    def __init__(self, directory: str | Path, hub: EventHub) -> None:
        self.directory = directory
        self.hub = hub
        self._hash: str | None = None

    def poll(self) -> bool:
        orders = load_orders(self.directory)
        hash_value = state_hash(orders)
        if hash_value == self._hash:
            return False
        first = self._hash is None
        self._hash = hash_value
        if first and not orders:
            return False  # pusty stan początkowy nie jest zmianą
        self.hub.publish("agents.state", "system", {"items": orders})
        return True

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
