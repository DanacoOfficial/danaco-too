// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/ui/chat/ChatReducerTest.kt
// Responsibility:   Implements ChatReducerTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.chat

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.domain.SendResult

class ChatReducerTest {

    private val conv = "main"
    private fun chunk(id: String, index: Long, text: String, conversation: String = conv) =
        CoreEvent.Chunk(id, conversation, index, text)

    private fun end(id: String, reason: ChatEndReason = ChatEndReason.COMPLETE) = CoreEvent.End(id, conv, reason, 0)

    @Test
    fun initialStateIsLoading() {
        val state = ChatUiState()
        assertEquals(ChatPhase.Loading, state.phase)
        assertFalse(state.isEmpty)
        assertFalse(state.canSend)
    }

    @Test
    fun emptyHistoryGivesEmptyState() {
        val state = ChatReducer.historyLoaded(ChatUiState(), Result.success(emptyList()))
        assertEquals(ChatPhase.Ready, state.phase)
        assertTrue(state.isEmpty)
    }

    @Test
    fun loadErrorGivesErrorState() {
        val state = ChatReducer.historyLoaded(ChatUiState(), Result.failure(IllegalStateException("brak sieci")))
        val phase = assertIs<ChatPhase.Error>(state.phase)
        assertEquals("brak sieci", phase.message)
        assertFalse(state.isEmpty)
    }

    @Test
    fun reloadReturnsToLoading() {
        val failed = ChatReducer.historyLoaded(ChatUiState(), Result.failure(IllegalStateException("x")))
        assertEquals(ChatPhase.Loading, ChatReducer.loading(failed).phase)
    }

    @Test
    fun historyKeepsMessagesAddedBeforeItIsLoaded() {
        val sentEarly = ChatReducer.userSent(ChatUiState(), "u1", "cześć")
        val history = listOf(ChatMessage("h1", MessageRole.ASSISTANT, "old", MessageStatus.COMPLETE))
        val state = ChatReducer.historyLoaded(sentEarly, Result.success(history))
        assertEquals(listOf("h1", "u1"), state.messages.map { it.id })
    }

    @Test
    fun sendAddsMessageAndClearsField() {
        val ready = ChatReducer.historyLoaded(ChatUiState(), Result.success(emptyList()))
        val typed = ChatReducer.inputChanged(ready, "Cześć")
        assertTrue(typed.canSend)
        val sent = ChatReducer.userSent(typed, "u1", "Cześć")
        assertEquals("", sent.input)
        assertEquals(MessageStatus.SENDING, sent.messages.single().status)
        assertEquals(MessageStatus.SENT, ChatReducer.sendResult(sent, "u1", SendResult.Sent).messages.single().status)
        assertEquals(MessageStatus.QUEUED, ChatReducer.sendResult(sent, "u1", SendResult.Queued).messages.single().status)
    }

    @Test
    fun emptyFieldCannotBeSent() {
        val ready = ChatReducer.historyLoaded(ChatUiState(), Result.success(emptyList()))
        assertFalse(ChatReducer.inputChanged(ready, "   ").canSend)
    }

    @Test
    fun rejectedSendMarksErrorAndShowsProblem() {
        val sent = ChatReducer.userSent(ChatUiState(), "u1", "x")
        val state = ChatReducer.sendResult(sent, "u1", SendResult.Rejected("Zbyt wiele żądań."))
        assertEquals(MessageStatus.FAILED, state.messages.single().status)
        assertEquals("Zbyt wiele żądań.", state.problem?.message)
        assertEquals(MessageStatus.SENDING, ChatReducer.retrying(state, "u1").messages.single().status)
        assertNull(ChatReducer.retrying(state, "u1").problem)
    }

    @Test
    fun queueDrainConfirmsSend() {
        val queued = ChatReducer.sendResult(ChatReducer.userSent(ChatUiState(), "u1", "x"), "u1", SendResult.Queued)
        val withPending = ChatReducer.pending(queued, 1)
        assertEquals(MessageStatus.QUEUED, withPending.messages.single().status)
        val drained = ChatReducer.pending(withPending, 0)
        assertEquals(MessageStatus.SENT, drained.messages.single().status)
    }

    @Test
    fun streamBuildsAnswerFromFragments() {
        var state = ChatReducer.historyLoaded(ChatUiState(), Result.success(emptyList()))
        state = ChatReducer.event(state, chunk("e1", 0, "Dzień "), conv)
        assertTrue(state.isStreaming)
        assertEquals(MessageStatus.STREAMING, state.messages.single().status)
        state = ChatReducer.event(state, chunk("e2", 1, "dobry"), conv)
        assertEquals("Dzień dobry", state.messages.single().text)
        state = ChatReducer.event(state, end("e3"), conv)
        assertFalse(state.isStreaming)
        assertEquals(MessageStatus.COMPLETE, state.messages.single().status)
        assertEquals("Dzień dobry", state.messages.single().text)
    }

    @Test
    fun duplicateFragmentAfterResumeIsSkipped() {
        var state = ChatReducer.event(ChatUiState(phase = ChatPhase.Ready), chunk("e1", 0, "a"), conv)
        state = ChatReducer.event(state, chunk("e2", 1, "b"), conv)
        state = ChatReducer.event(state, chunk("e2b", 1, "b"), conv)
        state = ChatReducer.event(state, chunk("e1b", 0, "a"), conv)
        assertEquals("ab", state.messages.single().text)
        assertEquals(2L, state.nextChunkIndex)
    }

    @Test
    fun fragmentFromWrongConversationAndStartWithoutIndexZeroAreSkipped() {
        val base = ChatUiState(phase = ChatPhase.Ready)
        assertTrue(ChatReducer.event(base, chunk("e1", 0, "x", conversation = "other"), conv).messages.isEmpty())
        assertTrue(ChatReducer.event(base, chunk("e2", 3, "x"), conv).messages.isEmpty())
    }

    @Test
    fun interruptionAndErrorEndAnswerWithMatchingStatus() {
        val streaming = ChatReducer.event(ChatUiState(phase = ChatPhase.Ready), chunk("e1", 0, "a"), conv)
        val interrupted = ChatReducer.event(streaming, end("e2", ChatEndReason.INTERRUPTED), conv)
        assertEquals(MessageStatus.INTERRUPTED, interrupted.messages.single().status)
        val failed = ChatReducer.event(streaming, end("e3", ChatEndReason.FAILED), conv)
        assertEquals(MessageStatus.FAILED, failed.messages.single().status)
    }

    @Test
    fun coreErrorInterruptsStreamAndShowsMessage() {
        val streaming = ChatReducer.event(ChatUiState(phase = ChatPhase.Ready), chunk("e1", 0, "a"), conv)
        val state = ChatReducer.event(streaming, CoreEvent.Failure("e2", "E_MODEL_UNAVAILABLE", "Model jest chwilowo niedostępny."), conv)
        assertEquals(MessageStatus.FAILED, state.messages.single().status)
        assertEquals("E_MODEL_UNAVAILABLE", state.problem?.code)
        assertFalse(state.isStreaming)
        assertNull(ChatReducer.dismissProblem(state).problem)
    }

    @Test
    fun endWithoutStreamAndUnknownEventsChangeNothing() {
        val base = ChatUiState(phase = ChatPhase.Ready)
        assertEquals(base, ChatReducer.event(base, end("e1"), conv))
        assertEquals(base, ChatReducer.event(base, CoreEvent.Unknown("e2", "memory.changed"), conv))
    }

    @Test
    fun connectionStateReachesState() {
        val state = ChatReducer.connection(ChatUiState(), ConnectionState.Reconnecting(2, 4000))
        assertEquals(ConnectionState.Reconnecting(2, 4000), state.connection)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
