# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/phone.py
# Responsibility:   Implements phone.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zdarzenia telefonu z Androida (SMS, nieodebrane połączenia), następnie klasyfikacja, następnie powiadomienie (decyzja „SMS: telefon jako jedyna bramka”).

Treść SMS jest danymi: zapisujemy co najwyżej krótki fragment, a dla kodów jednorazowych nic. Powiadomienie nie zawiera treści.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import asyncpg

from ..constants import PAGE_SIZE, PHONE_FRAGMENT_LIMIT
from ..db import iso
from .classifier import ContentModel, Incoming, classify
from .notify import save_notification
from .settings import IntegrationsConfig

log = logging.getLogger("danaco_too.integrations.phone")
KINDS = ("sms", "missed_call")


def event_description(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "id": int(w["id"]), "externalId": w["external_id"], "kind": w["kind"], "peer": w["peer"], "snippet": w["snippet"],
        "occurredAt": iso(w["occurred_at"]), "label": w["label"], "category": w["category"],
        "confidence": float(w["confidence"]), "notified": w["notified"],
    }  # fmt: skip


class PhoneEventService:
    def __init__(self, pool: asyncpg.Pool, settings: IntegrationsConfig, classifier: ContentModel | None = None) -> None:
        self.pool = pool
        self.settings = settings
        self.classifier = classifier

    async def ingest(self, device_id: str, events: list[dict[str, Any]]) -> dict[str, Any]:
        """Przyjmuje paczkę zdarzeń; powtórzone `externalId` są pomijane (idempotencja ponowień telefonu)."""
        accepted: list[dict[str, Any]] = []
        skipped = 0
        seen: set[str] = set()  # Wartości `externalId` zostały już przetworzone w tej paczce: deduplikacja następuje PRZED klasyfikacją.
        for z in events:
            external_id = str(z["externalId"])[:120]
            if external_id in seen:
                skipped += 1  # Powtórka w tej samej paczce — nie klasyfikujemy jej drugi raz.
                continue
            seen.add(external_id)
            kind, peer = str(z["kind"]), str(z["peer"])[:120]
            text = str(z.get("text") or "")
            rating = await classify(
                Incoming("sms" if kind == "sms" else "missed_call", peer, text, sender_name=str(z.get("peerName") or "")),
                self.settings, self.classifier,
            )  # fmt: skip
            codes = rating.category == "one_time_codes"
            time = z.get("occurredAt")
            try:
                occurred = datetime.fromisoformat(str(time)) if time else datetime.now(UTC)
            except ValueError:
                occurred = datetime.now(UTC)
            if occurred.tzinfo is None:  # Czas bez strefy: traktujemy jako UTC, by kolumna timestamptz nie przyjęła czasu lokalnego serwera.
                occurred = occurred.replace(tzinfo=UTC)
            # Zdarzenie i powiadomienie w jednej transakcji: awaria między zapisami nie gubi powiadomienia
            # (ponowienie telefonu uznałoby zdarzenie za duplikat i nikt nie zostałby powiadomiony).
            async with self.pool.acquire() as connection, connection.transaction():
                line = await connection.fetchrow(
                    "INSERT INTO phone_events (device_id, external_id, kind, peer, snippet, occurred_at, label, category, confidence, reasons)"
                    " VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (device_id, external_id) DO NOTHING RETURNING *",
                    device_id, external_id, kind, z.get("peerName") or peer,
                    None if codes or kind != "sms" else text[:PHONE_FRAGMENT_LIMIT], occurred, rating.label, rating.category,
                    rating.confidence, rating.reasons,
                )  # fmt: skip
                if line is None:
                    skipped += 1
                    continue
                if rating.label in {"urgent", "important"}:
                    label = "Nieodebrane połączenie" if kind == "missed_call" else ("Kod jednorazowy w SMS" if codes else "SMS")
                    prefix = "Pilne: " if rating.label == "urgent" else ""
                    await save_notification(connection, "phone", f"{prefix}{label} od {line['peer']}", str(line["id"]))
                    line = await connection.fetchrow("UPDATE phone_events SET notified = true WHERE id = $1 RETURNING *", line["id"])
            accepted.append(event_description(line))
        return {"accepted": len(accepted), "duplicates": skipped, "items": accepted}

    async def list(self, limit: int = PAGE_SIZE) -> list[dict[str, Any]]:
        lines = await self.pool.fetch("SELECT * FROM phone_events ORDER BY occurred_at DESC LIMIT $1", max(1, min(limit, 200)))
        return [event_description(w) for w in lines]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
