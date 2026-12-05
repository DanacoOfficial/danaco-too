# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/mocks/mock_jmap.py
# Responsibility:   Implements mock_jmap.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Atrapa serwera JMAP (Stalwart) dla testów: sesja, Mailbox/Email/Thread/Identity/EmailSubmission w pamięci.

Każde konto (Basic auth) ma własną skrzynkę. Aplikacja ASGI jest podpinana do klienta httpx przez ASGITransport —
bez sieci i bez portów. Pomocnik `add_message` buduje wiadomości w formacie JMAP.
"""

from __future__ import annotations

import base64
import itertools
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

BASE = "http://jmap.test"
ANSWER_ID = itertools.count(1)


class JmapStub:
    def __init__(self, accounts: dict[str, str]) -> None:
        self.accounts = accounts  # użytkownik → hasło
        self.mail: dict[str, dict[str, dict[str, Any]]] = {u: {} for u in accounts}
        self.sent: dict[str, list[dict[str, Any]]] = {u: [] for u in accounts}
        self.queries: list[tuple[str, str]] = []  # (użytkownik, metoda) — do sprawdzeń w testach
        self.unavailable: set[str] = set()
        # awarie wysyłki do testów ponowień: ile kolejnych wywołań ma się nie powieść
        self.send_response_loss = 0  # serwer przyjął i zgłosił wiadomość, ale odpowiedź nie dotarła (timeout klienta)
        self.reject_report = 0  # Email/set się udał, EmailSubmission/set zwraca notCreated (wiadomość zostaje szkicem)
        self.app = Starlette(routes=[
            Route("/.well-known/jmap", self._session, methods=["GET"]),
            Route("/jmap/", self._api, methods=["POST"]),
        ])  # fmt: skip

    def transport(self) -> httpx.ASGITransport:
        return httpx.ASGITransport(app=self.app)

    # --- dane -------------------------------------------------------------------------------------------------

    def add_message(self, user: str, *, sender: str, subject: str, content: str, name: str = "", id_: str | None = None,
                        thread: str | None = None, received: str | None = None, read: bool = False,
                        list_unsubscribe: str = "") -> str:  # fmt: skip
        if received is None:  # domyślnie świeża wiadomość (retencja treści osób trzecich pomija stare)
            received = (datetime.now(UTC) - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        identifier = id_ or f"m{next(ANSWER_ID)}"
        self.mail[user][identifier] = {
            "id": identifier, "threadId": thread or f"t-{identifier}", "messageId": [f"<{identifier}@zrodlo.test>"],
            "from": [{"email": sender, "name": name}], "to": [{"email": f"{user}@danaco-group.pl"}], "subject": subject,
            "receivedAt": received, "keywords": {"$seen": True} if read else {}, "preview": content[:200],
            "textBody": [{"partId": "1"}], "bodyValues": {"1": {"value": content}},
            "header:List-Unsubscribe:asText": list_unsubscribe, "header:Auto-Submitted:asText": "",
            "mailboxIds": {"mb-inbox": True},
        }  # fmt: skip
        return identifier

    # --- protokół ---------------------------------------------------------------------------------------------

    def _user(self, request: Request) -> str | None:
        header = request.headers.get("authorization", "")
        if not header.startswith("Basic "):
            return None
        user, _, password = base64.b64decode(header[6:]).decode().partition(":")
        return user if self.accounts.get(user) == password else None

    async def _session(self, request: Request) -> JSONResponse:
        user = self._user(request)
        if user is None or user in self.unavailable:
            return JSONResponse({"type": "unauthorized"}, status_code=401 if user is None else 503)
        return JSONResponse({
            "apiUrl": f"{BASE}/jmap/", "username": user,
            "accounts": {f"a-{user}": {"name": user}},
            "primaryAccounts": {"urn:ietf:params:jmap:mail": f"a-{user}"},
        })  # fmt: skip

    async def _api(self, request: Request) -> JSONResponse:
        user = self._user(request)
        if user is None:
            return JSONResponse({"type": "unauthorized"}, status_code=401)
        result: list[list[Any]] = []
        reported = False
        for name, args, call_id in (await request.json())["methodCalls"]:
            self.queries.append((user, name))
            args = self._expand_revocations(args, result)
            result.append([name, getattr(self, "_" + name.replace("/", "_"))(user, args), call_id])
            reported = reported or (name == "EmailSubmission/set" and bool(result[-1][1].get("created")))
        if reported and self.send_response_loss > 0:
            self.send_response_loss -= 1
            raise httpx.ReadTimeout("odpowiedź serwera nie dotarła")  # skutek (wysłana wiadomość) zostaje po stronie serwera
        return JSONResponse({"methodResponses": result})

    @staticmethod
    def _expand_revocations(args: dict[str, Any], previous_items: list[list[Any]]) -> dict[str, Any]:
        result = {}
        for key, value in args.items():
            if key.startswith("#") and isinstance(value, dict) and "resultOf" in value:
                source = next(o for o in previous_items if o[2] == value["resultOf"])[1]
                path = [c for c in value["path"].split("/") if c]
                current: Any = [source]
                for part in path:
                    if part == "*":
                        current = [x for b in current for x in b]
                    else:
                        current = [b[part] for b in current]
                flattened = [x for b in current for x in (b if isinstance(b, list) else [b])]
                result[key[1:]] = flattened
            else:
                result[key] = value
        return result

    def _Mailbox_query(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"ids": [{"inbox": "mb-inbox", "drafts": "mb-drafts", "sent": "mb-sent"}[a["filter"]["role"]]]}

    def _Email_query(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        filter_value = a.get("filter", {})
        messages = list(self.mail[u].values())
        if filter_value.get("inMailbox"):
            messages = [m for m in messages if filter_value["inMailbox"] in m["mailboxIds"]]
        if filter_value.get("notKeyword"):
            messages = [m for m in messages if filter_value["notKeyword"] not in m["keywords"]]
        if filter_value.get("header"):  # ["Message-ID", wartość]: dopasowanie po identyfikatorze (bez nawiasów ostrych)
            name, *value = filter_value["header"]
            if name.lower() != "message-id":
                raise ValueError(f"atrapa obsługuje tylko filtr nagłówka Message-ID, nie {name}")
            searched = (value[0] if value else "").strip("<>")
            messages = [m for m in messages if searched in [i.strip("<>") for i in m.get("messageId") or []]]
        messages.sort(key=lambda m: m["receivedAt"], reverse=True)
        return {"ids": [m["id"] for m in messages[: a.get("limit", 50)]]}

    def _Email_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        items = [self.mail[u][i] for i in a["ids"] if i in self.mail[u]]
        return {"list": items, "notFound": [i for i in a["ids"] if i not in self.mail[u]]}

    def _Thread_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"list": [{"id": t, "emailIds": [m["id"] for m in self.mail[u].values() if m["threadId"] == t]} for t in a["ids"]]}

    def _Identity_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"list": [{"id": f"id-{u}", "email": f"{u}@danaco-group.pl", "name": u}]}

    def _Email_set(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        createdAt = {}
        for key, data in (a.get("create") or {}).items():
            identifier = f"s{next(ANSWER_ID)}"
            self.mail[u][identifier] = {**data, "id": identifier, "threadId": f"t-{identifier}", "receivedAt": "2026-10-14T09:00:00Z"}
            createdAt[key] = {"id": identifier}
        for identifier, changes in (a.get("update") or {}).items():
            for path, value in changes.items():
                self.mail[u][identifier]["keywords"][path.split("/", 1)[1]] = value
        self._last_created = createdAt
        return {"created": createdAt}

    def _EmailSubmission_set(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        if self.reject_report > 0:
            self.reject_report -= 1
            return {"created": None, "notCreated": {k: {"type": "forbidden"} for k in (a.get("create") or {})}}
        createdAt = {}
        for key, data in (a.get("create") or {}).items():
            identifier = data["emailId"]
            if identifier.startswith("#"):
                identifier = self._last_created[identifier[1:]]["id"]
            self.sent[u].append(self.mail[u][identifier])
            createdAt[key] = {"id": f"sub-{identifier}", "emailId": identifier}
        # onSuccessUpdateEmail: zmiany wiadomości po zgłoszeniu (np. zdjęcie $draft); serwer przenosi ją też do „Wysłane”
        for revocation, changes in (a.get("onSuccessUpdateEmail") or {}).items():
            if revocation.startswith("#") and revocation[1:] in createdAt:
                message = self.mail[u][createdAt[revocation[1:]]["emailId"]]
                for path, value in changes.items():
                    word = path.split("/", 1)[1]
                    if value is None:
                        message["keywords"].pop(word, None)
                    else:
                        message["keywords"][word] = value
                message["mailboxIds"] = {"mb-sent": True}
        return {"created": createdAt}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
