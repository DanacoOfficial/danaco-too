# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_calendar_jmap.py
# Responsibility:   Implements test_calendar_jmap.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter JMAP, klient CalDAV, parser iCalendar i wolne terminy — na mockach serwerów (bez sieci)."""

import sys
import unittest
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests" / "integration" / "mocks"))

try:
    import mock_caldav
    import mock_jmap
    from danaco_too.config import ConfigError
    from danaco_too.integrations.caldav import (
        CalDavClient,
        CalDavError,
        CalendarEvent,
        free_slots,
        parse_ical,
        parse_multistatus,
        proposal_text,
    )
    from danaco_too.integrations.jmap import JmapClient, JmapError
    from danaco_too.integrations.settings import ASSISTANT_LABEL, load_settings
except ImportError as error:
    raise unittest.SkipTest(f"brak zależności atrap: {error}") from error

WAW = "Europe/Warsaw"


class TestSettings(unittest.TestCase):
    def test_default_mailboxes_and_passwords_from_variables(self) -> None:
        u = load_settings({
            "DANACO_TOO_MAIL_PASSWORD": "shared", "DANACO_TOO_MAIL_PASSWORD_DNAHARNOWICZ_COM": "separate",
            "DANACO_TOO_MAIL_USER_DNAHARNOWICZ_NAH": "nah@danaco-group.pl",
        })  # fmt: skip
        self.assertEqual([m.name for m in u.mailboxes], ["dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah"])
        self.assertEqual(u.mailbox("dnaharnowicz").password, "shared")
        self.assertEqual(u.mailbox("dnaharnowicz-com").password, "separate")
        self.assertEqual(u.mailbox("dnaharnowicz-nah").user, "nah@danaco-group.pl")
        self.assertNotIn("separate", repr(u))
        self.assertEqual(u.jmap_url, "http://127.0.0.1:2580")
        self.assertEqual(u.assistant_label, ASSISTANT_LABEL)

    def test_working_hours_validation_and_lowercase_domains(self) -> None:
        self.assertEqual(load_settings({"DANACO_TOO_WORKING_HOURS": "[8, 16]"}).working_hours, (8, 16))
        for invalid in ("[17, 9]", "[9]", "[-1, 10]", "[9, 25]", '["a", "b"]', "[9, 9]"):
            with self.assertRaises(ConfigError, msg=invalid):
                load_settings({"DANACO_TOO_WORKING_HOURS": invalid})
        u = load_settings({"DANACO_TOO_OWN_DOMAINS": '["Danaco-Group.PL", "FIRMA.pl"]'})
        self.assertEqual(u.own_domains, ("danaco-group.pl", "firma.pl"))

    def test_mail_env_file(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "mail.env"
            file.write_text('DANACO_TOO_MAIL_PASSWORD_DNAHARNOWICZ="z pliku"\n# komentarz\n', encoding="utf-8")
            u = load_settings({"DANACO_TOO_MAIL_ENV_FILE": str(file)})
            self.assertEqual(u.mailbox("dnaharnowicz").password, "z pliku")


class TestJmap(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.server = mock_jmap.JmapStub({"dnaharnowicz": "secret-1", "dnaharnowicz-com": "secret-2"})

    def client(self, name: str = "dnaharnowicz", password: str = "secret-1") -> JmapClient:
        return JmapClient(mock_jmap.BASE, name, name, password, transport=self.server.transport())

    async def test_list_read_thread_and_marking(self) -> None:
        a = self.server.add_message("dnaharnowicz", sender="ola@poczta.test", name="Ola", subject="Plan", content="Pierwsza",
                                        thread="w1", received="2026-10-14T07:00:00Z")  # fmt: skip
        self.server.add_message("dnaharnowicz", sender="ola@poczta.test", subject="Re: Plan", content="Druga", thread="w1",
                                    received="2026-10-14T08:00:00Z", read=True)  # fmt: skip
        self.server.add_message("dnaharnowicz", sender="x@y.test", subject="Inna", content="Trzecia", received="2026-10-14T06:00:00Z")
        k = self.client()
        try:
            all_items = await k.list_messages(10, with_body=True)
            self.assertEqual([m.subject for m in all_items], ["Re: Plan", "Plan", "Inna"])
            self.assertEqual(all_items[1].from_name, "Ola")
            self.assertTrue(all_items[1].unread and not all_items[0].unread)
            self.assertEqual(all_items[1].body, "Pierwsza")
            self.assertEqual(len(await k.list_messages(10, unread_only=True)), 2)
            self.assertEqual((await k.get_message(a)).subject, "Plan")
            self.assertIsNone(await k.get_message("none"))
            thread = await k.get_thread("w1")
            self.assertEqual([m.body for m in thread], ["Pierwsza", "Druga"])
            await k.mark_read(a)
            self.assertEqual(len(await k.list_messages(10, unread_only=True)), 1)
        finally:
            await k.close()

    async def test_send_creates_message_and_composition(self) -> None:
        k = self.client()
        try:
            identifier = await k.send(["ola@poczta.test"], "Re: Plan", "Treść odpowiedzi", in_reply_to="<m1@zrodlo.test>")
        finally:
            await k.close()
        sent = self.server.sent["dnaharnowicz"][0]
        self.assertEqual(sent["id"], identifier)
        self.assertEqual(sent["to"], [{"email": "ola@poczta.test"}])
        self.assertEqual(sent["inReplyTo"], ["<m1@zrodlo.test>"])
        self.assertEqual(sent["bodyValues"]["t"]["value"], "Treść odpowiedzi")
        self.assertEqual(sent["from"][0]["email"], "dnaharnowicz@danaco-group.pl")

    async def test_mailboxes_are_separate_and_bad_password_gives_error_without_password(self) -> None:
        self.server.add_message("dnaharnowicz-com", sender="a@b.test", subject="T", content="x")
        k = self.client("dnaharnowicz", "secret-1")
        try:
            self.assertEqual(await k.list_messages(), [])
        finally:
            await k.close()
        invalid = self.client("dnaharnowicz", "invalid-password-XYZ")
        try:
            with self.assertRaises(JmapError) as context:
                await invalid.list_messages()
            self.assertNotIn("invalid-password-XYZ", str(context.exception))
        finally:
            await invalid.close()

    async def test_server_unavailable(self) -> None:
        self.server.unavailable.add("dnaharnowicz")
        k = self.client()
        try:
            with self.assertRaises(JmapError):
                await k.list_messages()
        finally:
            await k.close()


class TestICalendar(unittest.TestCase):
    def test_time_day_and_duration_format_parser(self) -> None:
        text = (
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\n"
            "SUMMARY:Zebranie\\, zespół\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:b\r\nDTSTART;TZID=Europe/Warsaw:20261015T100000\r\nDURATION:PT90M\r\nSUMMARY:Długi\r\n tytuł\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:c\r\nDTSTART;VALUE=DATE:20261016\r\nSUMMARY:Cały dzień\r\nEND:VEVENT\r\n"
            "BEGIN:VEVENT\r\nUID:zly\r\nSUMMARY:bez daty\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        )
        w = parse_ical(text, WAW)
        self.assertEqual([x.uid for x in w], ["a", "b", "c"])
        self.assertEqual(w[0].summary, "Zebranie, zespół")
        self.assertEqual(w[1].end - w[1].start, timedelta(minutes=90))
        self.assertEqual(w[1].start.astimezone(UTC).hour, 8)  # 10:00 CEST = 08:00 UTC.
        self.assertEqual(w[1].summary, "Długitytuł")
        self.assertTrue(w[2].all_day)

    def test_skips_cancelled_and_transparent_and_nested_components(self) -> None:
        text = (
            "BEGIN:VCALENDAR\r\n"
            # Odwołane wydarzenia są pomijane.
            "BEGIN:VEVENT\r\nUID:odw\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:X\r\nEND:VEVENT\r\n"
            # Przezroczyste (nie zajmuje czasu): pomijane.
            "BEGIN:VEVENT\r\nUID:prz\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nTRANSP:TRANSPARENT\r\nSUMMARY:Y\r\nEND:VEVENT\r\n"
            # Z alarmem: właściwości VALARM (własny TRANSP/SUMMARY) nie mogą nadpisać wydarzenia.
            "BEGIN:VEVENT\r\nUID:ok\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\nSUMMARY:Spotkanie\r\n"
            "BEGIN:VALARM\r\nTRIGGER:-PT15M\r\nTRANSP:TRANSPARENT\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\n"
            "END:VCALENDAR\r\n"
        )
        w = parse_ical(text, WAW)
        self.assertEqual([x.uid for x in w], ["ok"])
        self.assertEqual(w[0].summary, "Spotkanie")

    def test_ical_text_decoding(self) -> None:
        text = (
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:e\r\nDTSTART:20261014T080000Z\r\nDTEND:20261014T090000Z\r\n"
            "SUMMARY:a\\; b\\, c\\\\d\\Ne\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        )
        w = parse_ical(text, WAW)
        self.assertEqual(w[0].summary, "a; b, c\\d\ne")


class TestFreeSlots(unittest.TestCase):
    def test_skips_busy_weekend_and_outside_hours(self) -> None:
        # Środa 14.10.2026, 07:00 UTC to 09:00 w Warszawie.
        od = datetime(2026, 10, 14, 7, 0, tzinfo=UTC)
        busy = [
            CalendarEvent("1", datetime(2026, 10, 14, 7, 0, tzinfo=UTC), datetime(2026, 10, 14, 8, 30, tzinfo=UTC), "Zajęte rano"),
            CalendarEvent("2", datetime(2026, 10, 14, 9, 0, tzinfo=UTC), datetime(2026, 10, 14, 10, 0, tzinfo=UTC), "Środek dnia"),
        ]
        slots = free_slots(busy, od, od + timedelta(days=7), timedelta(minutes=60), zone=WAW, count=4)
        self.assertEqual(len(slots), 4)
        tz = ZoneInfo(WAW)
        for a, b in slots:
            local, end = a.astimezone(tz), b.astimezone(tz)
            self.assertLess(local.weekday(), 5)
            self.assertGreaterEqual(local.hour, 9)
            self.assertLessEqual(end.hour * 60 + end.minute, 17 * 60)
            self.assertFalse(any(z.start < b and z.end > a for z in busy), (a, b))
        # 10:30–11:00 lokalnie jest za krótkie na godzinę, więc pierwszy termin to 12:00 (10:00 UTC), po drugim spotkaniu.
        self.assertEqual(slots[0][0], datetime(2026, 10, 14, 10, 0, tzinfo=UTC))
        # Piątek po południu, okno kończy się w poniedziałek, następnie termin dopiero w poniedziałek.
        friday = datetime(2026, 10, 16, 14, 30, tzinfo=UTC)
        next_item = free_slots([], friday, friday + timedelta(days=5), timedelta(minutes=60), zone=WAW, count=1)
        self.assertEqual(next_item[0][0].astimezone(tz).weekday(), 0)

    def test_proposal_text(self) -> None:
        text = proposal_text("Plan", [(datetime(2026, 10, 14, 8, 30, tzinfo=UTC), datetime(2026, 10, 14, 9, 30, tzinfo=UTC))], WAW)
        self.assertIn("środa 14.10.2026, 10:30–11:30", text)
        self.assertIn("nie mam wolnych terminów", proposal_text("Plan", [], WAW))


class TestCalDav(unittest.IsolatedAsyncioTestCase):
    async def test_reading_events_in_window(self) -> None:
        server = mock_caldav.CalDavStub("dnaharnowicz", "password-cal")
        t = datetime(2026, 10, 14, 8, 0, tzinfo=UTC)
        server.events = [
            mock_caldav.ical("w", t, t + timedelta(hours=1), "W oknie"),
            mock_caldav.ical("poza", t + timedelta(days=30), t + timedelta(days=30, hours=1), "Za miesiąc"),
        ]
        k = CalDavClient(mock_caldav.CALENDAR_ADDRESS, "dnaharnowicz", "password-cal", transport=server.transport())
        try:
            results = await k.events(t - timedelta(hours=1), t + timedelta(days=7))
        finally:
            await k.close()
        self.assertEqual([w.uid for w in results], ["w"])
        invalid = CalDavClient(mock_caldav.CALENDAR_ADDRESS, "dnaharnowicz", "invalid", transport=server.transport())
        try:
            with self.assertRaises(CalDavError):
                await invalid.events(t, t + timedelta(days=1))
        finally:
            await invalid.close()

    def test_response_with_dtd_is_rejected(self) -> None:
        """Test sprawdza, że odpowiedź z deklaracją encji nie jest parsowana, a zwykła odpowiedź multistatus jest."""
        bomb = '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><d:multistatus xmlns:d="DAV:">&b;</d:multistatus>'
        with self.assertRaises(ET.ParseError):
            parse_multistatus(bomb)
        root = parse_multistatus('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response/></d:multistatus>')
        self.assertEqual(root.tag, "{DAV:}multistatus")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
