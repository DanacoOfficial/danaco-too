// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/data/TransportCoreRepository.kt
// Responsibility:   Implements TransportCoreRepository.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.data

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.client.CoreTransport
import pl.danaco.too.client.EnvelopeCodec
import pl.danaco.too.client.SendOutcome
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.DecisionSource
import pl.danaco.too.domain.ManagedCoreRepository
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.SendResult

/**
 * Repozytorium wobec prawdziwego rdzenia przez [CoreTransport].
 * Historia i pamięć wymagają komend kontraktu, których wersja 0.1.0 jeszcze nie ma
 * (`conversation.history`, `memory.*`) — do tego czasu zwracają puste listy.
 */
class TransportCoreRepository(
    private val transport: CoreTransport,
    private val sessionId: String,
    private val decisions: DecisionSource,
) : ManagedCoreRepository {

    init {
        transport.start()
    }

    override val connection: Flow<ConnectionState> = transport.state
    override val pending: Flow<Int> = transport.pendingCount
    override val events: Flow<CoreEvent> = transport.events.map(EnvelopeCodec::toEvent)

    override suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>> =
        Result.success(emptyList())

    override suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult {
        val envelope = EnvelopeCodec.chatMessage(sessionId, conversationId, text, id = messageId)
        return when (transport.send(envelope)) {
            SendOutcome.SENT -> SendResult.Sent
            SendOutcome.QUEUED -> SendResult.Queued
        }
    }

    override suspend fun sendEnvelope(envelope: pl.danaco.too.contract.Envelope): SendResult =
        when (transport.send(envelope)) {
            SendOutcome.SENT -> SendResult.Sent
            SendOutcome.QUEUED -> SendResult.Queued
        }

    override suspend fun loadDecisions(): Result<List<Decision>> = decisions.load()

    override suspend fun loadMemory(): Result<List<MemoryEntry>> = Result.success(emptyList())

    override fun close() {
        transport.stop()
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
