# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Atrapa serwera CalDAV: odpowiada na REPORT calendar-query zestawem wydarzeń iCalendar (Basic auth)."""

from __future__ import annotations

import base64
from datetime import datetime

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

BAZA = "http://caldav.test"
ADRES_KALENDARZA = f"{BAZA}/dav/cal/dnaharnowicz/default/"


def ical(uid: str, poczatek: datetime, koniec: datetime, tytul: str) -> str:
    def z(t: datetime) -> str:
        return t.strftime("%Y%m%dT%H%M%SZ")

    return (
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//atrapa//EN\r\nBEGIN:VEVENT\r\n"
        f"UID:{uid}\r\nDTSTART:{z(poczatek)}\r\nDTEND:{z(koniec)}\r\nSUMMARY:{tytul}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    )


class AtrapaCalDav:
    def __init__(self, uzytkownik: str, haslo: str) -> None:
        self.uzytkownik, self.haslo = uzytkownik, haslo
        self.wydarzenia: list[str] = []  # surowe VCALENDAR
        self.zapytania = 0
        self.app = Starlette(routes=[Route("/dav/cal/dnaharnowicz/default/", self._report, methods=["REPORT"])])

    def transport(self) -> httpx.ASGITransport:
        return httpx.ASGITransport(app=self.app)

    async def _report(self, request: Request) -> Response:
        naglowek = request.headers.get("authorization", "")
        if naglowek != "Basic " + base64.b64encode(f"{self.uzytkownik}:{self.haslo}".encode()).decode():
            return Response(status_code=401)
        self.zapytania += 1
        czesci = "".join(
            f'<d:response><d:href>/dav/cal/dnaharnowicz/default/{i}.ics</d:href><d:propstat><d:prop><c:calendar-data>'
            f"{dane.replace('&', '&amp;')}</c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"
            for i, dane in enumerate(self.wydarzenia)
        )
        cialo = f'<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">{czesci}</d:multistatus>'
        return Response(cialo, status_code=207, media_type="application/xml")
