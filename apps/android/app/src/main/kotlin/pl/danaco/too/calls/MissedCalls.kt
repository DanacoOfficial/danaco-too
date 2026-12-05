// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/calls/MissedCalls.kt
// Responsibility:   Implements MissedCalls.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.calls

import pl.danaco.too.client.CallMissed

/** Pojedyncza próba połączenia z dziennika połączeń. */
data class MissedCallRecord(val number: String, val name: String?, val atEpochMs: Long)

/** Grupowanie prób z tego samego numeru w oknie [groupWindowMs] w jedno zdarzenie z liczbą prób. */
class MissedCallTracker(
    private val groupWindowMs: Long = 30 * 60 * 1000L,
) {
    private val groups = mutableListOf<Group>()

    private class Group(val number: String, var name: String?, var firstAt: Long, var lastAt: Long, var attempts: Int, val id: String)

    /** Zwraca zdarzenie dla rdzenia; kolejne próby w oknie dają to samo `id` (idempotencja) i większe `attempts`. */
    @Synchronized
    fun record(call: MissedCallRecord, isoTime: (Long) -> String): CallMissed {
        val existing = groups.lastOrNull { it.number == call.number && call.atEpochMs - it.lastAt <= groupWindowMs }
        val group = existing?.also {
            if (call.atEpochMs > it.lastAt) {
                it.lastAt = call.atEpochMs
                it.attempts++
            }
            if (it.name == null) it.name = call.name
        } ?: Group(call.number, call.name, call.atEpochMs, call.atEpochMs, 1, "call-${call.number}-${call.atEpochMs}")
            .also { groups += it }
        return CallMissed(group.id, group.number, group.name, isoTime(group.lastAt), group.attempts)
    }

    /** Tekst przypomnienia głosowego (makieta too-13). */
    companion object {
        fun reminderText(name: String?, number: String): String {
            val who = name?.takeIf { it.isNotBlank() } ?: number
            return "Masz nieodebrane połączenie od $who. Oddzwonić?"
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
