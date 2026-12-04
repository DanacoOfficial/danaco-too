# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

ODSWIEZANIE_LAST_SEEN_S = 60
KANAL_ODWOLAN = "too_revoke"  # pg_notify przy odwołaniu urządzenia: nasłuch w revocations.py zamyka strumienie we wszystkich procesach


def _urzadzenie(w: asyncpg.Record) -> Device:
    return Device(
        id=str(w["id"]), type=w["type"], name=w["name"], level=w["level"], role=w["role"],
        public_key=w["public_key"], revoked_at=w["revoked_at"],
    )  # fmt: skip


def opis_urzadzenia(w: asyncpg.Record) -> dict[str, Any]:
    """Wpis rejestru dla klienta (DeviceInfo) — bez klucza publicznego."""
    return {
        "deviceId": str(w["id"]), "name": w["name"], "deviceType": w["type"], "level": w["level"],
        "createdAt": iso(w["created_at"]), "lastSeen": iso(w["last_seen"]), "revokedAt": iso(w["revoked_at"]),
    }  # fmt: skip


class DeviceService:
    def __init__(self, pula: asyncpg.Pool, konfiguracja: Config, hub: EventHub) -> None:
        self.pula = pula
        self.konfiguracja = konfiguracja
        self.hub = hub
        self.limiter_kodow = auth.RateLimiter(konfiguracja.pairing_failures_per_10min, 600)
        # ograniczanie wpisów audytu błędów anonimowych (api.py): najwyżej jeden na sekundę + licznik pominiętych
        self.ostatni_blad_rejestracji = 0.0
        self.pominiete_bledy_rejestracji = 0
        self.pominiete_bledy_uwierzytelnienia = 0

    # --- kody rejestracji -------------------------------------------------------------------------------------

    async def create_pairing_code(self, created_by: str) -> tuple[str, datetime]:
        """Tworzy kod jednorazowy (10 znaków, 10 minut); w bazie tylko skrót."""
        kod = auth.nowy_kod_rejestracji()
        wygasa = datetime.now(UTC) + timedelta(seconds=self.konfiguracja.pairing_ttl_s)
        await self.pula.execute(
            "INSERT INTO pairing_codes (code_hash, expires_at, created_by) VALUES ($1, $2, $3)",
            auth.skrot_kodu(kod), wygasa, created_by,
        )  # fmt: skip
        return kod, wygasa

    async def register(
        self, kod: str, nazwa: str, typ: str, klucz_publiczny: str, atestacja: list[str] | None
    ) -> asyncpg.Record:
        """Rejestruje urządzenie kodem jednorazowym (atomowo: zużycie kodu + wpis w rejestrze)."""
        if self.limiter_kodow.zablokowany():
            raise ApiError("E_RATE_LIMITED")
        auth.dekoduj_klucz_publiczny(klucz_publiczny)  # E_BAD_REQUEST przy złym kluczu
        poziom = "browser" if typ == "browser" else "full"
        skrot = auth.skrot_kodu(kod)
        async with self.pula.acquire() as polaczenie, polaczenie.transaction():
            wiersz = await polaczenie.fetchrow(
                "SELECT used_at, expires_at FROM pairing_codes WHERE code_hash = $1 FOR UPDATE", skrot
            )
            if wiersz is None or wiersz["used_at"] is not None:
                self.limiter_kodow.zapisz()
                raise ApiError("E_PAIRING_CODE_INVALID")
            if wiersz["expires_at"] <= datetime.now(UTC):
                self.limiter_kodow.zapisz()
                raise ApiError("E_PAIRING_CODE_EXPIRED")
            try:
                urzadzenie = await polaczenie.fetchrow(
                    "INSERT INTO devices (type, name, public_key, level) VALUES ($1, $2, $3, $4) RETURNING *",
                    typ, nazwa.strip()[:80], klucz_publiczny, poziom,
                )  # fmt: skip
            except asyncpg.UniqueViolationError as blad:
                raise ApiError("E_CONFLICT", "Ten klucz publiczny jest już zarejestrowany.") from blad
            await polaczenie.execute(
                "UPDATE pairing_codes SET used_at = now(), device_id = $2 WHERE code_hash = $1",
                skrot, urzadzenie["id"],
            )  # fmt: skip
        return urzadzenie

    # --- odczyt i weryfikacja ----------------------------------------------------------------------------------

    async def get(self, device_id: str) -> asyncpg.Record | None:
        try:
            identyfikator = uuid.UUID(device_id)
        except ValueError:
            return None
        return await self.pula.fetchrow("SELECT * FROM devices WHERE id = $1", identyfikator)

    async def list(self, include_revoked: bool = True) -> list[asyncpg.Record]:
        return await self.pula.fetch(
            "SELECT * FROM devices WHERE ($1 OR revoked_at IS NULL) ORDER BY created_at", include_revoked
        )

    async def authenticate(self, request: Request) -> Device:
        """Weryfikuje podpisane żądanie: okno czasu, urządzenie, podpis, jednorazowy nonce."""
        naglowki = request.headers
        try:
            device_id = naglowki["x-too-device"]
            czas = int(naglowki["x-too-timestamp"])
            nonce = naglowki["x-too-nonce"]
            podpis = naglowki["x-too-signature"]
        except (KeyError, ValueError) as blad:
            raise ApiError("E_UNAUTHORIZED", "Brak nagłówków podpisu urządzenia (X-Too-*).") from blad
        if not auth.WZORZEC_NONCE.match(nonce):
            raise ApiError("E_UNAUTHORIZED", "Nieprawidłowy nonce żądania.")
        if abs(auth.czas_unix() - czas) > self.konfiguracja.signature_window_s:
            raise ApiError("E_UNAUTHORIZED", "Znacznik czasu żądania poza dozwolonym oknem.")
        wiersz = await self.get(device_id)
        if wiersz is None:
            raise ApiError("E_UNAUTHORIZED")
        if wiersz["revoked_at"] is not None:
            raise ApiError("E_DEVICE_REVOKED")
        cialo = await request.body()
        cel = _cel_zadania(request)
        if not auth.sprawdz_podpis(
            wiersz["public_key"], auth.tekst_zadania(request.method, cel, cialo, czas, nonce, device_id), podpis
        ):
            raise ApiError("E_UNAUTHORIZED", "Podpis żądania jest nieprawidłowy.")
        await self.zuzyj_nonce(wiersz["id"], nonce)
        await self._dotknij(wiersz)
        return _urzadzenie(wiersz)

    async def authenticate_registration(self, request: Request, klucz_publiczny: str) -> None:
        """Rejestracja: dowód posiadania klucza z ciała — podpis żądania tym kluczem (deviceId = `register`)."""
        naglowki = request.headers
        try:
            czas = int(naglowki["x-too-timestamp"])
            nonce = naglowki["x-too-nonce"]
            podpis = naglowki["x-too-signature"]
        except (KeyError, ValueError) as blad:
            raise ApiError("E_UNAUTHORIZED", "Rejestracja wymaga podpisu żądania rejestrowanym kluczem.") from blad
        if not auth.WZORZEC_NONCE.match(nonce) or abs(auth.czas_unix() - czas) > self.konfiguracja.signature_window_s:
            raise ApiError("E_UNAUTHORIZED", "Nonce lub znacznik czasu żądania nieprawidłowy.")
        tekst = auth.tekst_zadania(request.method, _cel_zadania(request), await request.body(), czas, nonce,
                                   auth.REJESTRACJA)  # fmt: skip
        if not auth.sprawdz_podpis(klucz_publiczny, tekst, podpis):
            raise ApiError("E_UNAUTHORIZED", "Podpis rejestracji jest nieprawidłowy.")
        await self.zuzyj_nonce(uuid.UUID(auth.identyfikator_nonce_rejestracji(klucz_publiczny)), nonce)

    async def zuzyj_nonce(self, device_id: uuid.UUID, nonce: str) -> None:
        """Zapisuje nonce; powtórzenie = E_REPLAY."""
        wygasa = datetime.now(UTC) + timedelta(seconds=self.konfiguracja.nonce_ttl_s)
        wstawiono = await self.pula.fetchval(
            "INSERT INTO request_nonces (device_id, nonce, expires_at) VALUES ($1, $2, $3)"
            " ON CONFLICT DO NOTHING RETURNING 1",
            device_id, nonce, wygasa,
        )  # fmt: skip
        if not wstawiono:
            raise ApiError("E_REPLAY")

    async def _dotknij(self, wiersz: asyncpg.Record) -> None:
        ostatnio = wiersz["last_seen"]
        if ostatnio is None or (datetime.now(UTC) - ostatnio).total_seconds() > ODSWIEZANIE_LAST_SEEN_S:
            await self.pula.execute("UPDATE devices SET last_seen = now() WHERE id = $1", wiersz["id"])

    # --- zmiany ------------------------------------------------------------------------------------------------

    async def rotate_key(self, device: Device, nowy_klucz: str, dowod: str) -> asyncpg.Record:
        """Odświeżenie klucza: dowód posiadania nowego klucza (podpis nad deviceId i nowym kluczem)."""
        auth.dekoduj_klucz_publiczny(nowy_klucz)
        if nowy_klucz == device.public_key:
            raise ApiError("E_BAD_REQUEST", "Nowy klucz jest taki sam jak dotychczasowy.")
        if not auth.sprawdz_podpis(nowy_klucz, auth.tekst_rotacji(device.id, nowy_klucz), dowod):
            raise ApiError("E_UNAUTHORIZED", "Dowód posiadania nowego klucza jest nieprawidłowy.")
        try:
            wiersz = await self.pula.fetchrow(
                "UPDATE devices SET public_key = $2, key_rotated_at = now() WHERE id = $1 AND revoked_at IS NULL"
                " RETURNING *",
                uuid.UUID(device.id), nowy_klucz,
            )  # fmt: skip
        except asyncpg.UniqueViolationError as blad:
            raise ApiError("E_CONFLICT", "Ten klucz publiczny jest już używany.") from blad
        if wiersz is None:
            raise ApiError("E_DEVICE_REVOKED")
        return wiersz

    async def revoke(self, device_id: str, by: str) -> asyncpg.Record:
        """Odwołanie urządzenia: unieważnia klucz, anuluje oczekujące zatwierdzenia i kody, zamyka strumienie."""
        try:
            identyfikator = uuid.UUID(device_id)
        except ValueError as blad:
            raise ApiError("E_NOT_FOUND") from blad
        # Kanoniczna postać identyfikatora: actor w jobs, payload pg_notify i klucz subskrypcji w hub muszą pasować do
        # zapisanego device:<uuid>, niezależnie od formatu wejścia (wielkie litery, nawiasy, urn:).
        device_id = str(identyfikator)
        async with self.pula.acquire() as polaczenie, polaczenie.transaction():
            wiersz = await polaczenie.fetchrow(
                "UPDATE devices SET revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, $2),"
                " role = 'none' WHERE id = $1 RETURNING *",
                identyfikator, by,
            )  # fmt: skip
            if wiersz is None:
                raise ApiError("E_NOT_FOUND")
            actor = f"device:{device_id}"
            # zadania urządzenia i zatwierdzone przez nie (także już zaplanowane z opóźnieniem) nie wykonają się
            anulowane = await polaczenie.fetch(
                "UPDATE jobs SET state = 'rejected', decided_by = $2, decided_at = now(), finished_at = now()"
                " WHERE state IN ('pending_approval', 'queued') AND (created_by = $1 OR decided_by = $1) RETURNING id",
                actor, by,
            )  # fmt: skip
            if anulowane:
                await polaczenie.execute(
                    "UPDATE mail_drafts SET state = 'cancelled'"
                    " WHERE state IN ('pending_approval', 'scheduled') AND job_id = ANY($1::bigint[])",
                    [int(w["id"]) for w in anulowane],
                )  # fmt: skip
            await polaczenie.execute(
                "UPDATE pairing_codes SET expires_at = least(expires_at, now())"
                " WHERE used_at IS NULL AND created_by = $1",
                actor,
            )  # fmt: skip
            await polaczenie.execute(
                "UPDATE outbox SET state = 'cancelled' WHERE state = 'pending' AND device_id = $1", identyfikator
            )
            # po zatwierdzeniu transakcji powiadamia wszystkie procesy rdzenia (CLI administracyjne, drugi proces API)
            await polaczenie.execute("SELECT pg_notify($1, $2)", KANAL_ODWOLAN, device_id)
        self.hub.disconnect_device(device_id)
        return wiersz


def _cel_zadania(request: Request) -> str:
    """Cel żądania dokładnie jak w linii żądania: ścieżka (zakodowana) + ewentualne zapytanie."""
    surowa = request.scope.get("raw_path")
    sciezka = surowa.decode("latin-1") if surowa else request.url.path
    zapytanie = request.scope.get("query_string", b"").decode("latin-1")
    return f"{sciezka}?{zapytanie}" if zapytanie else sciezka
