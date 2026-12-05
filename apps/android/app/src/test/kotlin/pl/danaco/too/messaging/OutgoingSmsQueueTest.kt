// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/messaging/OutgoingSmsQueueTest.kt
// Responsibility:   Implements OutgoingSmsQueueTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.messaging

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.coroutines.test.runTest
import pl.danaco.too.client.SmsSend
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.device.FakeSmsGateway
import pl.danaco.too.device.SmsGateway
import pl.danaco.too.device.SmsSendResult

class OutgoingSmsQueueTest {
    private var now = 1_000_000L
    private val gateway = FakeSmsGateway()
    private val changes = mutableListOf<Pair<String, OutState>>()
    private var policy = SmsPolicySettings(AutonomyLevel.APPROVE)

    private fun queue(gw: SmsGateway = gateway, store: OutgoingSmsStore = InMemoryOutgoingSmsStore()) =
        OutgoingSmsQueue(gw, store, { policy }, { now }, { item, _ -> changes += item.commandId to item.state })

    private fun send(id: String = "c1", category: String = "personal_family", level: Int = 1, body: String = "Dzień dobry") =
        SmsSend(id, null, "+48500100200", body, category, level)

    @Test
    fun `level 1 draft is never sent without approval`() = runTest {
        val q = queue()
        assertEquals(OutState.PENDING_APPROVAL, q.submit(send()).state)
        now += 10 * 60_000
        q.processDue()
        assertEquals(emptyList(), gateway.sent)
        assertEquals(OutState.PENDING_APPROVAL, q.items.value.single().state)
    }

    @Test
    fun `approved draft is sent only after the 10 second delay`() = runTest {
        val q = queue()
        q.submit(send())
        q.approve("c1")
        assertEquals(OutState.SCHEDULED, q.items.value.single().state)
        now += 9_000
        q.processDue()
        assertEquals(emptyList(), gateway.sent)
        now += 1_001
        q.processDue()
        assertEquals(listOf("+48500100200" to "Dzień dobry"), gateway.sent)
        assertEquals(OutState.SENT, q.items.value.single().state)
    }

    @Test
    fun `undo inside the delay window cancels the send and sent messages cannot be undone`() = runTest {
        val q = queue()
        q.submit(send())
        q.approve("c1")
        q.cancel("c1", "Cofnięto")
        now += 60_000
        q.processDue()
        assertEquals(emptyList(), gateway.sent)
        assertEquals(OutState.CANCELLED, q.items.value.single().state)

        q.submit(send("c2"))
        q.approve("c2")
        now += 11_000
        q.processDue()
        q.cancel("c2")
        assertEquals(OutState.SENT, q.items.value.first { it.commandId == "c2" }.state)
    }

    @Test
    fun `level 2 sends automatically after 120 seconds`() = runTest {
        policy = SmsPolicySettings(AutonomyLevel.RULES)
        val q = queue()
        assertEquals(OutState.SCHEDULED, q.submit(send(level = 2)).state)
        assertEquals(now + 120_000, q.nextDueAt())
        now += 119_000
        q.processDue()
        assertEquals(0, gateway.sent.size)
        now += 1_000
        q.processDue()
        assertEquals(1, gateway.sent.size)
    }

    @Test
    fun `disabled categories are refused and nothing is sent`() = runTest {
        policy = SmsPolicySettings(AutonomyLevel.RULES)
        val q = queue()
        for ((i, category) in listOf("one_time_codes", "finance", "clients_legal", "commitments", "spam", "unknown_sender").withIndex()) {
            assertEquals(OutState.REFUSED, q.submit(send("x$i", category, 2)).state, category)
        }
        now += 10 * 60_000
        q.processDue()
        assertEquals(emptyList(), gateway.sent)
    }

    @Test
    fun `duplicate command id is ignored`() {
        val q = queue()
        q.submit(send())
        q.submit(send())
        assertEquals(1, q.items.value.size)
        assertEquals(1, changes.size)
    }

    @Test
    fun `gateway failure marks the message failed with a reason`() = runTest {
        policy = SmsPolicySettings(AutonomyLevel.RULES)
        val failing = object : SmsGateway {
            override val canSend = true
            override val incoming = kotlinx.coroutines.flow.emptyFlow<pl.danaco.too.device.IncomingSms>()
            override suspend fun send(to: String, body: String): SmsSendResult = SmsSendResult.Failed("brak zasięgu")
        }
        val q = queue(failing)
        q.submit(send(level = 2))
        now += 121_000
        q.processDue()
        val item = q.items.value.single()
        assertEquals(OutState.FAILED, item.state)
        assertEquals("brak zasięgu", item.reason)
    }

    @Test
    fun `unapproved drafts expire and queue survives a restart`() = runTest {
        val store = InMemoryOutgoingSmsStore()
        val q = queue(store = store)
        q.submit(send())
        val restored = queue(store = store)
        assertEquals(OutState.PENDING_APPROVAL, restored.items.value.single().state)
        now += 25 * 60 * 60 * 1000L
        restored.processDue()
        assertEquals(OutState.EXPIRED, restored.items.value.single().state)
        assertNull(restored.nextDueAt())
    }

    @Test
    fun `sending interrupted by restart is not resent`() = runTest {
        // Wpis zapisany w stanie SENDING (wysyłka przerwana restartem) nie może być ponowiony.
        val store = InMemoryOutgoingSmsStore(
            listOf(
                OutgoingSms(
                    commandId = "c9", to = "+48500100200", body = "x", category = "personal_family",
                    level = 2, state = OutState.SENDING, createdAt = now, sendAt = now,
                ),
            ),
        )
        val q = queue(store = store)
        assertEquals(OutState.FAILED, q.items.value.single().state)
        q.processDue()
        assertEquals(emptyList(), gateway.sent)
        assertEquals(OutState.FAILED, q.items.value.single().state)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
