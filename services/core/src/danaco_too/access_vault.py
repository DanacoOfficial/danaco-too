# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

from .db import iso
from .errors import ApiError

WERSJA_FORMATU = b"\x01"
DLUGOSC_KLUCZA = 32
DLUGOSC_NONCE = 12
WZORZEC_NAZWY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._@\-]{0,119}$")
WZORZEC_HOSTA = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.\-:]{0,252}$")
WZORZEC_UZYTKOWNIKA = re.compile(r"^[A-Za-z_][A-Za-z0-9_.\-]{0,63}$")
LIMIT_HASLA = 512
LIMIT_KLUCZA_SSH = 16_000


# --- szyfrowanie ------------------------------------------------------------------------------------------------------


def nowy_klucz_b64() -> str:
    """Nowy klucz 256 bitów w Base64 (do pliku credentials.key)."""
    return base64.b64encode(secrets.token_bytes(DLUGOSC_KLUCZA)).decode("ascii")


def wczytaj_klucz(sciezka: str | Path) -> bytes:
    """Klucz z pliku (Base64, 32 bajty); brak, brak uprawnień albo zły format = E_CREDENTIAL_KEY_UNAVAILABLE."""
    try:
        surowy = base64.b64decode(Path(sciezka).read_text(encoding="ascii").strip(), validate=True)
    except (OSError, ValueError, binascii.Error) as blad:  # w komunikacie ani w dzienniku nie ma zawartości pliku
        raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE") from blad
    if len(surowy) != DLUGOSC_KLUCZA:
        raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE")
    return surowy


def dane_aad(id_dostepu: str, rodzaj: str, nazwa: str) -> bytes:
    return f"{id_dostepu}|{rodzaj}|{nazwa}".encode()


class Szyfrator:
    """AES-256-GCM: wersja formatu (1 B) ‖ nonce (12 B) ‖ szyfrogram z tagiem."""

    def __init__(self, klucz: bytes) -> None:
        if len(klucz) != DLUGOSC_KLUCZA:
            raise ValueError("klucz musi mieć 32 bajty")
        self._aes = AESGCM(klucz)

    def zaszyfruj(self, wartosc: dict[str, Any], aad: bytes) -> bytes:
        nonce = os.urandom(DLUGOSC_NONCE)
        tekst = json.dumps(wartosc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return WERSJA_FORMATU + nonce + self._aes.encrypt(nonce, tekst, aad)

    def odszyfruj(self, blob: bytes, aad: bytes) -> dict[str, Any]:
        if len(blob) < 1 + DLUGOSC_NONCE + 16 or blob[:1] != WERSJA_FORMATU:
            raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE", "Zaszyfrowana wartość dostępu jest nieczytelna.")
        try:
            tekst = self._aes.decrypt(blob[1 : 1 + DLUGOSC_NONCE], blob[1 + DLUGOSC_NONCE :], aad)
        except Exception as blad:  # zły klucz albo naruszona wartość; bez szczegółów
            raise ApiError("E_CREDENTIAL_KEY_UNAVAILABLE", "Zaszyfrowana wartość dostępu jest nieczytelna.") from blad
        return json.loads(tekst)


# --- rodzaje dostępów -------------------------------------------------------------------------------------------------


def _niepoprawne(*pola: str) -> ApiError:
    return ApiError("E_BAD_REQUEST", "Nieprawidłowe pola: " + ", ".join(sorted(pola)))


def _tekst(secret: dict[str, Any], pole: str, *, maks: int = LIMIT_HASLA, wymagane: bool = True) -> str | None:
    wartosc = secret.get(pole)
    if wartosc is None:
        if wymagane:
            raise _niepoprawne(f"secret.{pole}")
        return None
    if not isinstance(wartosc, str) or not 1 <= len(wartosc) <= maks or "\x00" in wartosc:
        raise _niepoprawne(f"secret.{pole}")
    return wartosc


def _tylko(secret: Any, dozwolone: set[str]) -> dict[str, Any]:
    if not isinstance(secret, dict):
        raise _niepoprawne("secret")
    obce = set(secret) - dozwolone
    if obce:
        raise _niepoprawne(*(f"secret.{k}" for k in obce))
    return secret


Walidator = Callable[[str, Any], tuple[dict[str, Any], dict[str, Any]]]  # (nazwa, secret) -> (payload, scope)


def _mail(nazwa: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _tylko(secret, {"password", "user"})
    haslo = _tekst(secret, "password")
    uzytkownik = _tekst(secret, "user", maks=200, wymagane=False) or nazwa
    return {"password": haslo, "user": uzytkownik}, {"mailbox": nazwa}


def _komputer(nazwa: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _tylko(secret, {"host", "user", "port", "privateKey", "password"})
    host, uzytkownik = _tekst(secret, "host", maks=253), _tekst(secret, "user", maks=64)
    if not WZORZEC_HOSTA.match(host or ""):
        raise _niepoprawne("secret.host")
    if not WZORZEC_UZYTKOWNIKA.match(uzytkownik or ""):
        raise _niepoprawne("secret.user")
    port = secret.get("port", 22)
    if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
        raise _niepoprawne("secret.port")
    klucz = _tekst(secret, "privateKey", maks=LIMIT_KLUCZA_SSH, wymagane=False)
    haslo = _tekst(secret, "password", wymagane=False)
    if (klucz is None) == (haslo is None):
        raise _niepoprawne("secret.privateKey", "secret.password")  # dokładnie jedno z dwóch
    payload: dict[str, Any] = {"host": host, "user": uzytkownik, "port": port}
    if klucz is not None:
        if "PRIVATE KEY" not in klucz:
            raise _niepoprawne("secret.privateKey")
        payload["privateKey"] = klucz.replace("\r\n", "\n").rstrip("\n") + "\n"
    else:
        payload["password"] = haslo
    return payload, {"host": host, "user": uzytkownik, "port": port, "auth": "key" if klucz is not None else "password"}


def _sudo(nazwa: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _tylko(secret, {"server", "password", "sshTarget"})
    serwer = _tekst(secret, "server", maks=120, wymagane=False) or nazwa
    if serwer != nazwa:
        raise _niepoprawne("secret.server")
    cel = _tekst(secret, "sshTarget", maks=253, wymagane=False) or serwer
    if not WZORZEC_HOSTA.match(cel):
        raise _niepoprawne("secret.sshTarget")
    zakres: dict[str, Any] = {"server": serwer}
    if cel != serwer:
        zakres["sshTarget"] = cel
    return {"server": serwer, "password": _tekst(secret, "password")}, zakres


def _sesja(nazwa: str, secret: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    secret = _tylko(secret, {"password"})
    return {"password": _tekst(secret, "password")}, {}


@dataclass(frozen=True)
class RodzajDostepu:
    nazwa: str
    opis: str
    waliduj: Walidator = field(repr=False)


RODZAJE: dict[str, RodzajDostepu] = {
    r.nazwa: r
    for r in (
        RodzajDostepu("mail_app_password", "Hasło aplikacji skrzynki Stalwart (JMAP)", _mail),
        RodzajDostepu("computer_tunnel", "Tunel SSH do komputera (adres, użytkownik, klucz albo hasło)", _komputer),
        RodzajDostepu("server_sudo", "Hasło sudo na serwerze", _sudo),
        RodzajDostepu("session_password", "Hasło odblokowujące sesję Code CLI", _sesja),
    )
}


# --- sejf -------------------------------------------------------------------------------------------------------------


def opis_dostepu(w: asyncpg.Record | dict[str, Any]) -> dict[str, Any]:
    """Jawny opis dostępu (bez wartości sekretnych)."""
    scope = w["scope"]
    if isinstance(scope, str):
        scope = json.loads(scope)
    opis: dict[str, Any] = {
        "id": str(w["id"]), "kind": w["kind"], "name": w["name"], "scope": scope or {},
        "state": "revoked" if w["revoked_at"] is not None else "active", "createdAt": iso(w["created_at"]),
    }  # fmt: skip
    if w["revoked_at"] is not None:
        opis["revokedAt"] = iso(w["revoked_at"])
    if w["last_used_at"] is not None:
        opis["lastUsedAt"] = iso(w["last_used_at"])
    return opis


@dataclass(frozen=True)
class OdczytDostepu:
    """Odszyfrowany dostęp — tylko dla brokera; repr nie pokazuje wartości."""

    id: str
    kind: str
    name: str
    scope: dict[str, Any]
    payload: dict[str, Any] = field(repr=False)


class Sejf:
    def __init__(self, pula: asyncpg.Pool, sciezka_klucza: str = "", *, szyfrator: Szyfrator | None = None) -> None:
        self.pula = pula
        self.sciezka_klucza = sciezka_klucza
        self._szyfrator = szyfrator

    def szyfrator(self) -> Szyfrator:
        """Klucz wczytywany przy pierwszym użyciu (usługa startuje także bez klucza; wtedy sejf zwraca 503)."""
        if self._szyfrator is None:
            self._szyfrator = Szyfrator(wczytaj_klucz(self.sciezka_klucza))
        return self._szyfrator

    async def lista(self) -> list[dict[str, Any]]:
        wiersze = await self.pula.fetch("SELECT * FROM credentials ORDER BY created_at DESC, id")
        return [opis_dostepu(w) for w in wiersze]

    async def opis(self, id_dostepu: str) -> dict[str, Any]:
        return opis_dostepu(await self._wiersz(id_dostepu))

    async def _wiersz(self, id_dostepu: str) -> asyncpg.Record:
        try:
            identyfikator = uuid.UUID(id_dostepu)
        except ValueError as blad:
            raise ApiError("E_NOT_FOUND") from blad
        wiersz = await self.pula.fetchrow("SELECT * FROM credentials WHERE id = $1", identyfikator)
        if wiersz is None:
            raise ApiError("E_NOT_FOUND")
        return wiersz

    async def dodaj(self, rodzaj: str, nazwa: str, secret: Any, actor: str) -> dict[str, Any]:
        definicja = RODZAJE.get(rodzaj)
        if definicja is None:
            raise _niepoprawne("kind")
        if not WZORZEC_NAZWY.match(nazwa or ""):
            raise _niepoprawne("name")
        payload, zakres = definicja.waliduj(nazwa, secret)
        szyfrator = self.szyfrator()  # brak klucza = E_CREDENTIAL_KEY_UNAVAILABLE, zanim cokolwiek trafi do bazy
        identyfikator = uuid.uuid4()
        blob = szyfrator.zaszyfruj(payload, dane_aad(str(identyfikator), rodzaj, nazwa))
        try:
            wiersz = await self.pula.fetchrow(
                "INSERT INTO credentials (id, kind, name, scope, encrypted_payload, created_by)"
                " VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
                identyfikator, rodzaj, nazwa, zakres, blob, actor[:200],
            )  # fmt: skip
        except asyncpg.UniqueViolationError as blad:
            raise ApiError("E_CONFLICT", "Dostęp tego rodzaju o tej nazwie już istnieje. Najpierw odwołaj istniejący dostęp.") from blad
        return opis_dostepu(wiersz)

    async def odwolaj(self, id_dostepu: str) -> tuple[dict[str, Any], bool]:
        """Odwołanie natychmiastowe: wartość jest nadpisywana pustą (nieodwracalnie). Zwraca (opis, czy_zmieniono)."""
        wiersz = await self._wiersz(id_dostepu)
        zmieniony = await self.pula.fetchrow(
            "UPDATE credentials SET revoked_at = now(), encrypted_payload = '\\x'::bytea"
            " WHERE id = $1 AND revoked_at IS NULL RETURNING *",
            wiersz["id"],
        )  # fmt: skip
        if zmieniony is None:
            return opis_dostepu(await self._wiersz(id_dostepu)), False
        return opis_dostepu(zmieniony), True

    async def _wiersz_aktywny(self, rodzaj: str, nazwa: str) -> asyncpg.Record:
        wiersz = await self.pula.fetchrow(
            "SELECT * FROM credentials WHERE kind = $1 AND name = $2 AND revoked_at IS NULL", rodzaj, nazwa
        )
        if wiersz is None:
            odwolany = await self.pula.fetchval(
                "SELECT 1 FROM credentials WHERE kind = $1 AND name = $2 AND revoked_at IS NOT NULL LIMIT 1", rodzaj, nazwa
            )
            if odwolany:
                raise ApiError("E_CREDENTIAL_REVOKED")
            raise ApiError("E_NOT_FOUND", "Brak aktywnego dostępu o tej nazwie w sejfie.")
        return wiersz

    async def odczytaj_aktywny(self, rodzaj: str, nazwa: str) -> OdczytDostepu:
        """Odszyfrowany aktywny dostęp (tylko broker). Brak = E_NOT_FOUND; wyłącznie odwołane = E_CREDENTIAL_REVOKED."""
        return self._odszyfruj(await self._wiersz_aktywny(rodzaj, nazwa))

    async def zakres_aktywnego(self, rodzaj: str, nazwa: str) -> dict[str, Any]:
        """Jawny zakres (`scope`) aktywnego dostępu bez odszyfrowywania wartości; błędy jak w `odczytaj_aktywny`."""
        opis = opis_dostepu(await self._wiersz_aktywny(rodzaj, nazwa))
        return dict(opis["scope"])

    async def odczytaj_po_id(self, id_dostepu: str) -> OdczytDostepu:
        wiersz = await self._wiersz(id_dostepu)
        if wiersz["revoked_at"] is not None:
            raise ApiError("E_CREDENTIAL_REVOKED")
        return self._odszyfruj(wiersz)

    def _odszyfruj(self, wiersz: asyncpg.Record) -> OdczytDostepu:
        opis = opis_dostepu(wiersz)
        wartosc = self.szyfrator().odszyfruj(bytes(wiersz["encrypted_payload"]), dane_aad(opis["id"], wiersz["kind"], wiersz["name"]))
        return OdczytDostepu(opis["id"], wiersz["kind"], wiersz["name"], opis["scope"], wartosc)

    async def oznacz_uzycie(self, id_dostepu: str) -> None:
        await self.pula.execute("UPDATE credentials SET last_used_at = now() WHERE id = $1", uuid.UUID(id_dostepu))
