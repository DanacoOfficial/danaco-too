// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/audit/ActionLog.kt
// Responsibility:   Implements ActionLog.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.audit

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable

/** Rodzaj działania w dzienniku (makieta too-12). */
@Serializable
enum class ActionKind { VOICE, SMS_IN, SMS_OUT, CALL, NOTIFICATION, SECURITY, CONNECTION, SYSTEM }

/** Wynik działania. */
@Serializable
enum class ActionResult { OK, PENDING, CANCELLED, REFUSED, FAILED }

@Serializable
data class ActionEntry(
    val id: Long,
    val atEpochMs: Long,
    val kind: ActionKind,
    val title: String,
    val detail: String? = null,
    val result: ActionResult = ActionResult.OK,
)

/** Trwałość dziennika (JSON w aplikacji; w testach pamięć). */
interface ActionLogStore {
    fun load(): List<ActionEntry>

    fun save(entries: List<ActionEntry>)
}

class InMemoryActionLogStore : ActionLogStore {
    private var items: List<ActionEntry> = emptyList()

    override fun load(): List<ActionEntry> = items

    override fun save(entries: List<ActionEntry>) {
        items = entries
    }
}

/**
 * Dziennik działań telefonu: nowsze na początku, ograniczony do [capacity] wpisów. Nie zapisuje treści
 * przychodzących SMS ani kodów — tylko nadawcę, długość i decyzję filtra.
 */
class ActionLog(
    private val store: ActionLogStore,
    private val clock: () -> Long,
    private val capacity: Int = 500,
) {
    private val state = MutableStateFlow(store.load())
    val entries: StateFlow<List<ActionEntry>> = state.asStateFlow()

    @Synchronized
    fun record(kind: ActionKind, title: String, detail: String? = null, result: ActionResult = ActionResult.OK): ActionEntry {
        val now = clock()
        val nextId = (state.value.maxOfOrNull { it.id } ?: 0L) + 1
        val entry = ActionEntry(nextId, now, kind, title, detail, result)
        state.value = (listOf(entry) + state.value).take(capacity)
        store.save(state.value)
        return entry
    }

    @Synchronized
    fun clear() {
        state.value = emptyList()
        store.save(emptyList())
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
