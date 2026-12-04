# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Adapter JMAP, klient CalDAV, parser iCalendar i wolne terminy — na atrapach serwerów (bez sieci)."""

import sys
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

KORZEN = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(KORZEN / "tests" / "integration" / "mocks"))

try:
    import mock_caldav
    import mock_jmap
    from danaco_too.integrations.caldav import (
        CalDavClient,
        CalDavError,
        CalendarEvent,
        parsuj_ical,
        tekst_propozycji,
        wolne_terminy,
    )
    from danaco_too.integrations.jmap import JmapClient, JmapError
    from danaco_too.integrations.settings import ETYKIETA_ASYSTENTA, wczytaj_ustawienia
except ImportError as blad:
    raise unittest.SkipTest(f"brak zależności atrap: {blad}") from blad

WAW = "Europe/Warsaw"


class TestUstawienia(unittest.TestCase):
    def test_domyslne_skrzynki_i_hasla_ze_zmiennych(self) -> None:
        u = wczytaj_ustawienia({
            "DANACO_TOO_MAIL_PASSWORD": "wspolne", "DANACO_TOO_MAIL_PASSWORD_DNAHARNOWICZ_COM": "osobne",
            "DANACO_TOO_MAIL_USER_DNAHARNOWICZ_NAH": "nah@danaco-group.pl",
        })  # fmt: skip
        self.assertEqual([m.name for m in u.mailboxes], ["dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah"])
        self.assertEqual(u.mailbox("dnaharnowicz").password, "wspolne")
        self.assertEqual(u.mailbox("dnaharnowicz-com").password, "osobne")
        self.assertEqual(u.mailbox("dnaharnowicz-nah").user, "nah@danaco-group.pl")
        self.assertNotIn("osobne", repr(u))
        self.assertEqual(u.jmap_url, "http://127.0.0.1:2580")
        self.assertEqual(u.assistant_label, ETYKIETA_ASYSTENTA)

    def test_walidacja_godzin_pracy_i_male_litery_domen(self) -> None:
        self.assertEqual(wczytaj_ustawienia({"DANACO_TOO_WORKING_HOURS": "[8, 16]"}).working_hours, (8, 16))
        for zle in ("[17, 9]", "[9]", "[-1, 10]", "[9, 25]", '["a", "b"]', "[9, 9]"):
            self.assertEqual(wczytaj_ustawienia({"DANACO_TOO_WORKING_HOURS": zle}).working_hours, (9, 17), zle)
        u = wczytaj_ustawienia({"DANACO_TOO_OWN_DOMAINS": '["Danaco-Group.PL", "FIRMA.pl"]'})
        self.assertEqual(u.own_domains, ("danaco-group.pl", "firma.pl"))

    def test_plik_mail_env(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as katalog:
            plik = Path(katalog) / "mail.env"
            plik.write_text('DANACO_TOO_MAIL_PASSWORD_DNAHARNOWICZ="z pliku"\n# komentarz\n', encoding="utf-8")
            u = wczytaj_ustawienia({"DANACO_TOO_MAIL_ENV_FILE": str(plik)})
            self.assertEqual(u.mailbox("dnaharnowicz").password, "z pliku")


class TestJmap(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.serwer = mock_jmap.AtrapaJmap({"dnaharnowicz": "tajne-1", "dnaharnowicz-com": "tajne-2"})

    def klient(self, nazwa: str = "dnaharnowicz", haslo: str = "tajne-1") -> JmapClient:
        return JmapClient(mock_jmap.BAZA, nazwa, nazwa, haslo, transport=self.serwer.transport())

    async def test_lista_odczyt_watek_i_oznaczenie(self) -> None:
        a = self.serwer.dodaj_wiadomosc("dnaharnowicz", nadawca="ola@poczta.test", nazwa="Ola", temat="Plan", tresc="Pierwsza",
                                        watek="w1", odebrano="2026-10-14T07:00:00Z")  # fmt: skip
        self.serwer.dodaj_wiadomosc("dnaharnowicz", nadawca="ola@poczta.test", temat="Re: Plan", tresc="Druga", watek="w1",
                                    odebrano="2026-10-14T08:00:00Z", przeczytana=True)  # fmt: skip
        self.serwer.dodaj_wiadomosc("dnaharnowicz", nadawca="x@y.test", temat="Inna", tresc="Trzecia", odebrano="2026-10-14T06:00:00Z")
        k = self.klient()
        try:
            wszystkie = await k.list_messages(10, with_body=True)
            self.assertEqual([m.subject for m in wszystkie], ["Re: Plan", "Plan", "Inna"])
            self.assertEqual(wszystkie[1].from_name, "Ola")
            self.assertTrue(wszystkie[1].unread and not wszystkie[0].unread)
            self.assertEqual(wszystkie[1].body, "Pierwsza")
            self.assertEqual(len(await k.list_messages(10, unread_only=True)), 2)
            self.assertEqual((await k.get_message(a)).subject, "Plan")
            self.assertIsNone(await k.get_message("brak"))
            watek = await k.get_thread("w1")
            self.assertEqual([m.body for m in watek], ["Pierwsza", "Druga"])
            await k.mark_read(a)
            self.assertEqual(len(await k.list_messages(10, unread_only=True)), 1)
        finally:
            await k.zamknij()

    async def test_wysylka_tworzy_wiadomosc_i_skladanie(self) -> None:
        k = self.klient()
        try:
            identyfikator = await k.send(["ola@poczta.test"], "Re: Plan", "Treść odpowiedzi", in_reply_to="<m1@zrodlo.test>")
        finally:
            await k.zamknij()
        wyslana = self.serwer.wyslane["dnaharnowicz"][0]
        self.assertEqual(wyslana["id"], identyfikator)
        self.assertEqual(wyslana["to"], [{"email": "ola@poczta.test"}])
        self.assertEqual(wyslana["inReplyTo"], ["<m1@zrodlo.test>"])
        self.assertEqual(wyslana["bodyValues"]["t"]["value"], "Treść odpowiedzi")
        self.assertEqual(wyslana["from"][0]["email"], "dnaharnowicz@danaco-group.pl")

    async def test_skrzynki_sa_rozdzielne_a_zle_haslo_daje_blad_bez_hasla(self) -> None:
        self.serwer.dodaj_wiadomosc("dnaharnowicz-com", nadawca="a@b.test", temat="T", tresc="x")
        k = self.klient("dnaharnowicz", "tajne-1")
        try:
            self.assertEqual(await k.list_messages(), [])
        finally:
            await k.zamknij()
        zly = self.klient("dnaharnowicz", "zle-haslo-XYZ")
        try:
            with self.assertRaises(JmapError) as kontekst:
                await zly.list_messages()
            self.assertNotIn("zle-haslo-XYZ", str(kontekst.exception))
        finally:
            await zly.zamknij()

    async def test_serwer_niedostepny(self) -> None:
        self.serwer.niedostepna.add("dnaharnowicz")
        k = self.klient()
        try:
            with self.assertRaises(JmapError):
                await k.list_messages()
        finally:
            await k.zamknij()


class TestICalendar(unittest.TestCase):
    def test_parser_formatow_czasu_dnia_i_czasu_trwania(self) -> None:
        tekst = (
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\n"
            "SUMMARY:Zebranie\\, zespół\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:b\r\nDTSTART;TZID=Europe/Warsaw:20261015T100000\r\nDURATION:PT90M\r\nSUMMARY:Długi\r\n tytuł\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:c\r\nDTSTART;VALUE=DATE:20261016\r\nSUMMARY:Cały dzień\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:zly\r\nSUMMARY:bez daty\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        )
        w = parsuj_ical(tekst, WAW)
        self.assertEqual([x.uid for x in w], ["a", "b", "c"])
        self.assertEqual(w[0].summary, "Zebranie, zespół")
        self.assertEqual(w[1].end - w[1].start, timedelta(minutes=90))
        self.assertEqual(w[1].start.astimezone(UTC).hour, 8)  # 10:00 CEST = 08:00 UTC
        self.assertEqual(w[1].summary, "Długitytuł")
        self.assertTrue(w[2].all_day)

    def test_pomija_odwolane_i_przezroczyste_oraz_zagniezdzone_komponenty(self) -> None:
        tekst = (
            "BEGIN:VCALENDAR\r\n"
            # odwołane: pomijane
            "BEGIN:VEVENT\r\nUID:odw\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:X\r\nEND:VEVENT\r\n"
            # przezroczyste (nie zajmuje czasu): pomijane
            "BEGIN:VEVENT\r\nUID:prz\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nTRANSP:TRANSPARENT\r\nSUMMARY:Y\r\nEND:VEVENT\r\n"
            # z alarmem: właściwości VALARM (własny TRANSP/SUMMARY) nie mogą nadpisać wydarzenia
            "BEGIN:VEVENT\r\nUID:ok\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nSUMMARY:Spotkanie\r\n"
            "BEGIN:VALARM\r\nTRIGGER:-PT15M\r\nTRANSP:TRANSPARENT\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\n"
            "END:VCALENDAR\r\n"
        )
        w = parsuj_ical(tekst, WAW)
        self.assertEqual([x.uid for x in w], ["ok"])
        self.assertEqual(w[0].summary, "Spotkanie")

    def test_odkodowanie_tekstu_ical(self) -> None:
        tekst = (
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:e\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\n"
            "SUMMARY:a\\; b\\, c\\\\d\\Ne\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        )
        w = parsuj_ical(tekst, WAW)
        self.assertEqual(w[0].summary, "a; b, c\\d\ne")


class TestWolneTerminy(unittest.TestCase):
    def test_omija_zajete_weekend_i_poza_godzinami(self) -> None:
        # środa 14.10.2026, 07:00 UTC = 09:00 w Warszawie
        od = datetime(2026, 10, 14, 7, 0, tzinfo=UTC)
        zajete = [
            CalendarEvent("1", datetime(2026, 10, 14, 7, 0, tzinfo=UTC), datetime(2026, 10, 14, 8, 30, tzinfo=UTC), "Zajęte rano"),
            CalendarEvent("2", datetime(2026, 10, 14, 9, 0, tzinfo=UTC), datetime(2026, 10, 14, 10, 0, tzinfo=UTC), "Środek dnia"),
        ]
        sloty = wolne_terminy(zajete, od, od + timedelta(days=7), timedelta(minutes=60), strefa=WAW, ile=4)
        self.assertEqual(len(sloty), 4)
        tz = ZoneInfo(WAW)
        for a, b in sloty:
            lokalny, koniec = a.astimezone(tz), b.astimezone(tz)
            self.assertLess(lokalny.weekday(), 5)
            self.assertGreaterEqual(lokalny.hour, 9)
            self.assertLessEqual(koniec.hour * 60 + koniec.minute, 17 * 60)
            self.assertFalse(any(z.start < b and z.end > a for z in zajete), (a, b))
        # 10:30–11:00 lokalnie jest za krótkie na godzinę, więc pierwszy termin to 12:00 (10:00 UTC), po drugim spotkaniu
        self.assertEqual(sloty[0][0], datetime(2026, 10, 14, 10, 0, tzinfo=UTC))
        # piątek po południu, okno kończy się w poniedziałek → termin dopiero w poniedziałek
        piatek = datetime(2026, 10, 16, 14, 30, tzinfo=UTC)
        nastepny = wolne_terminy([], piatek, piatek + timedelta(days=5), timedelta(minutes=60), strefa=WAW, ile=1)
        self.assertEqual(nastepny[0][0].astimezone(tz).weekday(), 0)

    def test_tekst_propozycji(self) -> None:
        tekst = tekst_propozycji("Plan", [(datetime(2026, 10, 14, 8, 30, tzinfo=UTC), datetime(2026, 10, 14, 9, 30, tzinfo=UTC))], WAW)
        self.assertIn("środa 14.10.2026, 10:30–11:30", tekst)
        self.assertIn("nie mam wolnych terminów", tekst_propozycji("Plan", [], WAW))


class TestCalDav(unittest.IsolatedAsyncioTestCase):
    async def test_odczyt_wydarzen_w_oknie(self) -> None:
        serwer = mock_caldav.AtrapaCalDav("dnaharnowicz", "haslo-cal")
        t = datetime(2026, 10, 14, 8, 0, tzinfo=UTC)
        serwer.wydarzenia = [
            mock_caldav.ical("w", t, t + timedelta(hours=1), "W oknie"),
            mock_caldav.ical("poza", t + timedelta(days=30), t + timedelta(days=30, hours=1), "Za miesiąc"),
        ]
        k = CalDavClient(mock_caldav.ADRES_KALENDARZA, "dnaharnowicz", "haslo-cal", transport=serwer.transport())
        try:
            wyniki = await k.events(t - timedelta(hours=1), t + timedelta(days=7))
        finally:
            await k.zamknij()
        self.assertEqual([w.uid for w in wyniki], ["w"])
        zly = CalDavClient(mock_caldav.ADRES_KALENDARZA, "dnaharnowicz", "zle", transport=serwer.transport())
        try:
            with self.assertRaises(CalDavError):
                await zly.events(t, t + timedelta(days=1))
        finally:
            await zly.zamknij()


if __name__ == "__main__":
    unittest.main()
