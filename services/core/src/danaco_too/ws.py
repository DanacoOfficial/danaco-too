# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kanał zdarzeń: WebSocket /ws i zapas SSE GET /api/zdarzenia (decyzje „Kanał: WebSocket + SSE/HTTP” i „Uwierzytelnienie urządzeń”).

WebSocket: po otwarciu rdzeń wysyła `auth.challenge`; klient odpowiada `auth.response` (podpis Ed25519 nad nonce
i deviceId, opcjonalnie lastEventId). Wyzwanie ponawiane jest co `reauth_interval_s` (15 minut); brak odpowiedzi
w `reauth_timeout_s` zamyka gniazdo. Po uwierzytelnieniu: `stream.ready`, ewentualne zaległe zdarzenia od
lastEventId albo E_RESUME_GAP + `system.snapshot`, potem zdarzenia na żywo, `system.heartbeat` co `heartbeat_s`.
Polecenia klienta: koperta `chat.message` (ta sama ścieżka co POST /api/polecenia).

SSE: nagłówki podpisu jak w REST; `Last-Event-ID` albo `?last_event_id=`; `?tryb=odczyt` kończy strumień po
zaległych zdarzeniach (odpytywanie zamiast połączenia stałego — usługa tła MV3 bywa wstrzymywana).

Odwołanie urządzenia zamyka jego strumienie natychmiast (powiadomienie `too_revoke`, revocations.py), a dodatkowo pętle
strumieni co `OKRES_SPRAWDZANIA_ODWOLAN_S` sprawdzają `devices.revoked_at` (zapas na utratę powiadomienia).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

from danaco_too_contract import CONTRACT_VERSION, ContractValidationError, Envelope
from starlette.background import BackgroundTask
from starlette.requests import Request
from starlette.responses import Response, StreamingResponse
from starlette.routing import Route, WebSocketRoute
from starlette.websockets import WebSocket, WebSocketDisconnect, WebSocketState

from . import auth, policy
from .api import _audyt_bledu_uwierzytelnienia, migawka, przyjmij_wiadomosc, uslugi
from .envelope import znacznik_czasu
from .errors import ApiError
from .hub import ResumeGap, Subscriber
from .models import Device
from .schemas import ChatUserMessageIn, parsuj
from .services import Services

dziennik = logging.getLogger("danaco_too.ws")

KOD_ZAMKNIECIA_BEZ_UWIERZYTELNIENIA = 4401
KOD_ZAMKNIECIA_ODWOLANE = 4403
KOD_ZAMKNIECIA_PRZEPELNIENIE = 4408
OKRES_SPRAWDZANIA_ODWOLAN_S = 30.0


async def _urzadzenie_odwolane(s: Services, device_id: str) -> bool:
    wiersz = await s.devices.get(device_id)
    return wiersz is None or wiersz["revoked_at"] is not None


def _dane_zdarzenia(koperta: dict[str, Any]) -> str:
    return json.dumps(koperta, ensure_ascii=False, separators=(",", ":"))


# --- WebSocket --------------------------------------------------------------------------------------------------


class _Polaczenie:
    """Stan jednego gniazda: wspólna blokada wysyłania i bieżące wyzwanie."""

    def __init__(self, gniazdo: WebSocket, s: Services) -> None:
        self.gniazdo = gniazdo
        self.s = s
        self.blokada = asyncio.Lock()
        self.oczekujacy_nonce: str | None = None
        self.termin: float = 0.0
        self.device: Device | None = None
        self.ostatnie_seq: int = 0

    async def wyslij(self, koperta: dict[str, Any]) -> None:
        async with self.blokada:
            if self.gniazdo.application_state == WebSocketState.CONNECTED:
                await self.gniazdo.send_text(_dane_zdarzenia(koperta))

    async def wyslij_blad(self, blad: ApiError, korelacja: str | None = None) -> None:
        koperta = self.s.hub.koperta_prywatna("error", "system", blad.as_payload(), status="error")
        if korelacja:
            koperta["correlationId"] = korelacja
        await self.wyslij(koperta)

    async def wyslij_wyzwanie(self) -> None:
        nonce = auth.nowy_nonce()
        self.oczekujacy_nonce = nonce
        self.termin = time.monotonic() + self.s.config.reauth_timeout_s
        await self.wyslij(
            self.s.hub.koperta_prywatna(
                "auth.challenge", "system", {"nonce": nonce, "expiresInSeconds": int(self.s.config.reauth_timeout_s)}
            )
        )

    async def sprawdz_odpowiedz(self, ladunek: dict[str, Any]) -> Device:
        """Sprawdza `auth.response` względem bieżącego wyzwania; zwraca urządzenie albo zgłasza ApiError."""
        if self.oczekujacy_nonce is None:
            raise ApiError("E_UNAUTHORIZED", "Brak oczekującego wyzwania.")
        if time.monotonic() > self.termin:
            raise ApiError("E_UNAUTHORIZED", "Wyzwanie wygasło.")
        device_id = str(ladunek.get("deviceId", ""))
        podpis = str(ladunek.get("signature", ""))
        wiersz = await self.s.devices.get(device_id)
        if wiersz is None:
            raise ApiError("E_UNAUTHORIZED")
        if wiersz["revoked_at"] is not None:
            raise ApiError("E_DEVICE_REVOKED")
        if not auth.sprawdz_podpis(wiersz["public_key"], auth.tekst_wyzwania(self.oczekujacy_nonce, device_id), podpis):
            raise ApiError("E_UNAUTHORIZED", "Podpis wyzwania jest nieprawidłowy.")
        self.oczekujacy_nonce = None  # wyzwanie jest jednorazowe
        return Device(
            id=str(wiersz["id"]), type=wiersz["type"], name=wiersz["name"], level=wiersz["level"],
            role=wiersz["role"], public_key=wiersz["public_key"], revoked_at=wiersz["revoked_at"],
        )  # fmt: skip


async def _odbierz_kopert(gniazdo: WebSocket, limit_s: float | None = None) -> dict[str, Any] | None:
    """Odbiera jedną kopertę JSON; None przy rozłączeniu lub braku w czasie limit_s."""
    try:
        if limit_s is None:
            tekst = await gniazdo.receive_text()
        else:
            tekst = await asyncio.wait_for(gniazdo.receive_text(), timeout=limit_s)
    except (WebSocketDisconnect, TimeoutError, RuntimeError):
        return None
    except KeyError:
        # ramka binarna: receive_text nie znajduje pola "text" — to błędna koperta, nie rozłączenie
        return {}
    try:
        koperta = json.loads(tekst)
    except ValueError:
        return {}
    return koperta if isinstance(koperta, dict) else {}


async def ws_endpoint(gniazdo: WebSocket) -> None:
    s: Services | None = getattr(gniazdo.app.state, "services", None)
    await gniazdo.accept()
    if s is None:
        await gniazdo.close(code=1011)
        return
    polaczenie = _Polaczenie(gniazdo, s)
    subskrybent: Subscriber | None = None
    try:
        await polaczenie.wyslij_wyzwanie()
        pierwsza = await _odbierz_kopert(gniazdo, s.config.reauth_timeout_s)
        try:
            if pierwsza == {}:
                # ramka binarna albo payload nie będący obiektem JSON (przed uwierzytelnieniem): błąd żądania, nie traceback
                raise ApiError("E_BAD_REQUEST", "Pierwsza ramka musi być kopertą JSON (auth.response).")
            if not pierwsza or pierwsza.get("type") != "auth.response":
                raise ApiError("E_UNAUTHORIZED", "Oczekiwano odpowiedzi na wyzwanie (auth.response).")
            ladunek = pierwsza.get("payload") or {}
            device = await polaczenie.sprawdz_odpowiedz(ladunek)
        except ApiError as blad:
            await _audyt_bledu_uwierzytelnienia(s, blad)
            await polaczenie.wyslij_blad(blad)
            await gniazdo.close(code=KOD_ZAMKNIECIA_BEZ_UWIERZYTELNIENIA)
            return
        polaczenie.device = device
        subskrybent = s.hub.subscribe(device.id)  # przed odtworzeniem zaległych: brak luki między ogonem a żywymi
        await s.audit.record(f"device:{device.id}", "events.stream", "read", "ok", params={"transport": "ws"})
        ostatnie = ladunek.get("lastEventId")
        zalegle: list[dict[str, Any]] = []
        luka = False
        if isinstance(ostatnie, int) and not isinstance(ostatnie, bool):
            try:
                zalegle = s.hub.replay_since(ostatnie)
            except ResumeGap:
                luka = True
        await polaczenie.wyslij(
            s.hub.koperta_prywatna(
                "stream.ready", "system",
                {"deviceId": device.id, "contractVersion": CONTRACT_VERSION, "lastSeq": s.hub.last_seq,
                 "resumed": bool(zalegle) or (isinstance(ostatnie, int) and not luka)},
            )
        )
        if luka:
            await polaczenie.wyslij_blad(ApiError("E_RESUME_GAP"))
            await polaczenie.wyslij(s.hub.koperta_prywatna("system.snapshot", "system", await migawka(s)))
        for koperta in zalegle:
            await polaczenie.wyslij(koperta)
            polaczenie.ostatnie_seq = koperta["seq"]
        if not zalegle:
            polaczenie.ostatnie_seq = int(ostatnie) if isinstance(ostatnie, int) and not luka else 0

        zadania = [
            asyncio.create_task(_petla_zapisu(polaczenie, subskrybent)),
            asyncio.create_task(_petla_odczytu(polaczenie)),
            asyncio.create_task(_petla_czasu(polaczenie)),
        ]
        try:
            zakonczone, _ = await asyncio.wait(zadania, return_when=asyncio.FIRST_COMPLETED)
        finally:  # także przy anulowaniu endpointu (zamknięcie serwera): żadna pętla nie zostaje osierocona
            for zadanie in zadania:
                zadanie.cancel()
            await asyncio.gather(*zadania, return_exceptions=True)
        kod = 1000
        if subskrybent.overflow:
            kod = KOD_ZAMKNIECIA_PRZEPELNIENIE
        elif subskrybent.closed.is_set() or any(
            z.result() == "revoked" for z in zakonczone if not z.cancelled() and z.exception() is None
        ):
            kod = KOD_ZAMKNIECIA_ODWOLANE
        elif any(z.result() == "reauth" for z in zakonczone if not z.cancelled() and z.exception() is None):
            kod = KOD_ZAMKNIECIA_BEZ_UWIERZYTELNIENIA
        with contextlib.suppress(RuntimeError):
            await gniazdo.close(code=kod)
    except asyncio.CancelledError:
        raise
    except Exception:  # noqa: BLE001 - błąd jednego gniazda nie może przerwać usługi
        dziennik.exception("błąd gniazda WebSocket")
        with contextlib.suppress(Exception):
            await gniazdo.close(code=1011)
    finally:
        if subskrybent is not None:
            s.hub.unsubscribe(subskrybent)


async def _petla_zapisu(polaczenie: _Polaczenie, subskrybent: Subscriber) -> str:
    """Przenosi zdarzenia z kolejki subskrybenta do gniazda (pomija te, które już wysłano jako zaległe)."""
    zamkniecie = asyncio.create_task(subskrybent.closed.wait())
    try:
        while True:
            odbior = asyncio.create_task(subskrybent.queue.get())
            try:
                gotowe, _ = await asyncio.wait({odbior, zamkniecie}, return_when=asyncio.FIRST_COMPLETED)
                if odbior not in gotowe:
                    return "closed"
                koperta = odbior.result()
            finally:
                odbior.cancel()  # bez skutku dla zakończonego zadania; przy wyjściu albo anulowaniu nie zostaje queue.get()
            seq = koperta.get("seq")
            if seq is not None:
                if seq <= polaczenie.ostatnie_seq:
                    continue
                polaczenie.ostatnie_seq = seq
            await polaczenie.wyslij(koperta)
    finally:
        zamkniecie.cancel()


async def _petla_odczytu(polaczenie: _Polaczenie) -> str:
    gniazdo = polaczenie.gniazdo
    while True:
        koperta = await _odbierz_kopert(gniazdo)
        if koperta is None:
            return "disconnect"
        typ = koperta.get("type")
        identyfikator = koperta.get("id") if isinstance(koperta.get("id"), str) else None
        try:
            if typ == "auth.response":
                odnowione = await polaczenie.sprawdz_odpowiedz(koperta.get("payload") or {})
                if polaczenie.device is None or odnowione.id != polaczenie.device.id:
                    raise ApiError("E_UNAUTHORIZED", "Odpowiedź na wyzwanie pochodzi z innego urządzenia.")
            elif typ == "chat.message":
                await _polecenie_chat(polaczenie, koperta)
            elif typ == "device.action.result":
                _wynik_dzialania(polaczenie, koperta)
            else:
                raise ApiError("E_BAD_REQUEST", "Nieobsługiwany typ polecenia.")
        except ApiError as blad:
            await polaczenie.wyslij_blad(blad, identyfikator)
            if typ == "auth.response":
                return "reauth"
        except Exception:  # noqa: BLE001
            dziennik.exception("błąd obsługi polecenia WebSocket")
            await polaczenie.wyslij_blad(ApiError("E_INTERNAL"), identyfikator)


async def _polecenie_chat(polaczenie: _Polaczenie, surowa: dict[str, Any]) -> None:
    s, device = polaczenie.s, polaczenie.device
    assert device is not None
    try:
        koperta = Envelope.from_dict(surowa)
    except (ContractValidationError, ValueError) as blad:
        raise ApiError("E_BAD_REQUEST", "Koperta niezgodna z kontraktem.") from blad
    actor = f"device:{device.id}"
    try:
        policy.autoryzuj(device, "chat.message")
        ladunek = parsuj(ChatUserMessageIn, koperta.payload)
        wynik = await przyjmij_wiadomosc(s, device, ladunek.conversationId, ladunek.text, koperta.id)
    except ApiError as blad:
        await s.audit.record(actor, "chat.message", "change", f"error:{blad.code}")
        raise
    await s.audit.record(
        actor, "chat.message", "change", "ok", params=wynik.params, conversation_id=wynik.conversation_id
    )  # fmt: skip
    odpowiedz = s.hub.koperta_prywatna("chat.message", ladunek.conversationId, wynik.dane, status="pending")
    odpowiedz["correlationId"] = koperta.id
    await polaczenie.wyslij(odpowiedz)


def _wynik_dzialania(polaczenie: _Polaczenie, surowa: dict[str, Any]) -> None:
    """Odbiera device.action.result i rozwiązuje oczekujące działanie w moście (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Wykonanie narzędzi”)."""
    device = polaczenie.device
    assert device is not None
    if polaczenie.s.most is None:
        raise ApiError("E_INTEGRATION_UNAVAILABLE", "Most działań urządzeń nie jest podłączony.")
    ladunek = surowa.get("payload")
    if not isinstance(ladunek, dict) or not ladunek.get("actionId"):
        raise ApiError("E_BAD_REQUEST", "device.action.result wymaga payload z actionId.")
    # wynik przyjmujemy tylko od urządzenia, do którego działanie wysłano (brak podrobienia cudzego actionId)
    polaczenie.s.most.rozwiaz(ladunek, device_id=device.id)


async def _petla_czasu(polaczenie: _Polaczenie) -> str:
    """Heartbeat co heartbeat_s oraz ponawianie wyzwania co reauth_interval_s (brak odpowiedzi = zamknięcie)."""
    s = polaczenie.s
    nastepne_wyzwanie = time.monotonic() + s.config.reauth_interval_s
    nastepne_sprawdzenie_odwolania = time.monotonic() + OKRES_SPRAWDZANIA_ODWOLAN_S
    while True:
        await asyncio.sleep(s.config.heartbeat_s)
        teraz = time.monotonic()
        if polaczenie.oczekujacy_nonce is not None and teraz > polaczenie.termin:
            return "reauth"
        if teraz >= nastepne_sprawdzenie_odwolania:
            nastepne_sprawdzenie_odwolania = teraz + OKRES_SPRAWDZANIA_ODWOLAN_S
            if polaczenie.device is not None and await _urzadzenie_odwolane(s, polaczenie.device.id):
                return "revoked"
        if polaczenie.oczekujacy_nonce is None and teraz >= nastepne_wyzwanie:
            await polaczenie.wyslij_wyzwanie()
            nastepne_wyzwanie = teraz + s.config.reauth_interval_s
        await polaczenie.wyslij(s.hub.koperta_prywatna("system.heartbeat", "system", {"time": znacznik_czasu()}))


# --- SSE --------------------------------------------------------------------------------------------------------


def _ramka_sse(koperta: dict[str, Any]) -> bytes:
    linie = []
    if "seq" in koperta:
        linie.append(f"id: {koperta['seq']}")
    linie.append(f"event: {koperta['type']}")
    linie.append(f"data: {_dane_zdarzenia(koperta)}")
    return ("\n".join(linie) + "\n\n").encode("utf-8")


async def zdarzenia_sse(request: Request) -> Response:
    s = uslugi(request)
    try:
        device = await s.devices.authenticate(request)
        policy.autoryzuj(device, "events.stream")
    except ApiError as blad:
        await _audyt_bledu_uwierzytelnienia(s, blad)
        raise
    surowy = request.headers.get("last-event-id") or request.query_params.get("last_event_id")
    ostatnie: int | None = None
    if surowy is not None:
        try:
            ostatnie = int(surowy)
        except ValueError as blad:
            raise ApiError("E_BAD_REQUEST", "Last-Event-ID musi być liczbą całkowitą.") from blad
    tylko_zalegle = request.query_params.get("tryb") == "odczyt"
    await s.audit.record(f"device:{device.id}", "events.stream", "read", "ok",
                         params={"transport": "sse", "resume": ostatnie is not None})  # fmt: skip
    # tryb odczytu kończy się po zaległych zdarzeniach, więc nie potrzebuje subskrypcji
    subskrybent = None if tylko_zalegle else s.hub.subscribe(device.id)
    try:
        zalegle: list[dict[str, Any]] = []
        luka = False
        if ostatnie is not None:
            try:
                zalegle = s.hub.replay_since(ostatnie)
            except ResumeGap:
                luka = True
        poczatkowa_migawka = await migawka(s) if luka else None
    except BaseException:  # błąd (albo anulowanie) przed startem generatora nie może zostawić subskrybenta w centrum zdarzeń
        if subskrybent is not None:
            s.hub.unsubscribe(subskrybent)
        raise

    async def generator() -> AsyncIterator[bytes]:
        ostatnie_seq = ostatnie if ostatnie is not None and not luka else 0
        try:
            gotowe = s.hub.koperta_prywatna(
                "stream.ready", "system",
                {"deviceId": device.id, "contractVersion": CONTRACT_VERSION, "lastSeq": s.hub.last_seq,
                 "resumed": ostatnie is not None and not luka},
            )  # fmt: skip
            yield _ramka_sse(gotowe)
            if luka:
                yield _ramka_sse(s.hub.koperta_prywatna("error", "system", ApiError("E_RESUME_GAP").as_payload(), "error"))
                yield _ramka_sse(s.hub.koperta_prywatna("system.snapshot", "system", poczatkowa_migawka))
            for koperta in zalegle:
                ostatnie_seq = koperta["seq"]
                yield _ramka_sse(koperta)
            if subskrybent is None:
                return
            zamkniecie = asyncio.create_task(subskrybent.closed.wait())
            nastepne_sprawdzenie_odwolania = time.monotonic() + OKRES_SPRAWDZANIA_ODWOLAN_S
            try:
                while True:
                    odbior = asyncio.create_task(subskrybent.queue.get())
                    try:
                        gotowe_zadania, _ = await asyncio.wait(
                            {odbior, zamkniecie}, timeout=s.config.heartbeat_s, return_when=asyncio.FIRST_COMPLETED
                        )
                        if zamkniecie in gotowe_zadania:
                            return
                        brak_zdarzenia = odbior not in gotowe_zadania
                        koperta = None if brak_zdarzenia else odbior.result()
                    finally:
                        odbior.cancel()  # w tym także przy zamknięciu klienta (GeneratorExit/anulowanie)
                    # Sprawdzenie odwołania niezależnie od bezczynności: przy ciągłym strumieniu zdarzeń gałąź
                    # heartbeat nigdy by się nie wykonała, a odwołane urządzenie dostawałoby dane dalej.
                    if time.monotonic() >= nastepne_sprawdzenie_odwolania:
                        nastepne_sprawdzenie_odwolania = time.monotonic() + OKRES_SPRAWDZANIA_ODWOLAN_S
                        if await _urzadzenie_odwolane(s, device.id):
                            blad = ApiError("E_DEVICE_REVOKED")
                            yield _ramka_sse(s.hub.koperta_prywatna("error", "system", blad.as_payload(), "error"))
                            return
                    if brak_zdarzenia:
                        yield b": heartbeat\n\n"
                        continue
                    seq = koperta.get("seq")
                    if seq is not None:
                        if seq <= ostatnie_seq:
                            continue
                        ostatnie_seq = seq
                    yield _ramka_sse(koperta)
            finally:
                zamkniecie.cancel()
        finally:
            if subskrybent is not None:
                s.hub.unsubscribe(subskrybent)

    return StreamingResponse(
        generator(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        # zapas na generator, który nigdy się nie rozpoczął (klient rozłączony przed pierwszym kawałkiem); unsubscribe jest idempotentne
        background=BackgroundTask(s.hub.unsubscribe, subskrybent) if subskrybent is not None else None,
    )  # fmt: skip


def trasy() -> list[Route | WebSocketRoute]:
    return [
        Route("/api/zdarzenia", zdarzenia_sse, methods=["GET"]),
        WebSocketRoute("/ws", ws_endpoint),
    ]
