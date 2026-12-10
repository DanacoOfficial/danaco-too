// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/core/OutboxCodecTest.kt
// Responsibility:   Tests the persistent outgoing message queue format.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class OutboxCodecTest {

    private val queue = listOf(
        Outgoing("1", "offline 0", null, "szkic-a"),
        Outgoing("2", "offline 1", null, "szkic-a"),
        Outgoing("3", "inna rozmowa", "rozmowa-x"),
        Outgoing("4", "inny szkic", null, "szkic-b"),
    )

    @Test
    fun `kolejka po zapisie i odczycie jest taka sama i zachowuje kolejnosc`() {
        assertEquals(queue, OutboxCodec.decode(OutboxCodec.encode(queue)))
    }

    @Test
    fun `brak zapisu i zapis uszkodzony daja pusta kolejke`() {
        assertTrue(OutboxCodec.decode(null).isEmpty())
        assertTrue(OutboxCodec.decode("").isEmpty())
        assertTrue(OutboxCodec.decode("{niepoprawny").isEmpty())
    }

    @Test
    fun `zapis wersji bez pola szkicu jest czytany`() {
        assertEquals(listOf(Outgoing("1", "a", "r")), OutboxCodec.decode("""[{"id":"1","text":"a","conversationId":"r"}]"""))
    }

    @Test
    fun `rozmowa szkicu trafia tylko do wpisow tego szkicu bez rozmowy`() {
        val assigned = OutboxCodec.assign(queue, "szkic-a", "nowa")
        assertEquals(listOf("nowa", "nowa", "rozmowa-x", null), assigned.map { it.conversationId })
        assertEquals(queue.map { it.id }, assigned.map { it.id })
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
