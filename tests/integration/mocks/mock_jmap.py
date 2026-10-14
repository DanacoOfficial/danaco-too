"""Atrapa serwera JMAP (Stalwart) dla testów: sesja, Mailbox/Email/Thread/Identity/EmailSubmission w pamięci.

Każde konto (Basic auth) ma własną skrzynkę. Aplikacja ASGI jest podpinana do klienta httpx przez ASGITransport —
bez sieci i bez portów. Pomocnik `dodaj_wiadomosc` buduje wiadomości w formacie JMAP.
"""

from __future__ import annotations

import base64
import itertools
from typing import Any

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

BAZA = "http://jmap.test"
ODPOWIEDZ_ID = itertools.count(1)


class AtrapaJmap:
    def __init__(self, konta: dict[str, str]) -> None:
        self.konta = konta  # użytkownik → hasło
        self.poczta: dict[str, dict[str, dict[str, Any]]] = {u: {} for u in konta}
        self.wyslane: dict[str, list[dict[str, Any]]] = {u: [] for u in konta}
        self.zapytania: list[tuple[str, str]] = []  # (użytkownik, metoda) — do sprawdzeń w testach
        self.niedostepna: set[str] = set()
        self.app = Starlette(routes=[
            Route("/.well-known/jmap", self._sesja, methods=["GET"]),
            Route("/jmap/", self._api, methods=["POST"]),
        ])  # fmt: skip

    def transport(self) -> httpx.ASGITransport:
        return httpx.ASGITransport(app=self.app)

    # --- dane -------------------------------------------------------------------------------------------------

    def dodaj_wiadomosc(self, uzytkownik: str, *, nadawca: str, temat: str, tresc: str, nazwa: str = "", id_: str | None = None,
                        watek: str | None = None, odebrano: str = "2026-10-14T08:00:00Z", przeczytana: bool = False,
                        list_unsubscribe: str = "") -> str:  # fmt: skip
        identyfikator = id_ or f"m{next(ODPOWIEDZ_ID)}"
        self.poczta[uzytkownik][identyfikator] = {
            "id": identyfikator, "threadId": watek or f"t-{identyfikator}", "messageId": [f"<{identyfikator}@zrodlo.test>"],
            "from": [{"email": nadawca, "name": nazwa}], "to": [{"email": f"{uzytkownik}@danaco-group.pl"}], "subject": temat,
            "receivedAt": odebrano, "keywords": {"$seen": True} if przeczytana else {}, "preview": tresc[:200],
            "textBody": [{"partId": "1"}], "bodyValues": {"1": {"value": tresc}},
            "header:List-Unsubscribe:asText": list_unsubscribe, "header:Auto-Submitted:asText": "",
            "mailboxIds": {"mb-inbox": True},
        }  # fmt: skip
        return identyfikator

    # --- protokół ---------------------------------------------------------------------------------------------

    def _uzytkownik(self, request: Request) -> str | None:
        naglowek = request.headers.get("authorization", "")
        if not naglowek.startswith("Basic "):
            return None
        uzytkownik, _, haslo = base64.b64decode(naglowek[6:]).decode().partition(":")
        return uzytkownik if self.konta.get(uzytkownik) == haslo else None

    async def _sesja(self, request: Request) -> JSONResponse:
        uzytkownik = self._uzytkownik(request)
        if uzytkownik is None or uzytkownik in self.niedostepna:
            return JSONResponse({"type": "unauthorized"}, status_code=401 if uzytkownik is None else 503)
        return JSONResponse({
            "apiUrl": f"{BAZA}/jmap/", "username": uzytkownik,
            "accounts": {f"a-{uzytkownik}": {"name": uzytkownik}},
            "primaryAccounts": {"urn:ietf:params:jmap:mail": f"a-{uzytkownik}"},
        })  # fmt: skip

    async def _api(self, request: Request) -> JSONResponse:
        uzytkownik = self._uzytkownik(request)
        if uzytkownik is None:
            return JSONResponse({"type": "unauthorized"}, status_code=401)
        wynik: list[list[Any]] = []
        for nazwa, argumenty, id_wywolania in (await request.json())["methodCalls"]:
            self.zapytania.append((uzytkownik, nazwa))
            argumenty = self._rozwin_odwolania(argumenty, wynik)
            wynik.append([nazwa, getattr(self, "_" + nazwa.replace("/", "_"))(uzytkownik, argumenty), id_wywolania])
        return JSONResponse({"methodResponses": wynik})

    @staticmethod
    def _rozwin_odwolania(argumenty: dict[str, Any], poprzednie: list[list[Any]]) -> dict[str, Any]:
        wynik = {}
        for klucz, wartosc in argumenty.items():
            if klucz.startswith("#") and isinstance(wartosc, dict) and "resultOf" in wartosc:
                zrodlo = next(o for o in poprzednie if o[2] == wartosc["resultOf"])[1]
                sciezka = [c for c in wartosc["path"].split("/") if c]
                biezace: Any = [zrodlo]
                for czesc in sciezka:
                    if czesc == "*":
                        biezace = [x for b in biezace for x in b]
                    else:
                        biezace = [b[czesc] for b in biezace]
                splaszczone = [x for b in biezace for x in (b if isinstance(b, list) else [b])]
                wynik[klucz[1:]] = splaszczone
            else:
                wynik[klucz] = wartosc
        return wynik

    def _Mailbox_query(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"ids": [{"inbox": "mb-inbox", "drafts": "mb-drafts"}[a["filter"]["role"]]]}

    def _Email_query(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        filtr = a.get("filter", {})
        wiadomosci = [m for m in self.poczta[u].values() if filtr.get("inMailbox") in m["mailboxIds"]]
        if filtr.get("notKeyword"):
            wiadomosci = [m for m in wiadomosci if filtr["notKeyword"] not in m["keywords"]]
        wiadomosci.sort(key=lambda m: m["receivedAt"], reverse=True)
        return {"ids": [m["id"] for m in wiadomosci[: a.get("limit", 50)]]}

    def _Email_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        lista = [self.poczta[u][i] for i in a["ids"] if i in self.poczta[u]]
        return {"list": lista, "notFound": [i for i in a["ids"] if i not in self.poczta[u]]}

    def _Thread_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"list": [{"id": t, "emailIds": [m["id"] for m in self.poczta[u].values() if m["threadId"] == t]} for t in a["ids"]]}

    def _Identity_get(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        return {"list": [{"id": f"id-{u}", "email": f"{u}@danaco-group.pl", "name": u}]}

    def _Email_set(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        utworzono = {}
        for klucz, dane in (a.get("create") or {}).items():
            identyfikator = f"s{next(ODPOWIEDZ_ID)}"
            self.poczta[u][identyfikator] = {**dane, "id": identyfikator, "threadId": f"t-{identyfikator}", "receivedAt": "2026-10-14T09:00:00Z"}
            utworzono[klucz] = {"id": identyfikator}
        for identyfikator, zmiany in (a.get("update") or {}).items():
            for sciezka, wartosc in zmiany.items():
                self.poczta[u][identyfikator]["keywords"][sciezka.split("/", 1)[1]] = wartosc
        self._ostatnio_utworzone = utworzono
        return {"created": utworzono}

    def _EmailSubmission_set(self, u: str, a: dict[str, Any]) -> dict[str, Any]:
        utworzono = {}
        for klucz, dane in (a.get("create") or {}).items():
            identyfikator = dane["emailId"]
            if identyfikator.startswith("#"):
                identyfikator = self._ostatnio_utworzone[identyfikator[1:]]["id"]
            self.wyslane[u].append(self.poczta[u][identyfikator])
            utworzono[klucz] = {"id": f"sub-{identyfikator}"}
        return {"created": utworzono}
