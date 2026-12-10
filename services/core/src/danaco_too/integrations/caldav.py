# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/caldav.py
# Responsibility:   Implements caldav.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kalendarz CalDAV (Stalwart): odczyt wydarzeń w oknie czasu i propozycja wolnych terminów. Bez zapisu do kalendarza."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx

NS = {"d": "DAV:", "c": "urn:ietf:params:xml:ns:caldav"}


class CalDavError(Exception):
    """Klasa opisuje błąd transportu albo odpowiedzi CalDAV (bez poświadczeń)."""


@dataclass(frozen=True)
class CalendarEvent:
    uid: str
    start: datetime
    end: datetime
    summary: str
    all_day: bool = False


def _unfold_lines(text: str) -> list[str]:
    result: list[str] = []
    for line in text.replace("\r\n", "\n").split("\n"):
        if line[:1] in {" ", "\t"} and result:
            result[-1] += line[1:]
        elif line:
            result.append(line)
    return result


def _time(value: str, params: str, default: ZoneInfo) -> tuple[datetime, bool]:
    if "VALUE=DATE" in params and "T" not in value:
        d = date(int(value[0:4]), int(value[4:6]), int(value[6:8]))
        return datetime(d.year, d.month, d.day, tzinfo=default), True
    components = re.fullmatch(r"(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?", value)
    if components is None:
        raise ValueError("nieobsługiwany format czasu iCalendar")
    year, month, day, hour, minute, second = (int(x) for x in components.groups())
    if value.endswith("Z"):
        return datetime(year, month, day, hour, minute, second, tzinfo=UTC), False
    tzid = re.search(r"TZID=([^;:]+)", params)
    try:
        zone = ZoneInfo(tzid.group(1)) if tzid else default
    except Exception:  # noqa: BLE001 - nieznana strefa: strefa domyślna
        zone = default
    return datetime(year, month, day, hour, minute, second, tzinfo=zone), False


def _duration(value: str) -> timedelta:
    m = re.fullmatch(r"P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value)
    if not m:
        return timedelta(hours=1)
    week, days, hour, min_, sec = (int(x or 0) for x in m.groups())
    return timedelta(weeks=week, days=days, hours=hour, minutes=min_, seconds=sec)


def _decode_text(value: str) -> str:
    """Funkcja odkodowuje TEXT iCalendar (RFC 5545 §3.3.11): sekwencje z ukośnikiem wstecznym zamieniają się na znak dosłowny, a sekwencje n i N na nowy wiersz."""
    result: list[str] = []
    i = 0
    while i < len(value):
        char = value[i]
        if char == "\\" and i + 1 < len(value):
            next_item = value[i + 1]
            result.append("\n" if next_item in ("n", "N") else next_item)
            i += 2
        else:
            result.append(char)
            i += 1
    return "".join(result)


def parse_ical(text: str, zone: str = "Europe/Warsaw") -> list[CalendarEvent]:
    """Wydarzenia VEVENT z treści iCalendar (powtarzanie rozwija serwer przez `expand`).

    Właściwości zbierane są wyłącznie z samego VEVENT — zagnieżdżone komponenty (na przykład VALARM) są pomijane
    (śledzenie BEGIN/END). Wydarzenia STATUS:CANCELLED oraz TRANSP:TRANSPARENT (nie zajmują czasu) są odrzucane.
    """
    default = ZoneInfo(zone)
    events: list[CalendarEvent] = []
    current: dict[str, tuple[str, str]] | None = None
    nesting = 0  # Komponenty zagnieżdżone w VEVENT (VALARM i tym podobne): ich właściwości nie należą do wydarzenia.
    for line in _unfold_lines(text):
        if line == "BEGIN:VEVENT" and current is None:
            current, nesting = {}, 0
        elif current is None:
            continue
        elif line.startswith("BEGIN:"):
            nesting += 1
        elif line == "END:VEVENT" and nesting == 0:
            try:
                status = current.get("STATUS", ("", ""))[1].strip().upper()
                transp = current.get("TRANSP", ("", ""))[1].strip().upper()
                if status == "CANCELLED" or transp == "TRANSPARENT":
                    continue  # Odwołane albo nie zajmujące czasu: pomijamy.
                start, whole_day = _time(current["DTSTART"][1], current["DTSTART"][0], default)
                if "DTEND" in current:
                    end, _ = _time(current["DTEND"][1], current["DTEND"][0], default)
                elif "DURATION" in current:
                    end = start + _duration(current["DURATION"][1])
                else:
                    end = start + (timedelta(days=1) if whole_day else timedelta())
                summary = _decode_text(current.get("SUMMARY", ("", ""))[1])
                events.append(CalendarEvent(current.get("UID", ("", ""))[1], start, end, summary, whole_day))
            except (KeyError, ValueError):
                pass  # Uszkodzone wydarzenie nie psuje reszty kalendarza.
            finally:
                current = None
        elif line.startswith("END:"):
            if nesting > 0:
                nesting -= 1
        elif nesting == 0 and ":" in line:
            name_and_params, _, value = line.partition(":")
            name, _, params = name_and_params.partition(";")
            current.setdefault(name.upper(), (params, value))
    return events


def parse_multistatus(text: str) -> ET.Element:
    """Funkcja parsuje odpowiedź CalDAV i odrzuca dokument z DTD.

    Odpowiedź multistatus nigdy nie potrzebuje deklaracji DOCTYPE ani ENTITY, a tylko one pozwalają na encje zewnętrzne
    i rozwijanie encji („billion laughs”); bez nich parser expat nie wczytuje niczego spoza dokumentu.
    """
    if "<!DOCTYPE" in text or "<!ENTITY" in text:
        raise ET.ParseError("dokument CalDAV z deklaracją DTD")
    return ET.fromstring(text)


class CalDavClient:
    def __init__(self, url: str, user: str, password: str, *, zone: str = "Europe/Warsaw",
                 transport: httpx.AsyncBaseTransport | None = None, timeout_s: float = 20.0) -> None:  # fmt: skip
        self.url = url
        self.zone = zone
        self._http = httpx.AsyncClient(auth=(user, password), transport=transport, timeout=timeout_s)

    async def close(self) -> None:
        await self._http.aclose()

    async def events(self, start: datetime, end: datetime) -> list[CalendarEvent]:
        def marker(t: datetime) -> str:
            return t.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")

        body = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data>'
            f'<c:expand start="{marker(start)}" end="{marker(end)}"/></c:calendar-data></d:prop>'
            '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">'
            f'<c:time-range start="{marker(start)}" end="{marker(end)}"/></c:comp-filter></c:comp-filter></c:filter>'
            "</c:calendar-query>"
        )
        try:
            answer = await self._http.request("REPORT", self.url, content=body, headers={"Depth": "1", "Content-Type": "application/xml"})
            answer.raise_for_status()
            root = parse_multistatus(answer.text)
        except (httpx.HTTPError, ET.ParseError) as error:
            raise CalDavError(f"odczyt CalDAV nieudany ({type(error).__name__})") from error
        events: list[CalendarEvent] = []
        for data in root.iterfind(".//c:calendar-data", NS):
            events.extend(parse_ical(data.text or "", self.zone))
        return sorted((w for w in events if w.end > start and w.start < end), key=lambda w: w.start)


def free_slots(
    busy: list[CalendarEvent], od: datetime, do: datetime, duration: timedelta, *, hours: tuple[int, int] = (9, 17),
    zone: str = "Europe/Warsaw", count: int = 3, step: timedelta = timedelta(minutes=30),
) -> list[tuple[datetime, datetime]]:  # fmt: skip
    """Funkcja zwraca pierwsze `ile` wolnych okien w godzinach pracy (dni robocze) między `od` a `do`; krok siatki wynosi 30 minut."""
    tz = ZoneInfo(zone)
    step_minutes = step.seconds // 60

    def align(t: datetime) -> datetime:
        t = t.replace(second=0, microsecond=0)
        rest = t.minute % step_minutes
        return t + (step - timedelta(minutes=rest)) if rest else t

    candidate = align(od.astimezone(tz))
    results: list[tuple[datetime, datetime]] = []
    window_end = do.astimezone(tz)
    while candidate + duration <= window_end and len(results) < count:
        day_start = candidate.replace(hour=hours[0], minute=0)
        day_end = candidate.replace(hour=hours[1], minute=0)
        if candidate.weekday() >= 5 or candidate + duration > day_end:
            candidate = (candidate + timedelta(days=1)).replace(hour=hours[0], minute=0)
            continue
        if candidate < day_start:
            candidate = day_start
            continue
        end = candidate + duration
        collision = next((z for z in busy if z.start < end and z.end > candidate), None)
        if collision is None:
            results.append((candidate, end))
            candidate = end
        else:
            candidate = align(max(candidate + step, collision.end.astimezone(tz)))
    return results


def proposal_text(subject: str, deadlines: list[tuple[datetime, datetime]], zone: str = "Europe/Warsaw") -> str:
    """Treść propozycji terminu (do szkicu odpowiedzi; wysyłka podlega zasadom autonomii kategorii `scheduling`)."""
    if not deadlines:
        return f"Dzień dobry,\n\nw najbliższym czasie nie mam wolnych terminów w sprawie: {subject}. Odezwę się z nowymi propozycjami."
    tz = ZoneInfo(zone)
    days = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"]
    lines = [
        f"- {days[a.astimezone(tz).weekday()]} {a.astimezone(tz):%d.%m.%Y}, {a.astimezone(tz):%H:%M}–{b.astimezone(tz):%H:%M}"
        for a, b in deadlines
    ]
    return f"Dzień dobry,\n\nw sprawie: {subject} proponuję jeden z terminów:\n" + "\n".join(lines) + "\n\nProszę o wskazanie dogodnego."

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
