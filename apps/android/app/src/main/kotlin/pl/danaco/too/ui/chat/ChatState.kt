// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/chat/ChatState.kt
// Responsibility:   Implements ChatState.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.chat

import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.domain.SendResult

/** Faza ekranu rozmowy. */
sealed interface ChatPhase {
    /** Trwa wczytywanie historii. */
    data object Loading : ChatPhase

    /** Historia wczytana (lista może być pusta). */
    data object Ready : ChatPhase

    /** Nie udało się wczytać historii. */
    data class Error(val message: String) : ChatPhase
}

/** Błąd zgłoszony przez rdzeń (kod z kontraktu, opis po polsku). */
data class CoreProblem(val code: String, val message: String)

data class ChatUiState(
    val phase: ChatPhase = ChatPhase.Loading,
    val messages: List<ChatMessage> = emptyList(),
    val input: String = "",
    val connection: ConnectionState = ConnectionState.Disconnected,
    val pending: Int = 0,
    val problem: CoreProblem? = null,
    /** Identyfikator odpowiedzi w toku, jeśli trwa strumień. */
    val streamingId: String? = null,
    /** Następny oczekiwany numer fragmentu odpowiedzi w toku. */
    val nextChunkIndex: Long = 0,
) {
    val isEmpty: Boolean get() = phase == ChatPhase.Ready && messages.isEmpty()
    val isStreaming: Boolean get() = streamingId != null
    val canSend: Boolean get() = input.isNotBlank() && phase == ChatPhase.Ready
}

/** Czyste przejścia stanu ekranu rozmowy (bez Androida, testowane jednostkowo). */
object ChatReducer {

    fun historyLoaded(state: ChatUiState, result: Result<List<ChatMessage>>): ChatUiState =
        result.fold(
            onSuccess = { state.copy(phase = ChatPhase.Ready, messages = it + state.messages.filter { m -> it.none { h -> h.id == m.id } }) },
            onFailure = { state.copy(phase = ChatPhase.Error(it.message ?: "Nieznany błąd")) },
        )

    fun loading(state: ChatUiState): ChatUiState = state.copy(phase = ChatPhase.Loading)

    fun inputChanged(state: ChatUiState, text: String): ChatUiState = state.copy(input = text)

    /** Dodaje wiadomość użytkownika w stanie SENDING i czyści pole wpisu. */
    fun userSent(state: ChatUiState, id: String, text: String): ChatUiState = state.copy(
        messages = state.messages + ChatMessage(id, MessageRole.USER, text, MessageStatus.SENDING),
        input = "",
        problem = null,
    )

    fun sendResult(state: ChatUiState, id: String, result: SendResult): ChatUiState {
        val status = when (result) {
            SendResult.Sent -> MessageStatus.SENT
            SendResult.Queued -> MessageStatus.QUEUED
            is SendResult.Rejected -> MessageStatus.FAILED
        }
        val problem = (result as? SendResult.Rejected)?.let { CoreProblem("E_BAD_REQUEST", it.reason) }
        return state.copy(
            messages = state.messages.map { if (it.id == id) it.copy(status = status) else it },
            problem = problem ?: state.problem,
        )
    }

    fun retrying(state: ChatUiState, id: String): ChatUiState = state.copy(
        messages = state.messages.map { if (it.id == id) it.copy(status = MessageStatus.SENDING) else it },
        problem = null,
    )

    fun connection(state: ChatUiState, connection: ConnectionState): ChatUiState = state.copy(connection = connection)

    fun pending(state: ChatUiState, pending: Int): ChatUiState {
        // Gdy kolejka się opróżniła, wiadomości „w kolejce” zostały wysłane.
        val messages = if (pending == 0) {
            state.messages.map { if (it.status == MessageStatus.QUEUED) it.copy(status = MessageStatus.SENT) else it }
        } else {
            state.messages
        }
        return state.copy(pending = pending, messages = messages)
    }

    fun dismissProblem(state: ChatUiState): ChatUiState = state.copy(problem = null)

    fun event(state: ChatUiState, event: CoreEvent, conversationId: String): ChatUiState = when (event) {
        is CoreEvent.Chunk -> if (event.conversationId != conversationId) state else chunk(state, event)
        is CoreEvent.End -> if (event.conversationId != conversationId) state else end(state, event)
        is CoreEvent.Failure -> failure(state, event)
        // Polecenia działań urządzenia obsługuje DeviceActionExecutor, więc stan rozmowy się nie zmienia.
        is CoreEvent.Registered, is CoreEvent.Unknown, is CoreEvent.Typed, is CoreEvent.ActionRequest -> state
    }

    private fun chunk(state: ChatUiState, event: CoreEvent.Chunk): ChatUiState {
        val streamingId = state.streamingId
        if (streamingId == null) {
            // Nowa odpowiedź: akceptujemy tylko początek strumienia, resztę po wznowieniu bez początku pomijamy.
            if (event.index != 0L) return state
            val id = "a-${event.envelopeId}"
            return state.copy(
                messages = state.messages + ChatMessage(id, MessageRole.ASSISTANT, event.text, MessageStatus.STREAMING),
                streamingId = id,
                nextChunkIndex = 1,
                problem = null,
            )
        }
        if (event.index < state.nextChunkIndex) return state // duplikat po wznowieniu
        return state.copy(
            messages = state.messages.map { if (it.id == streamingId) it.copy(text = it.text + event.text) else it },
            nextChunkIndex = event.index + 1,
        )
    }

    private fun end(state: ChatUiState, event: CoreEvent.End): ChatUiState {
        val streamingId = state.streamingId ?: return state
        val status = when (event.reason) {
            ChatEndReason.COMPLETE -> MessageStatus.COMPLETE
            ChatEndReason.INTERRUPTED -> MessageStatus.INTERRUPTED
            ChatEndReason.FAILED -> MessageStatus.FAILED
        }
        return state.copy(
            messages = state.messages.map { if (it.id == streamingId) it.copy(status = status) else it },
            streamingId = null,
            nextChunkIndex = 0,
        )
    }

    private fun failure(state: ChatUiState, event: CoreEvent.Failure): ChatUiState {
        val streamingId = state.streamingId
        return state.copy(
            problem = CoreProblem(event.code, event.message),
            messages = if (streamingId == null) {
                state.messages
            } else {
                state.messages.map { if (it.id == streamingId) it.copy(status = MessageStatus.FAILED) else it }
            },
            streamingId = null,
            nextChunkIndex = 0,
        )
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
