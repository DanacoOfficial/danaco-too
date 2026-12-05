# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/decisions.py
# Responsibility:   Implements decisions.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Integracja decyzji: odczyt eksportu work-decisions/*.json i lustro w bazie.

Wersja 1 kontraktu: rdzeń tylko czyta, powiadamia i pokazuje; rozstrzygnięcie wpisuje Danaco Official w oknie sesji
(nadzor-akceptuj / nadzor-odrzuc). Katalog replies/ (wersja 2) nie jest używany ani tworzony. Plik eksportu jest
źródłem prawdy — lustro w tabeli decisions służy do listy, powiadomień i historii.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import asyncpg
from pydantic import BaseModel, ConfigDict, Field

from .constants import DECISION_ID_MAX, LONG_PAGE_SIZE, MAX_ITEM_NUMBER, SUMMARY_LIMIT, TITLE_LIMIT
from .db import iso
from .hub import EventHub
from .redact import truncate_text

log = logging.getLogger("danaco_too.decisions")

FILE_LIMIT_B = 1_000_000
KEY_PATTERN = re.compile(r"^[A-Za-z0-9_.\-]{1,100}$")


class _Flexible(BaseModel):
    """Zmiany kontraktu są tylko addytywne: nieznane pola są ignorowane, nie odrzucane."""

    model_config = ConfigDict(extra="ignore")


class ExportSession(_Flexible):
    id: str | None = None
    account: str | None = None
    place: str | None = None
    title: str | None = None
    status: str | None = None


class PendingDecision(_Flexible):
    id: str = Field(min_length=1, max_length=DECISION_ID_MAX)
    kind: str = "unknown"
    point_nr: int | None = Field(default=None, ge=0, le=MAX_ITEM_NUMBER)  # Kolumna point_nr to int4.
    title: str | None = None
    summary: str | None = None
    irreversible: bool = False
    options: list[str] = Field(default_factory=list)
    created_at: str | None = None


class ResolvedDecision(_Flexible):
    id: str = Field(min_length=1, max_length=DECISION_ID_MAX)
    kind: str | None = None
    title: str | None = None
    resolution: str | None = None
    resolved_at: str | None = None


class DecisionExport(_Flexible):
    version: int
    updated_at: str | None = None
    session: ExportSession = Field(default_factory=ExportSession)
    pending: list[PendingDecision] = Field(default_factory=list)
    resolved_recent: list[ResolvedDecision] = Field(default_factory=list)


@dataclass
class SyncResult:
    files: int = 0
    invalid: int = 0
    new_count: int = 0
    resolved: int = 0
    withdrawn_items: int = 0


def load_exports(directory: str | Path) -> tuple[list[tuple[str, DecisionExport]], int]:
    """Czyta pliki <konto>-<sesja8>.json; zwraca (poprawne eksporty, liczba odrzuconych plików)."""
    path = Path(directory)
    if not path.is_dir():
        return [], 0
    result: list[tuple[str, DecisionExport]] = []
    rejected = 0
    for file in sorted(path.glob("*.json")):
        key = file.stem
        if file.is_symlink() or not file.is_file() or not KEY_PATTERN.match(key):
            rejected += 1
            continue
        try:
            if file.stat().st_size > FILE_LIMIT_B:
                raise ValueError("plik zbyt duży")
            export_data = DecisionExport.model_validate(json.loads(file.read_text(encoding="utf-8")))
            if export_data.version != 1:
                raise ValueError(f"nieobsługiwana wersja eksportu: {export_data.version}")
        except Exception as error:  # noqa: BLE001 - dowolny błąd jednego pliku (np. zbyt głęboki JSON) = plik niepoprawny
            # W dzienniku zapisujemy tylko nazwę pliku i klasę błędu, nie treść eksportu.
            log.warning("odrzucono plik eksportu decyzji", extra={"file": file.name, "error": type(error).__name__})
            rejected += 1
            continue
        result.append((key, export_data))
    return result, rejected


def export_names(directory: str | Path) -> set[str] | None:
    """Funkcja zwraca klucze (nazwy bez rozszerzenia) wszystkich plików *.json w katalogu, niezależnie od poprawności treści.

    None = katalog nie istnieje albo nie da się go odczytać: wtedy nic nie wiadomo o plikach i niczego się nie wycofuje.
    """
    path = Path(directory)
    try:
        if not path.is_dir():
            return None
        return {file.stem for file in path.glob("*.json")}
    except OSError:
        return None


def decision_description(w: asyncpg.Record | dict[str, Any]) -> dict[str, Any]:
    result = {
        "id": w["id"], "kind": w["kind"], "title": w["title"], "summary": w["summary"], "state": w["state"],
        "pointNr": w["point_nr"], "irreversible": bool(w["irreversible"]), "account": w["account"],
        "place": w["place"], "sessionTitle": w["session_title"], "firstSeenAt": iso(w["first_seen_at"]),
    }  # fmt: skip
    return {k: v for k, v in result.items() if v is not None}


def _time(text: str | None) -> datetime | None:
    if not text:
        return None
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def resolution_instruction(w: asyncpg.Record | dict[str, Any]) -> str:
    """Funkcja zwraca polecenie do wpisania w oknie sesji (wersja 1 eksportu: rozstrzygnięcie tylko w sesji)."""
    if w["point_nr"] is not None:
        number = w["point_nr"]
        return f"nadzor-akceptuj {number}  albo  nadzor-odrzuc {number} <uwaga>"
    if w["kind"] == "plan":
        return "nadzor-akceptuj plan  albo  nadzor-odrzuc plan <uwaga>"
    identifier = str(w["decision_id"])
    return f"nadzor-akceptuj {identifier}  albo  nadzor-odrzuc {identifier} <uwaga>"


async def synchronize(pool: asyncpg.Pool, directory: str | Path, hub: EventHub | None = None) -> SyncResult:
    """Wczytuje eksporty i uzgadnia lustro w bazie; nowe oczekujące decyzje trafiają na kanał zdarzeń."""
    exports, rejected = load_exports(directory)
    result = SyncResult(files=len(exports), invalid=rejected)
    notifications: list[dict[str, Any]] = []
    for key, export_data in exports:
        partial, new_notifications = SyncResult(), []
        try:
            async with pool.acquire() as connection, connection.transaction():
                await _reconcile_file(connection, key, export_data, partial, new_notifications)
        except asyncpg.PostgresConnectionError:
            raise  # To awaria bazy, a nie błąd pliku.
        except asyncpg.PostgresError as error:
            # Transakcja pliku jest cofnięta; jeden zły plik nie blokuje pozostałych (liczony jako niepoprawny).
            log.warning("nie zapisano eksportu decyzji", extra={"file": f"{key}.json", "error": type(error).__name__})
            result.files -= 1
            result.invalid += 1
            continue
        result.new_count += partial.new_count
        result.resolved += partial.resolved
        result.withdrawn_items += partial.withdrawn_items
        notifications.extend(new_notifications)
    # Pliki, które zniknęły: oczekujące decyzje wycofane. Liczy się obecność pliku, nie poprawność jego treści —
    # ucięty (zapis w toku) albo błędny plik nie zmienia stanu swoich decyzji, a brak katalogu nie wycofuje niczego.
    present = export_names(directory)
    if present is not None:
        async with pool.acquire() as connection:
            withdrawn = await connection.execute(
                "UPDATE decisions SET state = 'withdrawn', resolved_at = now()"
                " WHERE state = 'pending' AND NOT (export_key = ANY($1::text[]))",
                list(present),
            )
            result.withdrawn_items += int(withdrawn.rsplit(" ", 1)[-1])
    if hub is not None:
        for description in notifications:
            hub.publish("decisions.pending", "system", description)
            hub.publish("notify.created", "system", {"kind": "decision", "title": description["title"], "refId": description["id"]})
    return result


async def _reconcile_file(
    connection: asyncpg.Connection, key: str, export_data: DecisionExport, result: SyncResult,
    notifications: list[dict[str, Any]],
) -> None:  # fmt: skip
    session = export_data.session
    # Blokada doradcza per plik: dwie równoległe synchronizacje (pętla obserwatora + ręczne decisions.refresh) nie
    # mogą się przeplatać na tych samych decyzjach — inaczej obie odczytują poprzedni != 'pending' i obie publikują
    # to samo powiadomienie. Blokada transakcyjna zwalnia się z COMMIT/ROLLBACK (działa też między procesami).
    await connection.execute("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", key)
    pending_identifiers: set[str] = set()
    for p in export_data.pending:
        full_id = f"{key}:{p.id}"
        pending_identifiers.add(full_id)
        previous = await connection.fetchval("SELECT state FROM decisions WHERE id = $1 FOR UPDATE", full_id)
        line = await connection.fetchrow(
            "INSERT INTO decisions (id, export_key, decision_id, session_id, account, place, session_title,"
            " session_status, kind, point_nr, title, summary, irreversible, options, state, created_at)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending',$15)"
            " ON CONFLICT (id) DO UPDATE SET session_id = EXCLUDED.session_id, account = EXCLUDED.account,"
            " place = EXCLUDED.place, session_title = EXCLUDED.session_title, session_status = EXCLUDED.session_status,"
            " kind = EXCLUDED.kind, point_nr = EXCLUDED.point_nr, title = EXCLUDED.title, summary = EXCLUDED.summary,"
            " irreversible = EXCLUDED.irreversible, options = EXCLUDED.options, state = 'pending',"
            " resolution = NULL, resolved_at = NULL, last_seen_at = now() RETURNING *",
            full_id, key, p.id, session.id, session.account, session.place,
            truncate_text(session.title or "", TITLE_LIMIT) or None, session.status, p.kind, p.point_nr,
            truncate_text(p.title or "", TITLE_LIMIT), truncate_text(p.summary or "", SUMMARY_LIMIT), p.irreversible,
            p.options, _time(p.created_at),
        )  # fmt: skip
        if previous != "pending":
            result.new_count += 1
            notifications.append(decision_description(line))
    # Oczekujące w bazie, których już nie ma w pending: rozstrzygnięte (jeśli w resolved_recent) albo wycofane.
    resolved = {r.id: r for r in export_data.resolved_recent}
    overdue = await connection.fetch(
        "SELECT id, decision_id FROM decisions WHERE export_key = $1 AND state = 'pending'", key
    )
    for z in overdue:
        if z["id"] in pending_identifiers:
            continue
        r = resolved.get(z["decision_id"])
        if r is not None:
            await connection.execute(
                "UPDATE decisions SET state = 'resolved', resolution = $2, resolved_at = coalesce($3, now())"
                " WHERE id = $1",
                z["id"], r.resolution, _time(r.resolved_at),
            )  # fmt: skip
            result.resolved += 1
        else:
            await connection.execute(
                "UPDATE decisions SET state = 'withdrawn', resolved_at = now() WHERE id = $1", z["id"]
            )
            result.withdrawn_items += 1
    # Historia: ostatnio rozstrzygnięte, których rdzeń nie widział jako oczekujących.
    for r in export_data.resolved_recent:
        await connection.execute(
            "INSERT INTO decisions (id, export_key, decision_id, session_id, account, place, session_title,"
            " session_status, kind, title, state, resolution, resolved_at)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'resolved',$11,$12) ON CONFLICT (id) DO NOTHING",
            f"{key}:{r.id}", key, r.id, session.id, session.account, session.place,
            truncate_text(session.title or "", TITLE_LIMIT) or None, session.status, r.kind or "unknown",
            truncate_text(r.title or "", TITLE_LIMIT), r.resolution, _time(r.resolved_at),
        )  # fmt: skip


async def items(pool: asyncpg.Pool, state: str | None = None, limit: int = LONG_PAGE_SIZE) -> list[asyncpg.Record]:
    return await pool.fetch(
        "SELECT * FROM decisions WHERE ($1::text IS NULL OR state = $1)"
        " ORDER BY (state = 'pending') DESC, first_seen_at DESC LIMIT $2",
        state, max(1, min(limit, 500)),
    )  # fmt: skip

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
