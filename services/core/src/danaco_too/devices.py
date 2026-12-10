# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/devices.py
# Responsibility:   Implements devices.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Rejestr urządzeń: kody rejestracji, rejestracja, odświeżenie klucza, odwołanie, weryfikacja żądań (decyzja „Uwierzytelnienie urządzeń”)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg
from starlette.requests import Request

from . import auth
from .config import Config
from .db import iso
from .errors import ApiError
from .hub import EventHub
from .models import Device

REFRESHING_LAST_SEEN_S = 60
CHANNEL_REVOCATIONS = "too_revoke"  # `pg_notify` przy odwołaniu urządzenia: nasłuch w revocations.py zamyka strumienie we wszystkich procesach.


def _device(w: asyncpg.Record) -> Device:
    return Device(
        id=str(w["id"]), type=w["type"], name=w["name"], level=w["level"], role=w["role"],
        public_key=w["public_key"], revoked_at=w["revoked_at"],
    )  # fmt: skip


def device_description(w: asyncpg.Record) -> dict[str, Any]:
    """Funkcja zwraca wpis rejestru dla klienta (DeviceInfo) — bez klucza publicznego."""
    return {
        "deviceId": str(w["id"]), "name": w["name"], "deviceType": w["type"], "level": w["level"],
        "createdAt": iso(w["created_at"]), "lastSeen": iso(w["last_seen"]), "revokedAt": iso(w["revoked_at"]),
    }  # fmt: skip


class DeviceService:
    def __init__(self, pool: asyncpg.Pool, configuration: Config, hub: EventHub) -> None:
        self.pool = pool
        self.configuration = configuration
        self.hub = hub
        self.code_limiter = auth.RateLimiter(configuration.pairing_failures_per_10min, 600)
        self.signature_limiter = auth.KeyedRateLimiter(configuration.authentication_failures_per_min, 60)
        # Pola ograniczają wpisy audytu błędów anonimowych (api.py): najwyżej jeden na sekundę plus licznik pominiętych.
        self.last_registration_error = 0.0
        self.skipped_registration_errors = 0
        self.skipped_authentication_errors = 0

    # Ta sekcja dotyczy tematu: kody rejestracji.

    async def create_pairing_code(self, created_by: str) -> tuple[str, datetime]:
        """Tworzy kod jednorazowy (10 znaków, 10 minut); w bazie tylko skrót."""
        code = auth.new_registration_code()
        expires = datetime.now(UTC) + timedelta(seconds=self.configuration.pairing_ttl_s)
        await self.pool.execute(
            "INSERT INTO pairing_codes (code_hash, expires_at, created_by) VALUES ($1, $2, $3)",
            auth.code_hash(code), expires, created_by,
        )  # fmt: skip
        return code, expires

    async def register(
        self, code: str, name: str, kind: str, public_key: str, attestation: list[str] | None
    ) -> asyncpg.Record:
        """Rejestruje urządzenie kodem jednorazowym (atomowo: zużycie kodu + wpis w rejestrze)."""
        if self.code_limiter.locked() and not await self.code_active(code):
            raise ApiError("E_RATE_LIMITED")
        auth.decode_public_key(public_key)  # Zły klucz daje E_BAD_REQUEST.
        level = "browser" if kind == "browser" else "full"
        hash_value = auth.code_hash(code)
        async with self.pool.acquire() as connection, connection.transaction():
            line = await connection.fetchrow(
                "SELECT used_at, expires_at FROM pairing_codes WHERE code_hash = $1 FOR UPDATE", hash_value
            )
            if line is None or line["used_at"] is not None:
                self.code_limiter.record()
                raise ApiError("E_PAIRING_CODE_INVALID")
            if line["expires_at"] <= datetime.now(UTC):
                self.code_limiter.record()
                raise ApiError("E_PAIRING_CODE_EXPIRED")
            try:
                device = await connection.fetchrow(
                    "INSERT INTO devices (type, name, public_key, level) VALUES ($1, $2, $3, $4) RETURNING *",
                    kind, name.strip()[:80], public_key, level,
                )  # fmt: skip
            except asyncpg.UniqueViolationError as error:
                raise ApiError("E_CONFLICT", "Ten klucz publiczny jest już zarejestrowany.") from error
            await connection.execute(
                "UPDATE pairing_codes SET used_at = now(), device_id = $2 WHERE code_hash = $1",
                hash_value, device["id"],
            )  # fmt: skip
        return device

    async def code_active(self, code: str) -> bool:
        """Sprawdza bez zmian w bazie, czy kod istnieje, nie został użyty i nie wygasł.

        Limit nieudanych prób blokuje zgadywanie, ale nie odbiera rejestracji posiadaczowi ważnego kodu wydanego przez
        rdzeń. Przestrzeń kodów ma 2^50 wartości, więc odpowiedź limitu nie daje zgadującemu użytecznej przewagi.
        """
        value = await self.pool.fetchval(
            "SELECT 1 FROM pairing_codes WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()",
            auth.code_hash(code),
        )
        return value is not None

    # Ta sekcja dotyczy tematu: odczyt i weryfikacja.

    async def get(self, device_id: str) -> asyncpg.Record | None:
        try:
            identifier = uuid.UUID(device_id)
        except ValueError:
            return None
        return await self.pool.fetchrow("SELECT * FROM devices WHERE id = $1", identifier)

    async def list(self, include_revoked: bool = True) -> list[asyncpg.Record]:
        return await self.pool.fetch(
            "SELECT * FROM devices WHERE ($1 OR revoked_at IS NULL) ORDER BY created_at", include_revoked
        )

    async def authenticate(self, request: Request) -> Device:
        """Weryfikuje podpisane żądanie i ogranicza szybkość nieudanych prób dla deklarowanego urządzenia.

        Po przekroczeniu limitu nieudane żądanie dostaje E_RATE_LIMITED zamiast E_UNAUTHORIZED. Poprawnie podpisane
        żądanie przechodzi także w czasie blokady, więc zalew obcymi podpisami nie odcina prawdziwego urządzenia.
        """
        key = request.headers.get("x-too-device", "")[:64]
        try:
            return await self._authenticate(request)
        except ApiError as error:
            # Żądanie bez nagłówka urządzenia jest odrzucane przed zapytaniem do bazy, więc nie podlega limitowi i dostaje 401.
            if error.code != "E_UNAUTHORIZED" or not key:
                raise
            locked = self.signature_limiter.locked(key)
            self.signature_limiter.record(key)
            if locked:
                raise ApiError("E_RATE_LIMITED") from error
            raise

    async def _authenticate(self, request: Request) -> Device:
        """Weryfikuje podpisane żądanie: okno czasu, urządzenie, podpis, jednorazowy nonce."""
        headers = request.headers
        try:
            device_id = headers["x-too-device"]
            time = int(headers["x-too-timestamp"])
            nonce = headers["x-too-nonce"]
            signature = headers["x-too-signature"]
        except (KeyError, ValueError) as error:
            raise ApiError("E_UNAUTHORIZED", "Brak nagłówków podpisu urządzenia (X-Too-*).") from error
        if not auth.NONCE_PATTERN.match(nonce):
            raise ApiError("E_UNAUTHORIZED", "Nieprawidłowy nonce żądania.")
        if abs(auth.unix_time() - time) > self.configuration.signature_window_s:
            raise ApiError("E_UNAUTHORIZED", "Znacznik czasu żądania poza dozwolonym oknem.")
        line = await self.get(device_id)
        if line is None:
            raise ApiError("E_UNAUTHORIZED")
        if line["revoked_at"] is not None:
            raise ApiError("E_DEVICE_REVOKED")
        body = await request.body()
        target = _task_target(request)
        if not auth.verify_signature(
            line["public_key"], auth.request_text(request.method, target, body, time, nonce, device_id), signature
        ):
            raise ApiError("E_UNAUTHORIZED", "Podpis żądania jest nieprawidłowy.")
        await self.consume_nonce(line["id"], nonce)
        await self._touch(line)
        return _device(line)

    async def authenticate_registration(self, request: Request, public_key: str) -> None:
        """Rejestracja wymaga dowodu posiadania klucza z ciała — podpisu żądania tym kluczem (deviceId = `register`)."""
        headers = request.headers
        try:
            time = int(headers["x-too-timestamp"])
            nonce = headers["x-too-nonce"]
            signature = headers["x-too-signature"]
        except (KeyError, ValueError) as error:
            raise ApiError("E_UNAUTHORIZED", "Rejestracja wymaga podpisu żądania rejestrowanym kluczem.") from error
        if not auth.NONCE_PATTERN.match(nonce) or abs(auth.unix_time() - time) > self.configuration.signature_window_s:
            raise ApiError("E_UNAUTHORIZED", "Nonce lub znacznik czasu żądania nieprawidłowy.")
        text = auth.request_text(request.method, _task_target(request), await request.body(), time, nonce,
                                   auth.REGISTRATION)  # fmt: skip
        if not auth.verify_signature(public_key, text, signature):
            raise ApiError("E_UNAUTHORIZED", "Podpis rejestracji jest nieprawidłowy.")
        await self.consume_nonce(uuid.UUID(auth.registration_nonce_identifier(public_key)), nonce)

    async def consume_nonce(self, device_id: uuid.UUID, nonce: str) -> None:
        """Zapisuje nonce; powtórzenie = E_REPLAY."""
        expires = datetime.now(UTC) + timedelta(seconds=self.configuration.nonce_ttl_s)
        inserted = await self.pool.fetchval(
            "INSERT INTO request_nonces (device_id, nonce, expires_at) VALUES ($1, $2, $3)"
            " ON CONFLICT DO NOTHING RETURNING 1",
            device_id, nonce, expires,
        )  # fmt: skip
        if not inserted:
            raise ApiError("E_REPLAY")

    async def _touch(self, line: asyncpg.Record) -> None:
        recently = line["last_seen"]
        if recently is None or (datetime.now(UTC) - recently).total_seconds() > REFRESHING_LAST_SEEN_S:
            await self.pool.execute("UPDATE devices SET last_seen = now() WHERE id = $1", line["id"])

    # Ta sekcja dotyczy tematu: zmiany.

    async def rotate_key(self, device: Device, new_key: str, evidence: str) -> asyncpg.Record:
        """Odświeżenie klucza wymaga dowodu posiadania nowego klucza (podpis nad deviceId i nowym kluczem)."""
        auth.decode_public_key(new_key)
        if new_key == device.public_key:
            raise ApiError("E_BAD_REQUEST", "Nowy klucz jest taki sam jak dotychczasowy.")
        if not auth.verify_signature(new_key, auth.rotation_text(device.id, new_key), evidence):
            raise ApiError("E_UNAUTHORIZED", "Dowód posiadania nowego klucza jest nieprawidłowy.")
        try:
            line = await self.pool.fetchrow(
                "UPDATE devices SET public_key = $2, key_rotated_at = now() WHERE id = $1 AND revoked_at IS NULL"
                " RETURNING *",
                uuid.UUID(device.id), new_key,
            )  # fmt: skip
        except asyncpg.UniqueViolationError as error:
            raise ApiError("E_CONFLICT", "Ten klucz publiczny jest już używany.") from error
        if line is None:
            raise ApiError("E_DEVICE_REVOKED")
        return line

    async def revoke(self, device_id: str, by: str) -> asyncpg.Record:
        """Odwołanie urządzenia: unieważnia klucz, anuluje oczekujące zatwierdzenia i kody, zamyka strumienie."""
        try:
            identifier = uuid.UUID(device_id)
        except ValueError as error:
            raise ApiError("E_NOT_FOUND") from error
        # Kanoniczna postać identyfikatora: actor w jobs, payload pg_notify i klucz subskrypcji w hub muszą pasować do
        # zapisanego device:<uuid>, niezależnie od formatu wejścia (wielkie litery, nawiasy, urn:).
        device_id = str(identifier)
        async with self.pool.acquire() as connection, connection.transaction():
            line = await connection.fetchrow(
                "UPDATE devices SET revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, $2),"
                " role = 'none' WHERE id = $1 RETURNING *",
                identifier, by,
            )  # fmt: skip
            if line is None:
                raise ApiError("E_NOT_FOUND")
            actor = f"device:{device_id}"
            # Zadania urządzenia i zatwierdzone przez nie (także już zaplanowane z opóźnieniem) nie wykonają się.
            cancelled = await connection.fetch(
                "UPDATE jobs SET state = 'rejected', decided_by = $2, decided_at = now(), finished_at = now()"
                " WHERE state IN ('pending_approval', 'queued') AND (created_by = $1 OR decided_by = $1) RETURNING id",
                actor, by,
            )  # fmt: skip
            if cancelled:
                await connection.execute(
                    "UPDATE mail_drafts SET state = 'cancelled'"
                    " WHERE state IN ('pending_approval', 'scheduled') AND job_id = ANY($1::bigint[])",
                    [int(w["id"]) for w in cancelled],
                )  # fmt: skip
            await connection.execute(
                "UPDATE pairing_codes SET expires_at = least(expires_at, now())"
                " WHERE used_at IS NULL AND created_by = $1",
                actor,
            )  # fmt: skip
            await connection.execute(
                "UPDATE outbox SET state = 'cancelled' WHERE state = 'pending' AND device_id = $1", identifier
            )
            # Po zatwierdzeniu transakcji powiadamia wszystkie procesy rdzenia (CLI administracyjne, drugi proces API).
            await connection.execute("SELECT pg_notify($1, $2)", CHANNEL_REVOCATIONS, device_id)
        self.hub.disconnect_device(device_id)
        return line


def _task_target(request: Request) -> str:
    """Cel żądania jest dokładnie taki jak w linii żądania: ścieżka (zakodowana) plus ewentualne zapytanie."""
    raw = request.scope.get("raw_path")
    path = raw.decode("latin-1") if raw else request.url.path
    query = request.scope.get("query_string", b"").decode("latin-1")
    return f"{path}?{query}" if query else path

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
