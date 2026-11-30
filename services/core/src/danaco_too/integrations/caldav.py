# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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
    """Błąd transportu albo odpowiedzi CalDAV (bez poświadczeń)."""


@dataclass(frozen=True)
class CalendarEvent:
    uid: str
    start: datetime
    end: datetime
    summary: str
    all_day: bool = False


def _rozwin_linie(tekst: str) -> list[str]:
    wynik: list[str] = []
    for linia in tekst.replace("\r\n", "\n").split("\n"):
        if linia[:1] in {" ", "\t"} and wynik:
            wynik[-1] += linia[1:]
        elif linia:
            wynik.append(linia)
    return wynik


def _czas(wartosc: str, parametry: str, domyslna: ZoneInfo) -> tuple[datetime, bool]:
    if "VALUE=DATE" in parametry and "T" not in wartosc:
        d = date(int(wartosc[0:4]), int(wartosc[4:6]), int(wartosc[6:8]))
        return datetime(d.year, d.month, d.day, tzinfo=domyslna), True
    skladniki = re.fullmatch(r"(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?", wartosc)
    if skladniki is None:
        raise ValueError("nieobsługiwany format czasu iCalendar")
    rok, miesiac, dzien, godzina, minuta, sekunda = (int(x) for x in skladniki.groups())
    if wartosc.endswith("Z"):
        return datetime(rok, miesiac, dzien, godzina, minuta, sekunda, tzinfo=UTC), False
    tzid = re.search(r"TZID=([^;:]+)", parametry)
    try:
        strefa = ZoneInfo(tzid.group(1)) if tzid else domyslna
    except Exception:  # noqa: BLE001 - nieznana strefa: strefa domyślna
        strefa = domyslna
    return datetime(rok, miesiac, dzien, godzina, minuta, sekunda, tzinfo=strefa), False


def _czas_trwania(wartosc: str) -> timedelta:
    m = re.fullmatch(r"P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", wartosc)
    if not m:
        return timedelta(hours=1)
    tyg, dni, godz, min_, sek = (int(x or 0) for x in m.groups())
    return timedelta(weeks=tyg, days=dni, hours=godz, minutes=min_, seconds=sek)


def _odkoduj_tekst(wartosc: str) -> str:
    """Odkodowanie TEXT iCalendar (RFC 5545 §3.3.11): \\\\ → \\, \\; → ;, \\, → , , \\n/\\N → nowy wiersz."""
    wynik: list[str] = []
    i = 0
    while i < len(wartosc):
        znak = wartosc[i]
        if znak == "\\" and i + 1 < len(wartosc):
            nast = wartosc[i + 1]
            wynik.append("\n" if nast in ("n", "N") else nast)
            i += 2
        else:
            wynik.append(znak)
            i += 1
    return "".join(wynik)


def parsuj_ical(tekst: str, strefa: str = "Europe/Warsaw") -> list[CalendarEvent]:
    """Wydarzenia VEVENT z treści iCalendar (powtarzanie rozwija serwer przez `expand`).

    Właściwości zbierane są wyłącznie z samego VEVENT — zagnieżdżone komponenty (np. VALARM) są pomijane
    (śledzenie BEGIN/END). Wydarzenia STATUS:CANCELLED oraz TRANSP:TRANSPARENT (nie zajmują czasu) są odrzucane.
    """
    domyslna = ZoneInfo(strefa)
    wydarzenia: list[CalendarEvent] = []
    biezace: dict[str, tuple[str, str]] | None = None
    zagniezdzenie = 0  # komponenty zagnieżdżone w VEVENT (VALARM itp.): ich właściwości nie należą do wydarzenia
    for linia in _rozwin_linie(tekst):
        if linia == "BEGIN:VEVENT" and biezace is None:
            biezace, zagniezdzenie = {}, 0
        elif biezace is None:
            continue
        elif linia.startswith("BEGIN:"):
            zagniezdzenie += 1
        elif linia == "END:VEVENT" and zagniezdzenie == 0:
            try:
                status = biezace.get("STATUS", ("", ""))[1].strip().upper()
                transp = biezace.get("TRANSP", ("", ""))[1].strip().upper()
                if status == "CANCELLED" or transp == "TRANSPARENT":
                    continue  # odwołane albo nie zajmujące czasu: pomijamy
                poczatek, caly_dzien = _czas(biezace["DTSTART"][1], biezace["DTSTART"][0], domyslna)
                if "DTEND" in biezace:
                    koniec, _ = _czas(biezace["DTEND"][1], biezace["DTEND"][0], domyslna)
                elif "DURATION" in biezace:
                    koniec = poczatek + _czas_trwania(biezace["DURATION"][1])
                else:
                    koniec = poczatek + (timedelta(days=1) if caly_dzien else timedelta())
                podsumowanie = _odkoduj_tekst(biezace.get("SUMMARY", ("", ""))[1])
                wydarzenia.append(CalendarEvent(biezace.get("UID", ("", ""))[1], poczatek, koniec, podsumowanie, caly_dzien))
            except (KeyError, ValueError):
                pass  # uszkodzone wydarzenie nie psuje reszty kalendarza
            finally:
                biezace = None
        elif linia.startswith("END:"):
            if zagniezdzenie > 0:
                zagniezdzenie -= 1
        elif zagniezdzenie == 0 and ":" in linia:
            nazwa_i_parametry, _, wartosc = linia.partition(":")
            nazwa, _, parametry = nazwa_i_parametry.partition(";")
            biezace.setdefault(nazwa.upper(), (parametry, wartosc))
    return wydarzenia


class CalDavClient:
    def __init__(self, url: str, user: str, password: str, *, strefa: str = "Europe/Warsaw",
                 transport: httpx.AsyncBaseTransport | None = None, timeout_s: float = 20.0) -> None:  # fmt: skip
        self.url = url
        self.strefa = strefa
        self._http = httpx.AsyncClient(auth=(user, password), transport=transport, timeout=timeout_s)

    async def zamknij(self) -> None:
        await self._http.aclose()

    async def events(self, start: datetime, end: datetime) -> list[CalendarEvent]:
        def znacznik(t: datetime) -> str:
            return t.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")

        cialo = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data>'
            f'<c:expand start="{znacznik(start)}" end="{znacznik(end)}"/></c:calendar-data></d:prop>'
            '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">'
            f'<c:time-range start="{znacznik(start)}" end="{znacznik(end)}"/></c:comp-filter></c:comp-filter></c:filter>'
            "</c:calendar-query>"
        )
        try:
            odpowiedz = await self._http.request("REPORT", self.url, content=cialo, headers={"Depth": "1", "Content-Type": "application/xml"})
            odpowiedz.raise_for_status()
            korzen = ET.fromstring(odpowiedz.text)
        except (httpx.HTTPError, ET.ParseError) as blad:
            raise CalDavError(f"odczyt CalDAV nieudany ({type(blad).__name__})") from blad
        wydarzenia: list[CalendarEvent] = []
        for dane in korzen.iterfind(".//c:calendar-data", NS):
            wydarzenia.extend(parsuj_ical(dane.text or "", self.strefa))
        return sorted((w for w in wydarzenia if w.end > start and w.start < end), key=lambda w: w.start)


def wolne_terminy(
    zajete: list[CalendarEvent], od: datetime, do: datetime, czas_trwania: timedelta, *, godziny: tuple[int, int] = (9, 17),
    strefa: str = "Europe/Warsaw", ile: int = 3, krok: timedelta = timedelta(minutes=30),
) -> list[tuple[datetime, datetime]]:  # fmt: skip
    """Pierwsze `ile` wolnych okien w godzinach pracy (dni robocze) między `od` a `do`; krok siatki 30 minut."""
    tz = ZoneInfo(strefa)
    minuty_kroku = krok.seconds // 60

    def wyrownaj(t: datetime) -> datetime:
        t = t.replace(second=0, microsecond=0)
        reszta = t.minute % minuty_kroku
        return t + (krok - timedelta(minutes=reszta)) if reszta else t

    kandydat = wyrownaj(od.astimezone(tz))
    wyniki: list[tuple[datetime, datetime]] = []
    koniec_okna = do.astimezone(tz)
    while kandydat + czas_trwania <= koniec_okna and len(wyniki) < ile:
        poczatek_dnia = kandydat.replace(hour=godziny[0], minute=0)
        koniec_dnia = kandydat.replace(hour=godziny[1], minute=0)
        if kandydat.weekday() >= 5 or kandydat + czas_trwania > koniec_dnia:
            kandydat = (kandydat + timedelta(days=1)).replace(hour=godziny[0], minute=0)
            continue
        if kandydat < poczatek_dnia:
            kandydat = poczatek_dnia
            continue
        koniec = kandydat + czas_trwania
        kolizja = next((z for z in zajete if z.start < koniec and z.end > kandydat), None)
        if kolizja is None:
            wyniki.append((kandydat, koniec))
            kandydat = koniec
        else:
            kandydat = wyrownaj(max(kandydat + krok, kolizja.end.astimezone(tz)))
    return wyniki


def tekst_propozycji(temat: str, terminy: list[tuple[datetime, datetime]], strefa: str = "Europe/Warsaw") -> str:
    """Treść propozycji terminu (do szkicu odpowiedzi; wysyłka podlega zasadom autonomii kategorii `scheduling`)."""
    if not terminy:
        return f"Dzień dobry,\n\nw najbliższym czasie nie mam wolnych terminów w sprawie: {temat}. Odezwę się z nowymi propozycjami."
    tz = ZoneInfo(strefa)
    dni = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"]
    wiersze = [
        f"- {dni[a.astimezone(tz).weekday()]} {a.astimezone(tz):%d.%m.%Y}, {a.astimezone(tz):%H:%M}–{b.astimezone(tz):%H:%M}"
        for a, b in terminy
    ]
    return f"Dzień dobry,\n\nw sprawie: {temat} proponuję jeden z terminów:\n" + "\n".join(wiersze) + "\n\nProszę o wskazanie dogodnego."
