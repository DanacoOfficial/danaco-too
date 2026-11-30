# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

from .db import iso
from .hub import EventHub
from .redact import skroc_tekst

dziennik = logging.getLogger("danaco_too.decisions")

LIMIT_PLIKU_B = 1_000_000
LIMIT_STRESZCZENIA = 300
LIMIT_TYTULU = 200
MAKS_NUMER_PUNKTU = 2**31 - 1
WZORZEC_KLUCZA = re.compile(r"^[A-Za-z0-9_.\-]{1,100}$")


class _Elastyczny(BaseModel):
    """Zmiany kontraktu są tylko addytywne: nieznane pola są ignorowane, nie odrzucane."""

    model_config = ConfigDict(extra="ignore")


class SesjaEksportu(_Elastyczny):
    id: str | None = None
    account: str | None = None
    place: str | None = None
    title: str | None = None
    status: str | None = None


class DecyzjaOczekujaca(_Elastyczny):
    id: str = Field(min_length=1, max_length=100)
    kind: str = "unknown"
    point_nr: int | None = Field(default=None, ge=0, le=MAKS_NUMER_PUNKTU)  # kolumna point_nr to int4
    title: str | None = None
    summary: str | None = None
    irreversible: bool = False
    options: list[str] = Field(default_factory=list)
    created_at: str | None = None


class DecyzjaRozstrzygnieta(_Elastyczny):
    id: str = Field(min_length=1, max_length=100)
    kind: str | None = None
    title: str | None = None
    resolution: str | None = None
    resolved_at: str | None = None


class EksportDecyzji(_Elastyczny):
    version: int
    updated_at: str | None = None
    session: SesjaEksportu = Field(default_factory=SesjaEksportu)
    pending: list[DecyzjaOczekujaca] = Field(default_factory=list)
    resolved_recent: list[DecyzjaRozstrzygnieta] = Field(default_factory=list)


@dataclass
class WynikSynchronizacji:
    plikow: int = 0
    nieprawidlowych: int = 0
    nowych: int = 0
    rozstrzygnietych: int = 0
    wycofanych: int = 0


def wczytaj_eksporty(katalog: str | Path) -> tuple[list[tuple[str, EksportDecyzji]], int]:
    """Czyta pliki <konto>-<sesja8>.json; zwraca (poprawne eksporty, liczba odrzuconych plików)."""
    sciezka = Path(katalog)
    if not sciezka.is_dir():
        return [], 0
    wynik: list[tuple[str, EksportDecyzji]] = []
    odrzucone = 0
    for plik in sorted(sciezka.glob("*.json")):
        klucz = plik.stem
        if plik.is_symlink() or not plik.is_file() or not WZORZEC_KLUCZA.match(klucz):
            odrzucone += 1
            continue
        try:
            if plik.stat().st_size > LIMIT_PLIKU_B:
                raise ValueError("plik zbyt duży")
            eksport = EksportDecyzji.model_validate(json.loads(plik.read_text(encoding="utf-8")))
            if eksport.version != 1:
                raise ValueError(f"nieobsługiwana wersja eksportu: {eksport.version}")
        except Exception as blad:  # noqa: BLE001 - dowolny błąd jednego pliku (np. zbyt głęboki JSON) = plik niepoprawny
            # w dzienniku tylko nazwa pliku i klasa błędu — nie treść eksportu
            dziennik.warning("odrzucono plik eksportu decyzji", extra={"file": plik.name, "error": type(blad).__name__})
            odrzucone += 1
            continue
        wynik.append((klucz, eksport))
    return wynik, odrzucone


def nazwy_eksportow(katalog: str | Path) -> set[str] | None:
    """Klucze (nazwy bez rozszerzenia) wszystkich plików *.json w katalogu, niezależnie od poprawności treści.

    None = katalog nie istnieje albo nie da się go odczytać: wtedy nic nie wiadomo o plikach i niczego się nie wycofuje.
    """
    sciezka = Path(katalog)
    try:
        if not sciezka.is_dir():
            return None
        return {plik.stem for plik in sciezka.glob("*.json")}
    except OSError:
        return None


def opis_decyzji(w: asyncpg.Record | dict[str, Any]) -> dict[str, Any]:
    wynik = {
        "id": w["id"], "kind": w["kind"], "title": w["title"], "summary": w["summary"], "state": w["state"],
        "pointNr": w["point_nr"], "irreversible": bool(w["irreversible"]), "account": w["account"],
        "place": w["place"], "sessionTitle": w["session_title"], "firstSeenAt": iso(w["first_seen_at"]),
    }  # fmt: skip
    return {k: v for k, v in wynik.items() if v is not None}


def _czas(tekst: str | None) -> datetime | None:
    if not tekst:
        return None
    try:
        return datetime.fromisoformat(tekst)
    except ValueError:
        return None


def instrukcja_rozstrzygniecia(w: asyncpg.Record | dict[str, Any]) -> str:
    """Polecenie do wpisania w oknie sesji (wersja 1 eksportu: rozstrzygnięcie tylko w sesji)."""
    if w["point_nr"] is not None:
        numer = w["point_nr"]
        return f"nadzor-akceptuj {numer}  albo  nadzor-odrzuc {numer} <uwaga>"
    if w["kind"] == "plan":
        return "nadzor-akceptuj plan  albo  nadzor-odrzuc plan <uwaga>"
    identyfikator = str(w["decision_id"])
    return f"nadzor-akceptuj {identyfikator}  albo  nadzor-odrzuc {identyfikator} <uwaga>"


async def synchronizuj(pula: asyncpg.Pool, katalog: str | Path, hub: EventHub | None = None) -> WynikSynchronizacji:
    """Wczytuje eksporty i uzgadnia lustro w bazie; nowe oczekujące decyzje trafiają na kanał zdarzeń."""
    eksporty, odrzucone = wczytaj_eksporty(katalog)
    wynik = WynikSynchronizacji(plikow=len(eksporty), nieprawidlowych=odrzucone)
    powiadomienia: list[dict[str, Any]] = []
    for klucz, eksport in eksporty:
        czesciowy, nowe_powiadomienia = WynikSynchronizacji(), []
        try:
            async with pula.acquire() as polaczenie, polaczenie.transaction():
                await _uzgodnij_plik(polaczenie, klucz, eksport, czesciowy, nowe_powiadomienia)
        except asyncpg.PostgresConnectionError:
            raise  # awaria bazy, nie błąd pliku
        except asyncpg.PostgresError as blad:
            # transakcja pliku jest cofnięta; jeden zły plik nie blokuje pozostałych (liczony jako niepoprawny)
            dziennik.warning("nie zapisano eksportu decyzji", extra={"file": f"{klucz}.json", "error": type(blad).__name__})
            wynik.plikow -= 1
            wynik.nieprawidlowych += 1
            continue
        wynik.nowych += czesciowy.nowych
        wynik.rozstrzygnietych += czesciowy.rozstrzygnietych
        wynik.wycofanych += czesciowy.wycofanych
        powiadomienia.extend(nowe_powiadomienia)
    # Pliki, które zniknęły: oczekujące decyzje wycofane. Liczy się obecność pliku, nie poprawność jego treści —
    # ucięty (zapis w toku) albo błędny plik nie zmienia stanu swoich decyzji, a brak katalogu nie wycofuje niczego.
    obecne = nazwy_eksportow(katalog)
    if obecne is not None:
        async with pula.acquire() as polaczenie:
            wycofane = await polaczenie.execute(
                "UPDATE decisions SET state = 'withdrawn', resolved_at = now()"
                " WHERE state = 'pending' AND NOT (export_key = ANY($1::text[]))",
                list(obecne),
            )
            wynik.wycofanych += int(wycofane.rsplit(" ", 1)[-1])
    if hub is not None:
        for opis in powiadomienia:
            hub.publish("decisions.pending", "system", opis)
            hub.publish("notify.created", "system", {"kind": "decision", "title": opis["title"], "refId": opis["id"]})
    return wynik


async def _uzgodnij_plik(
    polaczenie: asyncpg.Connection, klucz: str, eksport: EksportDecyzji, wynik: WynikSynchronizacji,
    powiadomienia: list[dict[str, Any]],
) -> None:  # fmt: skip
    sesja = eksport.session
    # Blokada doradcza per plik: dwie równoległe synchronizacje (pętla obserwatora + ręczne decisions.refresh) nie
    # mogą się przeplatać na tych samych decyzjach — inaczej obie odczytują poprzedni != 'pending' i obie publikują
    # to samo powiadomienie. Blokada transakcyjna zwalnia się z COMMIT/ROLLBACK (działa też między procesami).
    await polaczenie.execute("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", klucz)
    identyfikatory_oczekujacych: set[str] = set()
    for p in eksport.pending:
        id_pelne = f"{klucz}:{p.id}"
        identyfikatory_oczekujacych.add(id_pelne)
        poprzedni = await polaczenie.fetchval("SELECT state FROM decisions WHERE id = $1 FOR UPDATE", id_pelne)
        wiersz = await polaczenie.fetchrow(
            "INSERT INTO decisions (id, export_key, decision_id, session_id, account, place, session_title,"
            " session_status, kind, point_nr, title, summary, irreversible, options, state, created_at)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending',$15)"
            " ON CONFLICT (id) DO UPDATE SET session_id = EXCLUDED.session_id, account = EXCLUDED.account,"
            " place = EXCLUDED.place, session_title = EXCLUDED.session_title, session_status = EXCLUDED.session_status,"
            " kind = EXCLUDED.kind, point_nr = EXCLUDED.point_nr, title = EXCLUDED.title, summary = EXCLUDED.summary,"
            " irreversible = EXCLUDED.irreversible, options = EXCLUDED.options, state = 'pending',"
            " resolution = NULL, resolved_at = NULL, last_seen_at = now() RETURNING *",
            id_pelne, klucz, p.id, sesja.id, sesja.account, sesja.place,
            skroc_tekst(sesja.title or "", LIMIT_TYTULU) or None, sesja.status, p.kind, p.point_nr,
            skroc_tekst(p.title or "", LIMIT_TYTULU), skroc_tekst(p.summary or "", LIMIT_STRESZCZENIA), p.irreversible,
            p.options, _czas(p.created_at),
        )  # fmt: skip
        if poprzedni != "pending":
            wynik.nowych += 1
            powiadomienia.append(opis_decyzji(wiersz))
    # oczekujące w bazie, których już nie ma w pending: rozstrzygnięte (jeśli w resolved_recent) albo wycofane
    rozstrzygniete = {r.id: r for r in eksport.resolved_recent}
    zalegle = await polaczenie.fetch(
        "SELECT id, decision_id FROM decisions WHERE export_key = $1 AND state = 'pending'", klucz
    )
    for z in zalegle:
        if z["id"] in identyfikatory_oczekujacych:
            continue
        r = rozstrzygniete.get(z["decision_id"])
        if r is not None:
            await polaczenie.execute(
                "UPDATE decisions SET state = 'resolved', resolution = $2, resolved_at = coalesce($3, now())"
                " WHERE id = $1",
                z["id"], r.resolution, _czas(r.resolved_at),
            )  # fmt: skip
            wynik.rozstrzygnietych += 1
        else:
            await polaczenie.execute(
                "UPDATE decisions SET state = 'withdrawn', resolved_at = now() WHERE id = $1", z["id"]
            )
            wynik.wycofanych += 1
    # historia: ostatnio rozstrzygnięte, których rdzeń nie widział jako oczekujących
    for r in eksport.resolved_recent:
        await polaczenie.execute(
            "INSERT INTO decisions (id, export_key, decision_id, session_id, account, place, session_title,"
            " session_status, kind, title, state, resolution, resolved_at)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'resolved',$11,$12) ON CONFLICT (id) DO NOTHING",
            f"{klucz}:{r.id}", klucz, r.id, sesja.id, sesja.account, sesja.place,
            skroc_tekst(sesja.title or "", LIMIT_TYTULU) or None, sesja.status, r.kind or "unknown",
            skroc_tekst(r.title or "", LIMIT_TYTULU), r.resolution, _czas(r.resolved_at),
        )  # fmt: skip


async def lista(pula: asyncpg.Pool, stan: str | None = None, limit: int = 100) -> list[asyncpg.Record]:
    return await pula.fetch(
        "SELECT * FROM decisions WHERE ($1::text IS NULL OR state = $1)"
        " ORDER BY (state = 'pending') DESC, first_seen_at DESC LIMIT $2",
        stan, max(1, min(limit, 500)),
    )  # fmt: skip
