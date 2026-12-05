// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/notify/NotificationRoutingTest.kt
// Responsibility:   Implements NotificationRoutingTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.notify

import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class NotificationRoutingTest {
    private val day = LocalTime.of(12, 0)
    private val night = LocalTime.of(23, 30)
    private val earlyMorning = LocalTime.of(5, 59)

    @Test
    fun `quiet window wraps midnight`() {
        val s = QuietSettings()
        assertTrue(NotificationRouting.isQuiet(s, night, 0))
        assertTrue(NotificationRouting.isQuiet(s, earlyMorning, 0))
        assertFalse(NotificationRouting.isQuiet(s, LocalTime.of(6, 0), 0))
        assertFalse(NotificationRouting.isQuiet(s, day, 0))
        assertFalse(NotificationRouting.inWindow(day, LocalTime.of(8, 0), LocalTime.of(8, 0)))
    }

    @Test
    fun `urgent is loud with voice by day and passes quiet hours without voice`() {
        assertEquals(Delivery.SOUND_AND_VOICE, NotificationRouting.deliveryFor(NotificationClass.URGENT, QuietSettings(), day, 0))
        assertEquals(Delivery.SOUND, NotificationRouting.deliveryFor(NotificationClass.URGENT, QuietSettings(), night, 0))
        assertEquals(Delivery.SILENT, NotificationRouting.deliveryFor(NotificationClass.URGENT, QuietSettings(urgentPassesQuiet = false), night, 0))
    }

    @Test
    fun `do not disturb silences everything including urgent`() {
        val s = QuietSettings(doNotDisturb = true)
        assertEquals(Delivery.SILENT, NotificationRouting.deliveryFor(NotificationClass.URGENT, s, day, 0))
        assertEquals(Delivery.SILENT, NotificationRouting.deliveryFor(NotificationClass.IMPORTANT, s, day, 0))
    }

    @Test
    fun `quick quiet lasts until its deadline`() {
        val s = QuietSettings(quietHoursEnabled = false, quickQuietUntilEpochMs = 10_000)
        assertTrue(NotificationRouting.isQuiet(s, day, 9_999))
        assertFalse(NotificationRouting.isQuiet(s, day, 10_000))
    }

    @Test
    fun `important and info follow quiet state and noise is hidden`() {
        assertEquals(Delivery.SOUND, NotificationRouting.deliveryFor(NotificationClass.IMPORTANT, QuietSettings(), day, 0))
        assertEquals(Delivery.SILENT, NotificationRouting.deliveryFor(NotificationClass.IMPORTANT, QuietSettings(), night, 0))
        assertEquals(Delivery.SILENT, NotificationRouting.deliveryFor(NotificationClass.INFO, QuietSettings(), day, 0))
        assertEquals(Delivery.HIDDEN, NotificationRouting.deliveryFor(NotificationClass.NOISE, QuietSettings(), day, 0))
        assertEquals(listOf("urgent", "valid", "informational"), listOf(NotificationClass.URGENT, NotificationClass.IMPORTANT, NotificationClass.INFO).map { it.channelId })
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
