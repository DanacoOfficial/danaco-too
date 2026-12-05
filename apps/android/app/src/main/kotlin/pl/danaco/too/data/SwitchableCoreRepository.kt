// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/data/SwitchableCoreRepository.kt
// Responsibility:   Implements SwitchableCoreRepository.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.ManagedCoreRepository
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.SendResult
import pl.danaco.too.domain.SettingsStore

/**
 * Repozytorium przełączane ustawieniami: zmiana adresu rdzenia lub trybu atrapy zamyka
 * poprzednie połączenie i buduje nowe; widoki obserwują zawsze bieżące.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SwitchableCoreRepository(
    private val settings: SettingsStore,
    scope: CoroutineScope,
    private val factory: (AppSettings) -> ManagedCoreRepository,
) : ManagedCoreRepository {

    private val current = MutableStateFlow(factory(settings.settings.value))

    init {
        scope.launch {
            settings.settings
                .map { it.coreUrl to it.useMockCore }
                .distinctUntilChanged()
                .drop(1)
                .collect {
                    val old = current.value
                    current.value = factory(settings.settings.value)
                    old.close()
                }
        }
    }

    override val connection: Flow<ConnectionState> = current.flatMapLatest { it.connection }
    override val pending: Flow<Int> = current.flatMapLatest { it.pending }
    override val events: Flow<CoreEvent> = current.flatMapLatest { it.events }

    override suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>> =
        current.value.loadHistory(conversationId)

    override suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult =
        current.value.sendMessage(conversationId, messageId, text)

    override suspend fun sendEnvelope(envelope: pl.danaco.too.contract.Envelope): SendResult =
        current.value.sendEnvelope(envelope)

    override suspend fun loadDecisions(): Result<List<Decision>> = current.value.loadDecisions()

    override suspend fun loadMemory(): Result<List<MemoryEntry>> = current.value.loadMemory()

    override fun close() = current.value.close()
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
