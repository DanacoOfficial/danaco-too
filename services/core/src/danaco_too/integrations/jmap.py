# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/jmap.py
# Responsibility:   Implements jmap.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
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

from ..constants import PAGE_SIZE

USED = [
    "urn:ietf:params:jmap:core",
    "urn:ietf:params:jmap:mail",
    "urn:ietf:params:jmap:submission",
]
PROPERTIES = [
    "id", "threadId", "messageId", "inReplyTo", "references", "from", "to", "cc", "subject", "receivedAt",
    "keywords", "preview", "header:List-Unsubscribe:asText", "header:Auto-Submitted:asText",
    "textBody", "bodyValues",
]  # fmt: skip


class JmapError(Exception):
    """Klasa opisuje błąd transportu albo odpowiedzi JMAP (bez treści wiadomości i bez poświadczeń)."""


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


def _address(value: Any) -> tuple[str, str]:
    if isinstance(value, list) and value:
        return str(value[0].get("email", "")).lower(), str(value[0].get("name") or "")
    return "", ""


def _message(account: str, e: dict[str, Any]) -> MailMessage:
    sender, name = _address(e.get("from"))
    values = e.get("bodyValues") or {}
    content = "".join(
        str((values.get(c.get("partId")) or {}).get("value", "")) for c in e.get("textBody") or [] if c.get("partId")
    )
    received = str(e.get("receivedAt") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")
    return MailMessage(
        id=e["id"], thread_id=e.get("threadId", ""), account=account,
        message_id=(e.get("messageId") or [""])[0] if isinstance(e.get("messageId"), list) else "",
        subject=str(e.get("subject") or ""), from_addr=sender, from_name=name,
        to_addrs=[a.get("email", "").lower() for a in e.get("to") or []],
        received_at=datetime.fromisoformat(received).astimezone(UTC),
        unread="$seen" not in (e.get("keywords") or {}), preview=str(e.get("preview") or ""), body=content,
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
        self._session: dict[str, Any] | None = None

    async def close(self) -> None:
        await self._http.aclose()

    async def _fetch_session(self) -> dict[str, Any]:
        if self._session is None:
            try:
                answer = await self._http.get(f"{self.url}/.well-known/jmap")
                answer.raise_for_status()
                self._session = answer.json()
            except (httpx.HTTPError, ValueError) as error:
                raise JmapError(f"sesja JMAP niedostępna ({type(error).__name__})") from error
        return self._session

    async def check_login(self) -> None:
        """Funkcja próbuje zalogować (sesja JMAP z Basic Auth). Błąd to JmapError z kodem: auth_failed | unreachable | timeout."""
        try:
            answer = await self._http.get(f"{self.url}/.well-known/jmap")
        except httpx.TimeoutException as error:
            raise JmapError("timeout") from error
        except httpx.HTTPError as error:
            raise JmapError("unreachable") from error
        if answer.status_code in (401, 403):
            raise JmapError("auth_failed")
        if answer.status_code >= 400:
            raise JmapError("unreachable")
        try:
            session = answer.json()
        except ValueError as error:
            raise JmapError("unreachable") from error
        if not (session.get("primaryAccounts") or {}).get("urn:ietf:params:jmap:mail"):
            raise JmapError("auth_failed")

    async def _account(self) -> tuple[str, str]:
        session = await self._fetch_session()
        account = (session.get("primaryAccounts") or {}).get("urn:ietf:params:jmap:mail")
        if not account:
            raise JmapError("sesja JMAP bez konta poczty")
        return account, session["apiUrl"]

    async def call(self, calls: list[list[Any]]) -> dict[str, dict[str, Any]]:
        """Wysyła paczkę wywołań; zwraca odpowiedzi po identyfikatorze wywołania."""
        _, api = await self._account()
        try:
            answer = await self._http.post(api, json={"using": USED, "methodCalls": calls})
            answer.raise_for_status()
            data = answer.json()
        except (httpx.HTTPError, ValueError) as error:
            raise JmapError(f"wywołanie JMAP nieudane ({type(error).__name__})") from error
        result: dict[str, dict[str, Any]] = {}
        for name, args, call_id in data.get("methodResponses", []):
            if name == "error":
                raise JmapError(f"błąd JMAP: {args.get('type', 'nieznany')}")
            result[call_id] = args
        return result

    async def _mailbox(self, role: str) -> str:
        account, _ = await self._account()
        result = await self.call([["Mailbox/query", {"accountId": account, "filter": {"role": role}}, "m"]])
        identifiers = result["m"].get("ids") or []
        if not identifiers:
            raise JmapError(f"brak skrzynki o roli {role}")
        return identifiers[0]

    async def list_messages(self, limit: int = PAGE_SIZE, *, unread_only: bool = False, with_body: bool = False) -> list[MailMessage]:
        account, _ = await self._account()
        input_value = await self._mailbox("inbox")
        filter_value: dict[str, Any] = {"inMailbox": input_value}
        if unread_only:
            filter_value["notKeyword"] = "$seen"
        result = await self.call([
            ["Email/query", {"accountId": account, "filter": filter_value, "sort": [{"property": "receivedAt", "isAscending": False}],
                             "limit": max(1, min(limit, 200))}, "q"],
            ["Email/get", {"accountId": account, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"},
                           "properties": PROPERTIES, "fetchTextBodyValues": with_body, "maxBodyValueBytes": 20000}, "g"],
        ])  # fmt: skip
        return [_message(self.mailbox, e) for e in result["g"].get("list", [])]

    async def get_message(self, message_id: str) -> MailMessage | None:
        account, _ = await self._account()
        result = await self.call([["Email/get", {"accountId": account, "ids": [message_id], "properties": PROPERTIES,
                                                    "fetchTextBodyValues": True, "maxBodyValueBytes": 20000}, "g"]])  # fmt: skip
        items = result["g"].get("list", [])
        return _message(self.mailbox, items[0]) if items else None

    async def get_thread(self, thread_id: str) -> list[MailMessage]:
        """Funkcja zwraca wiadomości wątku od najstarszej."""
        account, _ = await self._account()
        result = await self.call([
            ["Thread/get", {"accountId": account, "ids": [thread_id]}, "t"],
            ["Email/get", {"accountId": account, "#ids": {"resultOf": "t", "name": "Thread/get", "path": "/list/*/emailIds"},
                           "properties": PROPERTIES, "fetchTextBodyValues": True, "maxBodyValueBytes": 20000}, "g"],
        ])  # fmt: skip
        messages = [_message(self.mailbox, e) for e in result["g"].get("list", [])]
        return sorted(messages, key=lambda m: m.received_at)

    async def mark_read(self, message_id: str) -> None:
        account, _ = await self._account()
        await self.call([["Email/set", {"accountId": account, "update": {message_id: {"keywords/$seen": True}}}, "s"]])

    async def find_sent(self, message_id_header: str) -> str | None:
        """Funkcja zwraca identyfikator wysłanej wiadomości o danym Message-ID (w dowolnej skrzynce, bez słowa `$draft`) albo None.

        Służy do sprawdzenia, czy ponowienie po błędzie transportu nie wyśle odpowiedzi drugi raz: zgłoszona wiadomość
        traci `$draft` (onSuccessUpdateEmail w `send`), a sam szkic bez zgłoszenia go zachowuje.
        """
        account, _ = await self._account()
        result = await self.call([["Email/query", {
            "accountId": account, "filter": {"header": ["Message-ID", message_id_header.strip("<>")], "notKeyword": "$draft"},
            "limit": 1,
        }, "q"]])  # fmt: skip
        identifiers = result["q"].get("ids") or []
        return str(identifiers[0]) if identifiers else None

    async def send(self, to: list[str], subject: str, body: str, *, in_reply_to: str = "", references: list[str] | None = None,
                   message_id: str = "") -> str:  # fmt: skip
        """Tworzy wiadomość i składa ją do wysłania (EmailSubmission); zwraca identyfikator wiadomości.

        `message_id` (na przykład `<uuid@domena>`) ustawia nagłówek Message-ID, po którym `find_sent` rozpozna wysłaną wiadomość.
        """
        account, _ = await self._account()
        drafts = await self._mailbox("drafts")
        identities = await self.call([["Identity/get", {"accountId": account}, "i"]])
        items = identities["i"].get("list") or []
        if not items:
            raise JmapError("brak tożsamości nadawcy")
        sender = {"email": items[0]["email"], "name": items[0].get("name") or ""}
        message: dict[str, Any] = {
            "mailboxIds": {drafts: True}, "keywords": {"$draft": True}, "from": [sender],
            "to": [{"email": a} for a in to], "subject": subject,
            "textBody": [{"partId": "t", "type": "text/plain"}], "bodyValues": {"t": {"value": body}},
        }  # fmt: skip
        if message_id:
            message["messageId"] = [message_id.strip("<>")]
        if in_reply_to:
            message["inReplyTo"] = [in_reply_to]
            message["references"] = [*(references or []), in_reply_to]
        result = await self.call([
            ["Email/set", {"accountId": account, "create": {"d": message}}, "e"],
            ["EmailSubmission/set", {"accountId": account, "create": {"s": {"identityId": items[0]["id"], "emailId": "#d"}},
                                      "onSuccessUpdateEmail": {"#s": {"keywords/$draft": None}}}, "u"],
        ])  # fmt: skip
        createdAt = (result["e"].get("created") or {}).get("d")
        if not createdAt or not (result["u"].get("created") or {}).get("s"):
            raise JmapError("serwer nie przyjął wiadomości do wysłania")
        return str(createdAt["id"])

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
