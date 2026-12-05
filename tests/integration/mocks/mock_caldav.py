# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/mocks/mock_caldav.py
# Responsibility:   Implements mock_caldav.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Atrapa serwera CalDAV: odpowiada na REPORT calendar-query zestawem wydarzeń iCalendar (Basic auth)."""

from __future__ import annotations

import base64
from datetime import datetime

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

BASE = "http://caldav.test"
CALENDAR_ADDRESS = f"{BASE}/dav/cal/dnaharnowicz/default/"


def ical(uid: str, start: datetime, end: datetime, title: str) -> str:
    def z(t: datetime) -> str:
        return t.strftime("%Y%m%dT%H%M%SZ")

    return (
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//atrapa//EN\r\nBEGIN:VEVENT\r\n"
        f"UID:{uid}\r\nDTSTART:{z(start)}\r\nDTEND:{z(end)}\r\nSUMMARY:{title}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    )


class CalDavStub:
    def __init__(self, user: str, password: str) -> None:
        self.user, self.password = user, password
        self.events: list[str] = []  # Pole zawiera surowe VCALENDAR.
        self.queries = 0
        self.app = Starlette(routes=[Route("/dav/cal/dnaharnowicz/default/", self._report, methods=["REPORT"])])

    def transport(self) -> httpx.ASGITransport:
        return httpx.ASGITransport(app=self.app)

    async def _report(self, request: Request) -> Response:
        header = request.headers.get("authorization", "")
        if header != "Basic " + base64.b64encode(f"{self.user}:{self.password}".encode()).decode():
            return Response(status_code=401)
        self.queries += 1
        parts = "".join(
            f'<d:response><d:href>/dav/cal/dnaharnowicz/default/{i}.ics</d:href><d:propstat><d:prop><c:calendar-data>'
            f"{data.replace('&', '&amp;')}</c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"
            for i, data in enumerate(self.events)
        )
        body = f'<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">{parts}</d:multistatus>'
        return Response(body, status_code=207, media_type="application/xml")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
