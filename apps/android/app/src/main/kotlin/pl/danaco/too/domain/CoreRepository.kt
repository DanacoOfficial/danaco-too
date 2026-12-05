// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/domain/CoreRepository.kt
// Responsibility:   Implements CoreRepository.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.domain

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent

/** Dostęp aplikacji do rdzenia; implementacje: transport WebSocket i atrapa. */
interface CoreRepository {
    val connection: Flow<ConnectionState>

    /** Liczba wiadomości w kolejce offline. */
    val pending: Flow<Int>

    /** Zdarzenia rdzenia (fragmenty odpowiedzi, zakończenia, błędy). */
    val events: Flow<CoreEvent>

    suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>>

    suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult

    suspend fun loadDecisions(): Result<List<Decision>>

    suspend fun loadMemory(): Result<List<MemoryEntry>>

    /**
     * Wysyła gotową kopertę (głos, SMS, połączenia — zdarzenia spoza kontraktu 0.1.0). Domyślnie odrzuca:
     * implementacje z prawdziwym transportem lub atrapą nadpisują.
     */
    suspend fun sendEnvelope(envelope: pl.danaco.too.contract.Envelope): SendResult =
        SendResult.Rejected("Repozytorium nie obsługuje kopert niestandardowych.")
}

/** Repozytorium z własnym cyklem życia (połączenie do zamknięcia). */
interface ManagedCoreRepository : CoreRepository {
    fun close()
}

/** Źródło ustawień obserwowalne i zapisywalne. */
interface SettingsStore {
    val settings: StateFlow<AppSettings>

    fun update(transform: (AppSettings) -> AppSettings)
}

/** Źródło decyzji z eksportu `watch` (plik JSON na urządzeniu). */
fun interface DecisionSource {
    suspend fun load(): Result<List<Decision>>
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
