# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/access_vault.py
# Responsibility:   Implements access_vault.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Moduł „Dostępy”: sejf poświadczeń Danaco Official (menedżer haseł z automatycznym użyciem przez asystenta).

Wartości sekretne są zapisane wyłącznie jako AES-256-GCM w kolumnie `credentials.encrypted_payload`; klucz leży poza
bazą w pliku (`credentials_key_file`, 0640 root:danaco-too, tworzy go `python -m danaco_too.admin init-credentials-key`).
Dane dodatkowe uwierzytelnione (AAD) = `id|kind|name`, więc zaszyfrowanej wartości nie da się podmienić między wierszami.
Wartości nigdy nie trafiają do dziennika, audytu ani odpowiedzi API — API zwraca tylko jawny opis (`scope`).
Do wartości dostęp ma wyłącznie `PrivilegeBroker` (privilege_broker.py).
"""

from __future__ import annotations

import base64
import binascii
import json
import os
import re
import secrets
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import asyncpg
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .constants import PASSWORD_LIMIT
from .db import iso
from .errors import ApiError

FORMAT_VERSION = b"\x01"
KEY_LENGTH = 32
LENGTH_NONCE = 12
NAME_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._@\-]{0,119}$")
HOST_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.\-:]{0,252}$")
USER_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_.\-]{0,63}$")
SSH_KEY_LIMIT = 16_000


# --- szyfrowanie ------------------------------------------------------------------------------------------------------


def new_key_b64() -> str:
    """Nowy klucz 256 bitów w Base64 (do pliku credentials.key)."""
    return base64.b64encode(secrets.token_bytes(KEY_LENGTH)).decode("ascii")


def load_key(path: str | Path) -> bytes:
    """Klucz z pliku (Base64, 32 bajty); brak, brak uprawnień albo zły format = E_CREDENTIAL_KEY_UNAVAILABLE."""
    try:
        raw = base64.b64decode(Path(path).read_text(encoding="ascii").strip(), validate=True)
    except (OSError, ValueError, binascii.Error) as error:  # w komunikacie ani w dzienniku nie ma zawartości pliku
        raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE") from error
    if len(raw) != KEY_LENGTH:
        raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE")
    return raw


def aad_data(access_id: str, kind: str, name: str) -> bytes:
    return f"{access_id}|{kind}|{name}".encode()


class Cipher:
    """AES-256-GCM: wersja formatu (1 B) ‖ nonce (12 B) ‖ szyfrogram z tagiem."""

    def __init__(self, key: bytes) -> None:
        if len(key) != KEY_LENGTH:
            raise ValueError("klucz musi mieć 32 bajty")
        self._aes = AESGCM(key)

    def encrypt(self, value: dict[str, Any], aad: bytes) -> bytes:
        nonce = os.urandom(LENGTH_NONCE)
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return FORMAT_VERSION + nonce + self._aes.encrypt(nonce, text, aad)

    def decrypt(self, blob: bytes, aad: bytes) -> dict[str, Any]:
        if len(blob) < 1 + LENGTH_NONCE + 16 or blob[:1] != FORMAT_VERSION:
            raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE", "Zaszyfrowana wartość dostępu jest nieczytelna.")
        try:
            text = self._aes.decrypt(blob[1 : 1 + LENGTH_NONCE], blob[1 + LENGTH_NONCE :], aad)
        except Exception as error:  # zły klucz albo naruszona wartość; bez szczegółów
            raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE", "Zaszyfrowana wartość dostępu jest nieczytelna.") from error
        return json.loads(text)


# --- rodzaje dostępów -------------------------------------------------------------------------------------------------


def _invalid(*fields: str) -> ApiError:
    return ApiError("E_BAD_REQUEST", "Nieprawidłowe pola: " + ", ".join(sorted(fields)))


def _text(secret: dict[str, Any], field: str, *, maximum: int = PASSWORD_LIMIT, required: bool = True) -> str | None:
    value = secret.get(field)
    if value is None:
        if required:
            raise _invalid(f"secret.{field}")
        return None
    if not isinstance(value, str) or not 1 <= len(value) <= maximum or "\x00" in value:
        raise _invalid(f"secret.{field}")
    return value


def _only(secret: Any, allowed: set[str]) -> dict[str, Any]:
    if not isinstance(secret, dict):
        raise _invalid("secret")
    foreign_items = set(secret) - allowed
    if foreign_items:
        raise _invalid(*(f"secret.{k}" for k in foreign_items))
    return secret


Validator = Callable[[str, Any], tuple[dict[str, Any], dict[str, Any]]]  # (nazwa, secret) -> (payload, scope)


def _mail(name: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _only(secret, {"password", "user"})
    password = _text(secret, "password")
    user = _text(secret, "user", maximum=200, required=False) or name
    return {"password": password, "user": user}, {"mailbox": name}


def _computer(name: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _only(secret, {"host", "user", "port", "privateKey", "password"})
    host, user = _text(secret, "host", maximum=253), _text(secret, "user", maximum=64)
    if not HOST_PATTERN.match(host or ""):
        raise _invalid("secret.host")
    if not USER_PATTERN.match(user or ""):
        raise _invalid("secret.user")
    port = secret.get("port", 22)
    if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
        raise _invalid("secret.port")
    key = _text(secret, "privateKey", maximum=SSH_KEY_LIMIT, required=False)
    password = _text(secret, "password", required=False)
    if (key is None) == (password is None):
        raise _invalid("secret.privateKey", "secret.password")  # dokładnie jedno z dwóch
    payload: dict[str, Any] = {"host": host, "user": user, "port": port}
    if key is not None:
        if "PRIVATE KEY" not in key:
            raise _invalid("secret.privateKey")
        payload["privateKey"] = key.replace("\r\n", "\n").rstrip("\n") + "\n"
    else:
        payload["password"] = password
    return payload, {"host": host, "user": user, "port": port, "auth": "key" if key is not None else "password"}


def _sudo(name: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _only(secret, {"server", "password", "sshTarget"})
    server = _text(secret, "server", maximum=120, required=False) or name
    if server != name:
        raise _invalid("secret.server")
    target = _text(secret, "sshTarget", maximum=253, required=False) or server
    if not HOST_PATTERN.match(target):
        raise _invalid("secret.sshTarget")
    scope: dict[str, Any] = {"server": server}
    if target != server:
        scope["sshTarget"] = target
    return {"server": server, "password": _text(secret, "password")}, scope


def _session(name: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _only(secret, {"password"})
    return {"password": _text(secret, "password")}, {}


@dataclass(frozen=True)
class AccessKind:
    name: str
    description: str
    validate: Validator = field(repr=False)


KINDS: dict[str, AccessKind] = {
    r.name: r
    for r in (
        AccessKind("mail_app_password", "Hasło aplikacji skrzynki Stalwart (JMAP)", _mail),
        AccessKind("computer_tunnel", "Tunel SSH do komputera (adres, użytkownik, klucz albo hasło)", _computer),
        AccessKind("server_sudo", "Hasło sudo na serwerze", _sudo),
        AccessKind("session_password", "Hasło odblokowujące sesję Code CLI", _session),
    )
}


# --- sejf -------------------------------------------------------------------------------------------------------------


def access_description(w: asyncpg.Record | dict[str, Any]) -> dict[str, Any]:
    """Jawny opis dostępu (bez wartości sekretnych)."""
    scope = w["scope"]
    if isinstance(scope, str):
        scope = json.loads(scope)
    description: dict[str, Any] = {
        "id": str(w["id"]), "kind": w["kind"], "name": w["name"], "scope": scope or {},
        "state": "revoked" if w["revoked_at"] is not None else "active", "createdAt": iso(w["created_at"]),
    }  # fmt: skip
    if w["revoked_at"] is not None:
        description["revokedAt"] = iso(w["revoked_at"])
    if w["last_used_at"] is not None:
        description["lastUsedAt"] = iso(w["last_used_at"])
    return description


@dataclass(frozen=True)
class AccessRead:
    """Odszyfrowany dostęp — tylko dla brokera; repr nie pokazuje wartości."""

    id: str
    kind: str
    name: str
    scope: dict[str, Any]
    payload: dict[str, Any] = field(repr=False)


class Vault:
    def __init__(self, pool: asyncpg.Pool, key_path: str = "", *, cipher: Cipher | None = None) -> None:
        self.pool = pool
        self.key_path = key_path
        self._cipher = cipher

    def cipher(self) -> Cipher:
        """Klucz wczytywany przy pierwszym użyciu (usługa startuje także bez klucza; wtedy sejf zwraca 503)."""
        if self._cipher is None:
            self._cipher = Cipher(load_key(self.key_path))
        return self._cipher

    async def items(self) -> list[dict[str, Any]]:
        lines = await self.pool.fetch("SELECT * FROM credentials ORDER BY created_at DESC, id")
        return [access_description(w) for w in lines]

    async def description(self, access_id: str) -> dict[str, Any]:
        return access_description(await self._row(access_id))

    async def _row(self, access_id: str) -> asyncpg.Record:
        try:
            identifier = uuid.UUID(access_id)
        except ValueError as error:
            raise ApiError("E_NOT_FOUND") from error
        line = await self.pool.fetchrow("SELECT * FROM credentials WHERE id = $1", identifier)
        if line is None:
            raise ApiError("E_NOT_FOUND")
        return line

    async def add(self, kind: str, name: str, secret: Any, actor: str) -> dict[str, Any]:
        definition = KINDS.get(kind)
        if definition is None:
            raise _invalid("kind")
        if not NAME_PATTERN.match(name or ""):
            raise _invalid("name")
        payload, scope = definition.validate(name, secret)
        cipher = self.cipher()  # brak klucza = E_CREDENTIAL_KEY_UNAVAILABLE, zanim cokolwiek trafi do bazy
        identifier = uuid.uuid4()
        blob = cipher.encrypt(payload, aad_data(str(identifier), kind, name))
        try:
            line = await self.pool.fetchrow(
                "INSERT INTO credentials (id, kind, name, scope, encrypted_payload, created_by)"
                " VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
                identifier, kind, name, scope, blob, actor[:200],
            )  # fmt: skip
        except asyncpg.UniqueViolationError as error:
            raise ApiError("E_CONFLICT", "Dostęp tego rodzaju o tej nazwie już istnieje. Najpierw odwołaj istniejący dostęp.") from error
        return access_description(line)

    async def revoke(self, access_id: str) -> tuple[dict[str, Any], bool]:
        """Odwołanie natychmiastowe: wartość jest nadpisywana pustą (nieodwracalnie). Zwraca (opis, czy_zmieniono)."""
        line = await self._row(access_id)
        changed = await self.pool.fetchrow(
            "UPDATE credentials SET revoked_at = now(), encrypted_payload = '\\x'::bytea"
            " WHERE id = $1 AND revoked_at IS NULL RETURNING *",
            line["id"],
        )  # fmt: skip
        if changed is None:
            return access_description(await self._row(access_id)), False
        return access_description(changed), True

    async def _active_row(self, kind: str, name: str) -> asyncpg.Record:
        line = await self.pool.fetchrow(
            "SELECT * FROM credentials WHERE kind = $1 AND name = $2 AND revoked_at IS NULL", kind, name
        )
        if line is None:
            revoked = await self.pool.fetchval(
                "SELECT 1 FROM credentials WHERE kind = $1 AND name = $2 AND revoked_at IS NOT NULL LIMIT 1", kind, name
            )
            if revoked:
                raise ApiError("E_CREDENTIAL_REVOKED")
            raise ApiError("E_NOT_FOUND", "Brak aktywnego dostępu o tej nazwie w sejfie.")
        return line

    async def read_active(self, kind: str, name: str) -> AccessRead:
        """Odszyfrowany aktywny dostęp (tylko broker). Brak = E_NOT_FOUND; wyłącznie odwołane = E_CREDENTIAL_REVOKED."""
        return self._decrypt(await self._active_row(kind, name))

    async def active_scope(self, kind: str, name: str) -> dict[str, Any]:
        """Jawny zakres (`scope`) aktywnego dostępu bez odszyfrowywania wartości; błędy jak w `read_active`."""
        description = access_description(await self._active_row(kind, name))
        return dict(description["scope"])

    async def read_by_id(self, access_id: str) -> AccessRead:
        line = await self._row(access_id)
        if line["revoked_at"] is not None:
            raise ApiError("E_CREDENTIAL_REVOKED")
        return self._decrypt(line)

    def _decrypt(self, line: asyncpg.Record) -> AccessRead:
        description = access_description(line)
        value = self.cipher().decrypt(bytes(line["encrypted_payload"]), aad_data(description["id"], line["kind"], line["name"]))
        return AccessRead(description["id"], line["kind"], line["name"], description["scope"], value)

    async def mark_used(self, access_id: str) -> None:
        await self.pool.execute("UPDATE credentials SET last_used_at = now() WHERE id = $1", uuid.UUID(access_id))

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
