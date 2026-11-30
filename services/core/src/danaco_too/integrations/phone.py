# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zdarzenia telefonu z Androida (SMS, nieodebrane połączenia) → klasyfikacja → powiadomienie (decyzja „SMS: telefon jako jedyna bramka”).

Treść SMS jest danymi: zapisujemy co najwyżej krótki fragment, a dla kodów jednorazowych nic. Powiadomienie nie zawiera treści.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import asyncpg

from ..db import iso
from .classifier import ContentModel, Incoming, klasyfikuj
from .notify import zapisz_powiadomienie
from .settings import IntegrationsConfig

dziennik = logging.getLogger("danaco_too.integrations.phone")
RODZAJE = ("sms", "missed_call")
LIMIT_FRAGMENTU = 200


def opis_zdarzenia(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "id": int(w["id"]), "externalId": w["external_id"], "kind": w["kind"], "peer": w["peer"], "snippet": w["snippet"],
        "occurredAt": iso(w["occurred_at"]), "label": w["label"], "category": w["category"],
        "confidence": float(w["confidence"]), "notified": w["notified"],
    }  # fmt: skip


class PhoneEventService:
    def __init__(self, pula: asyncpg.Pool, ustawienia: IntegrationsConfig, klasyfikator: ContentModel | None = None) -> None:
        self.pula = pula
        self.ustawienia = ustawienia
        self.klasyfikator = klasyfikator

    async def ingest(self, device_id: str, zdarzenia: list[dict[str, Any]]) -> dict[str, Any]:
        """Przyjmuje paczkę zdarzeń; powtórzone `externalId` są pomijane (idempotencja ponowień telefonu)."""
        przyjete: list[dict[str, Any]] = []
        pominiete = 0
        widziane: set[str] = set()  # externalId już przetworzone w tej paczce: dedupe PRZED klasyfikacją
        for z in zdarzenia:
            external_id = str(z["externalId"])[:120]
            if external_id in widziane:
                pominiete += 1  # powtórka w tej samej paczce — nie klasyfikujemy jej drugi raz
                continue
            widziane.add(external_id)
            rodzaj, peer = str(z["kind"]), str(z["peer"])[:120]
            tekst = str(z.get("text") or "")
            ocena = await klasyfikuj(
                Incoming("sms" if rodzaj == "sms" else "missed_call", peer, tekst, sender_name=str(z.get("peerName") or "")),
                self.ustawienia, self.klasyfikator,
            )  # fmt: skip
            kody = ocena.category == "one_time_codes"
            czas = z.get("occurredAt")
            try:
                wystapilo = datetime.fromisoformat(str(czas)) if czas else datetime.now(UTC)
            except ValueError:
                wystapilo = datetime.now(UTC)
            if wystapilo.tzinfo is None:  # czas bez strefy: traktujemy jako UTC, by kolumna timestamptz nie przyjęła czasu lokalnego serwera
                wystapilo = wystapilo.replace(tzinfo=UTC)
            # zdarzenie i powiadomienie w jednej transakcji: awaria między zapisami nie gubi powiadomienia
            # (ponowienie telefonu uznałoby zdarzenie za duplikat i nikt nie zostałby powiadomiony)
            async with self.pula.acquire() as polaczenie, polaczenie.transaction():
                wiersz = await polaczenie.fetchrow(
                    "INSERT INTO phone_events (device_id, external_id, kind, peer, snippet, occurred_at, label, category, confidence, reasons)"
                    " VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (device_id, external_id) DO NOTHING RETURNING *",
                    device_id, external_id, rodzaj, z.get("peerName") or peer,
                    None if kody or rodzaj != "sms" else tekst[:LIMIT_FRAGMENTU], wystapilo, ocena.label, ocena.category,
                    ocena.confidence, ocena.reasons,
                )  # fmt: skip
                if wiersz is None:
                    pominiete += 1
                    continue
                if ocena.label in {"urgent", "important"}:
                    etykieta = "Nieodebrane połączenie" if rodzaj == "missed_call" else ("Kod jednorazowy w SMS" if kody else "SMS")
                    prefiks = "Pilne: " if ocena.label == "urgent" else ""
                    await zapisz_powiadomienie(polaczenie, "phone", f"{prefiks}{etykieta} od {wiersz['peer']}", str(wiersz["id"]))
                    wiersz = await polaczenie.fetchrow("UPDATE phone_events SET notified = true WHERE id = $1 RETURNING *", wiersz["id"])
            przyjete.append(opis_zdarzenia(wiersz))
        return {"accepted": len(przyjete), "duplicates": pominiete, "items": przyjete}

    async def list(self, limit: int = 50) -> list[dict[str, Any]]:
        wiersze = await self.pula.fetch("SELECT * FROM phone_events ORDER BY occurred_at DESC LIMIT $1", max(1, min(limit, 200)))
        return [opis_zdarzenia(w) for w in wiersze]
