# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Adapter JMAP (RFC 8620/8621) do Stalwart: lista, odczyt, wątki, wysyłka.

Jedno połączenie = jedna skrzynka (konto + hasło aplikacji). Transport httpx można podmienić (atrapa serwera
w testach: ASGITransport). Hasła nie trafiają do wyjątków ani dzienników.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx

UZYWANE = [
    "urn:ietf:params:jmap:core",
    "urn:ietf:params:jmap:mail",
    "urn:ietf:params:jmap:submission",
]
WLASCIWOSCI = [
    "id", "threadId", "messageId", "inReplyTo", "references", "from", "to", "cc", "subject", "receivedAt",
    "keywords", "preview", "header:List-Unsubscribe:asText", "header:Auto-Submitted:asText",
    "textBody", "bodyValues",
]  # fmt: skip


class JmapError(Exception):
    """Błąd transportu albo odpowiedzi JMAP (bez treści wiadomości i bez poświadczeń)."""


@dataclass
class MailMessage:
    id: str
    thread_id: str
    account: str
    message_id: str
    subject: str
    from_addr: str
    from_name: str
    to_addrs: list[str]
    received_at: datetime
    unread: bool
    preview: str
    body: str = ""
    in_reply_to: str = ""
    references: list[str] = field(default_factory=list)
    list_unsubscribe: bool = False
    automatic: bool = False


def _adres(wartosc: Any) -> tuple[str, str]:
    if isinstance(wartosc, list) and wartosc:
        return str(wartosc[0].get("email", "")).lower(), str(wartosc[0].get("name") or "")
    return "", ""


def _wiadomosc(konto: str, e: dict[str, Any]) -> MailMessage:
    nadawca, nazwa = _adres(e.get("from"))
    wartosci = e.get("bodyValues") or {}
    tresc = "".join(
        str((wartosci.get(c.get("partId")) or {}).get("value", "")) for c in e.get("textBody") or [] if c.get("partId")
    )
    odebrano = str(e.get("receivedAt") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")
    return MailMessage(
        id=e["id"], thread_id=e.get("threadId", ""), account=konto,
        message_id=(e.get("messageId") or [""])[0] if isinstance(e.get("messageId"), list) else "",
        subject=str(e.get("subject") or ""), from_addr=nadawca, from_name=nazwa,
        to_addrs=[a.get("email", "").lower() for a in e.get("to") or []],
        received_at=datetime.fromisoformat(odebrano).astimezone(UTC),
        unread="$seen" not in (e.get("keywords") or {}), preview=str(e.get("preview") or ""), body=tresc,
        in_reply_to=(e.get("inReplyTo") or [""])[0] if isinstance(e.get("inReplyTo"), list) else "",
        references=list(e.get("references") or []),
        list_unsubscribe=bool((e.get("header:List-Unsubscribe:asText") or "").strip()),
        automatic=bool(re.search(r"auto-", str(e.get("header:Auto-Submitted:asText") or ""), re.IGNORECASE)),
    )  # fmt: skip


class JmapClient:
    def __init__(self, url: str, mailbox: str, user: str, password: str, *, transport: httpx.AsyncBaseTransport | None = None,
                 timeout_s: float = 20.0) -> None:  # fmt: skip
        self.url = url.rstrip("/")
        self.mailbox = mailbox
        self._http = httpx.AsyncClient(auth=(user, password), transport=transport, timeout=timeout_s, follow_redirects=False)
        self._sesja: dict[str, Any] | None = None

    async def zamknij(self) -> None:
        await self._http.aclose()

    async def _pobierz_sesje(self) -> dict[str, Any]:
        if self._sesja is None:
            try:
                odpowiedz = await self._http.get(f"{self.url}/.well-known/jmap")
                odpowiedz.raise_for_status()
                self._sesja = odpowiedz.json()
            except (httpx.HTTPError, ValueError) as blad:
                raise JmapError(f"sesja JMAP niedostępna ({type(blad).__name__})") from blad
        return self._sesja

    async def sprawdz_logowanie(self) -> None:
        """Próba logowania (sesja JMAP z Basic Auth). Błąd = JmapError z kodem: auth_failed | unreachable | timeout."""
        try:
            odpowiedz = await self._http.get(f"{self.url}/.well-known/jmap")
        except httpx.TimeoutException as blad:
            raise JmapError("timeout") from blad
        except httpx.HTTPError as blad:
            raise JmapError("unreachable") from blad
        if odpowiedz.status_code in (401, 403):
            raise JmapError("auth_failed")
        if odpowiedz.status_code >= 400:
            raise JmapError("unreachable")
        try:
            sesja = odpowiedz.json()
        except ValueError as blad:
            raise JmapError("unreachable") from blad
        if not (sesja.get("primaryAccounts") or {}).get("urn:ietf:params:jmap:mail"):
            raise JmapError("auth_failed")

    async def _konto(self) -> tuple[str, str]:
        sesja = await self._pobierz_sesje()
        konto = (sesja.get("primaryAccounts") or {}).get("urn:ietf:params:jmap:mail")
        if not konto:
            raise JmapError("sesja JMAP bez konta poczty")
        return konto, sesja["apiUrl"]

    async def wywolaj(self, wywolania: list[list[Any]]) -> dict[str, dict[str, Any]]:
        """Wysyła paczkę wywołań; zwraca odpowiedzi po identyfikatorze wywołania."""
        _, api = await self._konto()
        try:
            odpowiedz = await self._http.post(api, json={"using": UZYWANE, "methodCalls": wywolania})
            odpowiedz.raise_for_status()
            dane = odpowiedz.json()
        except (httpx.HTTPError, ValueError) as blad:
            raise JmapError(f"wywołanie JMAP nieudane ({type(blad).__name__})") from blad
        wynik: dict[str, dict[str, Any]] = {}
        for nazwa, argumenty, id_wywolania in dane.get("methodResponses", []):
            if nazwa == "error":
                raise JmapError(f"błąd JMAP: {argumenty.get('type', 'nieznany')}")
            wynik[id_wywolania] = argumenty
        return wynik

    async def _skrzynka(self, rola: str) -> str:
        konto, _ = await self._konto()
        wynik = await self.wywolaj([["Mailbox/query", {"accountId": konto, "filter": {"role": rola}}, "m"]])
        identyfikatory = wynik["m"].get("ids") or []
        if not identyfikatory:
            raise JmapError(f"brak skrzynki o roli {rola}")
        return identyfikatory[0]

    async def list_messages(self, limit: int = 50, *, unread_only: bool = False, with_body: bool = False) -> list[MailMessage]:
        konto, _ = await self._konto()
        wejscie = await self._skrzynka("inbox")
        filtr: dict[str, Any] = {"inMailbox": wejscie}
        if unread_only:
            filtr["notKeyword"] = "$seen"
        wynik = await self.wywolaj([
            ["Email/query", {"accountId": konto, "filter": filtr, "sort": [{"property": "receivedAt", "isAscending": False}],
                             "limit": max(1, min(limit, 200))}, "q"],
            ["Email/get", {"accountId": konto, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"},
                           "properties": WLASCIWOSCI, "fetchTextBodyValues": with_body, "maxBodyValueBytes": 20000}, "g"],
        ])  # fmt: skip
        return [_wiadomosc(self.mailbox, e) for e in wynik["g"].get("list", [])]

    async def get_message(self, message_id: str) -> MailMessage | None:
        konto, _ = await self._konto()
        wynik = await self.wywolaj([["Email/get", {"accountId": konto, "ids": [message_id], "properties": WLASCIWOSCI,
                                                    "fetchTextBodyValues": True, "maxBodyValueBytes": 20000}, "g"]])  # fmt: skip
        lista = wynik["g"].get("list", [])
        return _wiadomosc(self.mailbox, lista[0]) if lista else None

    async def get_thread(self, thread_id: str) -> list[MailMessage]:
        """Wiadomości wątku od najstarszej."""
        konto, _ = await self._konto()
        wynik = await self.wywolaj([
            ["Thread/get", {"accountId": konto, "ids": [thread_id]}, "t"],
            ["Email/get", {"accountId": konto, "#ids": {"resultOf": "t", "name": "Thread/get", "path": "/list/*/emailIds"},
                           "properties": WLASCIWOSCI, "fetchTextBodyValues": True, "maxBodyValueBytes": 20000}, "g"],
        ])  # fmt: skip
        wiadomosci = [_wiadomosc(self.mailbox, e) for e in wynik["g"].get("list", [])]
        return sorted(wiadomosci, key=lambda m: m.received_at)

    async def mark_read(self, message_id: str) -> None:
        konto, _ = await self._konto()
        await self.wywolaj([["Email/set", {"accountId": konto, "update": {message_id: {"keywords/$seen": True}}}, "s"]])

    async def find_sent(self, message_id_header: str) -> str | None:
        """Identyfikator wysłanej wiadomości o danym Message-ID (w dowolnej skrzynce, bez słowa `$draft`) albo None.

        Służy do sprawdzenia, czy ponowienie po błędzie transportu nie wyśle odpowiedzi drugi raz: zgłoszona wiadomość
        traci `$draft` (onSuccessUpdateEmail w `send`), a sam szkic bez zgłoszenia go zachowuje.
        """
        konto, _ = await self._konto()
        wynik = await self.wywolaj([["Email/query", {
            "accountId": konto, "filter": {"header": ["Message-ID", message_id_header.strip("<>")], "notKeyword": "$draft"},
            "limit": 1,
        }, "q"]])  # fmt: skip
        identyfikatory = wynik["q"].get("ids") or []
        return str(identyfikatory[0]) if identyfikatory else None

    async def send(self, to: list[str], subject: str, body: str, *, in_reply_to: str = "", references: list[str] | None = None,
                   message_id: str = "") -> str:  # fmt: skip
        """Tworzy wiadomość i składa ją do wysłania (EmailSubmission); zwraca identyfikator wiadomości.

        `message_id` (np. `<uuid@domena>`) ustawia nagłówek Message-ID, po którym `find_sent` rozpozna wysłaną wiadomość.
        """
        konto, _ = await self._konto()
        szkice = await self._skrzynka("drafts")
        tozsamosci = await self.wywolaj([["Identity/get", {"accountId": konto}, "i"]])
        lista = tozsamosci["i"].get("list") or []
        if not lista:
            raise JmapError("brak tożsamości nadawcy")
        nadawca = {"email": lista[0]["email"], "name": lista[0].get("name") or ""}
        wiadomosc: dict[str, Any] = {
            "mailboxIds": {szkice: True}, "keywords": {"$draft": True}, "from": [nadawca],
            "to": [{"email": a} for a in to], "subject": subject,
            "textBody": [{"partId": "t", "type": "text/plain"}], "bodyValues": {"t": {"value": body}},
        }  # fmt: skip
        if message_id:
            wiadomosc["messageId"] = [message_id.strip("<>")]
        if in_reply_to:
            wiadomosc["inReplyTo"] = [in_reply_to]
            wiadomosc["references"] = [*(references or []), in_reply_to]
        wynik = await self.wywolaj([
            ["Email/set", {"accountId": konto, "create": {"d": wiadomosc}}, "e"],
            ["EmailSubmission/set", {"accountId": konto, "create": {"s": {"identityId": lista[0]["id"], "emailId": "#d"}},
                                      "onSuccessUpdateEmail": {"#s": {"keywords/$draft": None}}}, "u"],
        ])  # fmt: skip
        utworzono = (wynik["e"].get("created") or {}).get("d")
        if not utworzono or not (wynik["u"].get("created") or {}).get("s"):
            raise JmapError("serwer nie przyjął wiadomości do wysłania")
        return str(utworzono["id"])
