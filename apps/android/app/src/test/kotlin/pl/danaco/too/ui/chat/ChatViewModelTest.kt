// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/ui/chat/ChatViewModelTest.kt
// Responsibility:   Implements ChatViewModelTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.chat

import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.data.FakeCoreRepository
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.domain.SendResult
import kotlinx.coroutines.CoroutineScope
import pl.danaco.too.contract.ChatEndReason

/** Repozytorium sterowane z testu: historia czeka na [history], zdarzenia wstrzykiwane przez [bus]. */
private class ScriptedRepository : CoreRepository {
    val history = CompletableDeferred<Result<List<ChatMessage>>>()
    val bus = MutableSharedFlow<CoreEvent>(extraBufferCapacity = 16)
    val link = MutableStateFlow<ConnectionState>(ConnectionState.Connecting)
    val queued = MutableStateFlow(0)
    var sendResult: SendResult = SendResult.Sent
    var historyCalls = 0
    val sent = mutableListOf<Triple<String, String, String>>()

    override val connection: Flow<ConnectionState> = link
    override val pending: Flow<Int> = queued
    override val events: Flow<CoreEvent> = bus

    override suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>> {
        historyCalls++
        return if (historyCalls == 1) history.await() else Result.success(emptyList())
    }

    override suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult {
        sent += Triple(conversationId, messageId, text)
        return sendResult
    }

    override suspend fun loadDecisions(): Result<List<Decision>> = Result.success(emptyList())

    override suspend fun loadMemory(): Result<List<MemoryEntry>> = Result.success(emptyList())
}

@OptIn(ExperimentalCoroutinesApi::class)
class ChatViewModelTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private var counter = 0
    private fun ids() = "u${++counter}"

    @BeforeTest
    fun setUp() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun loadingThenEmptyConversation() {
        val repo = ScriptedRepository()
        val vm = ChatViewModel(repo, newId = ::ids)
        assertEquals(ChatPhase.Loading, vm.state.value.phase)
        repo.history.complete(Result.success(emptyList()))
        assertTrue(vm.state.value.isEmpty)
    }

    @Test
    fun historyErrorAndRetry() {
        val repo = ScriptedRepository()
        val vm = ChatViewModel(repo, newId = ::ids)
        repo.history.complete(Result.failure(java.io.IOException("Brak połączenia")))
        assertIs<ChatPhase.Error>(vm.state.value.phase)
        vm.loadHistory()
        assertEquals(ChatPhase.Ready, vm.state.value.phase)
        assertEquals(2, repo.historyCalls)
    }

    @Test
    fun messageSendAndStreamingAnswer() {
        val repo = ScriptedRepository()
        val vm = ChatViewModel(repo, newId = ::ids)
        repo.history.complete(Result.success(emptyList()))
        repo.link.value = ConnectionState.Connected

        vm.onInputChange("Cześć")
        vm.send()
        assertEquals(listOf(Triple("main", "u1", "Cześć")), repo.sent)
        assertEquals(MessageStatus.SENT, vm.state.value.messages.single().status)
        assertEquals("", vm.state.value.input)

        repo.bus.tryEmit(CoreEvent.Chunk("e1", "main", 0, "Dzień "))
        repo.bus.tryEmit(CoreEvent.Chunk("e2", "main", 1, "dobry"))
        assertTrue(vm.state.value.isStreaming)
        repo.bus.tryEmit(CoreEvent.End("e3", "main", ChatEndReason.COMPLETE, 2))
        val messages = vm.state.value.messages
        assertEquals(listOf(MessageRole.USER, MessageRole.ASSISTANT), messages.map { it.role })
        assertEquals("Dzień dobry", messages.last().text)
        assertEquals(MessageStatus.COMPLETE, messages.last().status)
        assertEquals(ConnectionState.Connected, vm.state.value.connection)
    }

    @Test
    fun offlineMessageGoesToQueueAndIsSentAfterNetworkReturn() {
        val repo = ScriptedRepository().apply { sendResult = SendResult.Queued }
        val vm = ChatViewModel(repo, newId = ::ids)
        repo.history.complete(Result.success(emptyList()))
        vm.onInputChange("Przypomnij o rozprawie")
        vm.send()
        repo.queued.value = 1
        assertEquals(MessageStatus.QUEUED, vm.state.value.messages.single().status)
        assertEquals(1, vm.state.value.pending)
        repo.queued.value = 0
        assertEquals(MessageStatus.SENT, vm.state.value.messages.single().status)
    }

    @Test
    fun rejectedMessageCanBeRetried() {
        val repo = ScriptedRepository().apply { sendResult = SendResult.Rejected("Zbyt wiele żądań.") }
        val vm = ChatViewModel(repo, newId = ::ids)
        repo.history.complete(Result.success(emptyList()))
        vm.onInputChange("x")
        vm.send()
        assertEquals(MessageStatus.FAILED, vm.state.value.messages.single().status)
        repo.sendResult = SendResult.Sent
        vm.retry("u1")
        assertEquals(MessageStatus.SENT, vm.state.value.messages.single().status)
        assertEquals(2, repo.sent.size)
        assertEquals("u1", repo.sent.last().second)
    }

    @Test
    fun doesNotAllowSendingEmptyMessageNorBeforeLoading() {
        val repo = ScriptedRepository()
        val vm = ChatViewModel(repo, newId = ::ids)
        vm.onInputChange("text")
        vm.send() // faza Loading
        assertTrue(repo.sent.isEmpty())
        repo.history.complete(Result.success(emptyList()))
        vm.onInputChange("   ")
        vm.send()
        assertTrue(repo.sent.isEmpty())
    }

    @Test
    fun coreStubAnswersStreamingToEnd() {
        val repo = FakeCoreRepository(scope = CoroutineScope(dispatcher), chunkDelayMs = 0)
        val vm = ChatViewModel(repo, newId = ::ids)
        assertEquals(2, vm.state.value.messages.size) // historia z danych przykładowych
        vm.onInputChange("Dzień dobry")
        vm.send()
        val last = vm.state.value.messages.last()
        assertEquals(MessageRole.ASSISTANT, last.role)
        assertEquals(MessageStatus.COMPLETE, last.status)
        assertTrue(last.text.startsWith("Dzień dobry, Danaco Official."))
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
