// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/Outbox.kt
// Responsibility:   Implements the persistent outgoing message queue format.
// Dependencies:     kotlinx-serialization-json
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

/**
 * Wpis kolejki wysyłki opisuje wiadomość czekającą na wysłanie (brak sieci albo błąd rdzenia).
 *
 * Pole [draft] wiąże wiadomości napisane offline przed utworzeniem rozmowy: przy opróżnianiu kolejki powstaje dla
 * nich jedna nowa rozmowa, więc wiadomości nie trafiają do innej, bieżącej rozmowy.
 */
@Serializable
internal data class Outgoing(
    val id: String,
    val text: String,
    val conversationId: String?,
    val draft: String? = null,
)

/** Obiekt koduje kolejkę wysyłki do tekstu JSON zapisywanego w SharedPreferences, żeby przetrwała zabicie procesu. */
internal object OutboxCodec {
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(Outgoing.serializer())

    fun encode(items: List<Outgoing>): String = json.encodeToString(serializer, items)

    /** Funkcja zwraca pustą kolejkę dla braku zapisu i dla zapisu uszkodzonego, bo uszkodzony zapis nie może blokować startu. */
    fun decode(text: String?): List<Outgoing> =
        if (text.isNullOrBlank()) emptyList() else runCatching { json.decodeFromString(serializer, text) }.getOrDefault(emptyList())

    /** Funkcja przypisuje rozmowę [conversationId] wszystkim wpisom szkicu [draft], które jeszcze nie mają rozmowy. */
    fun assign(items: List<Outgoing>, draft: String, conversationId: String): List<Outgoing> =
        items.map { if (it.conversationId == null && it.draft == draft) it.copy(conversationId = conversationId) else it }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
