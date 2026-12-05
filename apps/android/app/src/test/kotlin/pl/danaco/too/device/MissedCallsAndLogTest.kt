// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/device/MissedCallsAndLogTest.kt
// Responsibility:   Implements MissedCallsAndLogTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.audit.InMemoryActionLogStore
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.calls.MissedCallTracker

class MissedCallsAndLogTest {
    private val iso = { ms: Long -> "t$ms" }

    @Test
    fun `repeated attempts from one number are grouped under one id`() {
        val tracker = MissedCallTracker()
        val first = tracker.record(MissedCallRecord("+48221234567", null, 1_000), iso)
        val second = tracker.record(MissedCallRecord("+48221234567", "Kancelaria", 120_000), iso)
        assertEquals(first.id, second.id)
        assertEquals(2, second.attempts)
        assertEquals("Kancelaria", second.contactName)
        assertEquals("t120000", second.at)
    }

    @Test
    fun `attempts far apart or from other numbers are separate events`() {
        val tracker = MissedCallTracker(groupWindowMs = 60_000)
        val a = tracker.record(MissedCallRecord("1", null, 0), iso)
        val b = tracker.record(MissedCallRecord("1", null, 120_000), iso)
        val c = tracker.record(MissedCallRecord("2", null, 120_001), iso)
        assertEquals(1, b.attempts)
        assertTrue(a.id != b.id && b.id != c.id)
        assertEquals("Masz nieodebrane połączenie od Kancelaria. Oddzwonić?", MissedCallTracker.reminderText("Kancelaria", "1"))
        assertEquals("Masz nieodebrane połączenie od 123. Oddzwonić?", MissedCallTracker.reminderText(null, "123"))
    }

    @Test
    fun `action log keeps newest first, caps its size and persists`() {
        val store = InMemoryActionLogStore()
        var now = 0L
        val log = ActionLog(store, { ++now }, capacity = 3)
        repeat(5) { log.record(ActionKind.SYSTEM, "wpis $it") }
        assertEquals(listOf("wpis 4", "wpis 3", "wpis 2"), log.entries.value.map { it.title })
        assertEquals(3, store.load().size)
        assertEquals(5L, log.entries.value.first().id)
        log.record(ActionKind.SMS_OUT, "denial", "powód", ActionResult.REFUSED)
        assertEquals(ActionResult.REFUSED, ActionLog(store, { 0 }).entries.value.first().result)
        log.clear()
        assertTrue(store.load().isEmpty())
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
