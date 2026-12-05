// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/test/kotlin/pl/danaco/too/client/ReconnectingCoreClientTest.kt
// Responsibility:   Implements ReconnectingCoreClientTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import java.io.IOException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import pl.danaco.too.contract.Envelope
import kotlin.test.Test

private class FakeSession(val sent: MutableList<String>, var accepts: Boolean = true) : SocketSession {
    override fun send(text: String): Boolean {
        if (accepts) sent += text
        return accepts
    }

    override fun close(code: Int, reason: String) = Unit
}

private class FakeConnector : SocketConnector {
    val urls = mutableListOf<String>()
    val headers = mutableListOf<Map<String, String>>()
    val listeners = mutableListOf<SocketListener>()
    val sent = mutableListOf<String>()

    override fun connect(url: String, headers: Map<String, String>, listener: SocketListener): SocketSession {
        urls += url
        this.headers += headers
        listeners += listener
        return FakeSession(sent)
    }
}

private fun chunk(id: String, index: Int, text: String): String = EnvelopeCodec.encode(
    EnvelopeCodec.envelope(
        type = "chat.chunk",
        sessionId = "s1",
        payload = buildJsonObject {
            put("conversationId", "r1")
            put("index", index)
            put("text", text)
        },
        id = id,
    ),
)

/** Ramka stream.ready — od niej klient uznaje połączenie za gotowe i drenuje kolejkę. */
private fun ready(id: String = "ready-${kotlin.random.Random.nextInt()}"): String = EnvelopeCodec.encode(
    EnvelopeCodec.envelope(type = "stream.ready", sessionId = "system", payload = buildJsonObject { put("lastSeq", 0) }, id = id),
)

/** Doprowadza listenera do stanu gotowego (onOpen + stream.ready). */
private fun SocketListener.open(readyId: String = "r-${kotlin.random.Random.nextInt()}") {
    onOpen()
    onMessage(ready(readyId))
}

@OptIn(ExperimentalCoroutinesApi::class)
class ReconnectingCoreClientTest {

    private fun TestScopeClient(
        scope: kotlinx.coroutines.CoroutineScope,
        connector: SocketConnector,
        auth: HandshakeAuth = HandshakeAuth.None,
    ) = ReconnectingCoreClient(
        scope = scope,
        connector = connector,
        baseUrl = { "https://too.example.pl" },
        auth = auth,
        backoff = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 }),
    )

    @Test
    fun socketAddressSwapsSchemeAndAddsResume() {
        assertEquals("wss://too.example.pl/ws", webSocketUrl("https://too.example.pl", null))
        assertEquals("ws://10.0.2.2:18481/ws?lastEventId=a%2Fb", webSocketUrl("http://10.0.2.2:18481/", "a/b"))
        assertEquals("wss://host/baza/ws", webSocketUrl("https://host/baza/", null))
    }

    @Test
    fun socketAddressRejectsBadAddress() {
        assertTrue(runCatching { webSocketUrl("ftp://host", null) }.isFailure)
        assertTrue(runCatching { webSocketUrl("https://", null) }.isFailure)
    }

    @Test
    fun retriesConnectionAfterDisconnectWithExponentialDelay() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        assertEquals(1, connector.urls.size)
        assertEquals(ConnectionState.Connecting, client.state.value)

        // Pierwsze zerwanie bez otwarcia: czekamy 1000 ms.
        connector.listeners[0].onClosed(0, IOException("brak sieci"))
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
        advanceTimeBy(999)
        runCurrent()
        assertEquals(1, connector.urls.size)
        advanceTimeBy(1)
        runCurrent()
        assertEquals(2, connector.urls.size)

        // Drugie zerwanie: 2000 ms.
        connector.listeners[1].onClosed(0, IOException("brak sieci"))
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(2, 2_000), client.state.value)
        advanceTimeBy(2_000)
        runCurrent()
        assertEquals(3, connector.urls.size)

        // stream.ready zeruje licznik prób.
        connector.listeners[2].open()
        assertEquals(ConnectionState.Connected, client.state.value)
        connector.listeners[2].onClosed(1000, null)
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
        client.stop()
        assertEquals(ConnectionState.Disconnected, client.state.value)
    }

    @Test
    fun delayDoesNotExceedMaximum() {
        val policy = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 })
        assertEquals(listOf(1_000L, 2_000L, 4_000L, 8_000L, 8_000L, 8_000L), (0..5).map { policy.delayMs(it) })
        val jittered = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.2, random = { 1.0 })
        assertTrue(jittered.delayMs(5) <= 8_000)
        assertEquals(1_200L, jittered.delayMs(0))
    }

    @Test
    fun resumesFromLastEvent() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        assertTrue(connector.urls[0].endsWith("/ws"))
        connector.listeners[0].open()
        connector.listeners[0].onMessage(chunk("e1", 0, "Dzień "))
        connector.listeners[0].onMessage(chunk("e2", 1, "good"))
        assertEquals("e2", client.resumePoint)
        connector.listeners[0].onClosed(0, IOException("broken"))
        runCurrent()
        advanceTimeBy(1_000)
        runCurrent()
        assertEquals("wss://too.example.pl/ws?lastEventId=e2", connector.urls[1])
    }

    @Test
    fun skipsDuplicatesAndCorruptedFrames() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val got = mutableListOf<Envelope>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { client.events.toList(got) }
        client.start()
        runCurrent()
        val listener = connector.listeners[0]
        listener.open("ready-1")
        listener.onMessage(chunk("e1", 0, "a"))
        listener.onMessage(chunk("e1", 0, "a"))
        listener.onMessage("{nie json")
        listener.onMessage(chunk("e2", 1, "b"))
        // stream.ready też trafia do strumienia (pierwszy element).
        assertEquals(listOf("ready-1", "e1", "e2"), got.map { it.id })
        assertEquals(1, client.malformedCount.value)
    }

    @Test
    fun queuesOfflineMessagesAndSendsAfterReadyInOrder() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val first = EnvelopeCodec.chatMessage("s1", "r1", "first", id = "m1")
        val second = EnvelopeCodec.chatMessage("s1", "r1", "second", id = "m2")
        assertEquals(SendOutcome.QUEUED, client.send(first))
        assertEquals(SendOutcome.QUEUED, client.send(second))
        assertEquals(2, client.pendingCount.value)

        client.start()
        runCurrent()
        assertTrue(connector.sent.isEmpty())
        // Samo onOpen nie drenuje — dopiero stream.ready.
        connector.listeners[0].onOpen()
        assertTrue(connector.sent.isEmpty())
        assertEquals(2, client.pendingCount.value)
        connector.listeners[0].onMessage(ready())
        assertEquals(0, client.pendingCount.value)
        assertEquals(2, connector.sent.size)
        assertTrue(connector.sent[0].contains("\"id\":\"m1\""))
        assertTrue(connector.sent[1].contains("\"id\":\"m2\""))

        val third = EnvelopeCodec.chatMessage("s1", "r1", "third", id = "m3")
        assertEquals(SendOutcome.SENT, client.send(third))
        assertEquals(3, connector.sent.size)
    }

    @Test
    fun unsentMessageStaysInQueueAfterDisconnect() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        connector.listeners[0].open()
        connector.listeners[0].onClosed(1000, null)
        runCurrent()
        assertEquals(SendOutcome.QUEUED, client.send(EnvelopeCodec.chatMessage("s1", "r1", "x", id = "m9")))
        assertEquals(1, client.pendingCount.value)
        advanceTimeBy(1_000)
        runCurrent()
        connector.listeners[1].open()
        assertEquals(0, client.pendingCount.value)
        assertTrue(connector.sent.single().contains("\"id\":\"m9\""))
    }

    @Test
    fun attachesAuthenticationHeaders() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector, HandshakeAuth { method, path ->
            mapOf("X-Test" to "$method $path")
        })
        client.start()
        runCurrent()
        assertEquals("GET /ws", connector.headers[0]["X-Test"])
        assertNull(connector.headers[0]["X-Other"])
    }

    @Test
    fun answersChallengeWithSignatureAndReadinessDrainsQueue() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = ReconnectingCoreClient(
            scope = backgroundScope,
            connector = connector,
            baseUrl = { "https://too.example.pl" },
            challengeAuth = { nonce -> WsSignature("dev-1", "podpis:$nonce") },
            backoff = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 }),
        )
        client.send(EnvelopeCodec.chatMessage("s1", "r1", "waiting", id = "m1"))
        client.start()
        runCurrent()
        connector.listeners[0].onOpen()
        // Wyzwanie: klient odsyła auth.response, ale kolejka wciąż czeka (brak stream.ready).
        val challenge = EnvelopeCodec.encode(
            EnvelopeCodec.envelope(type = "auth.challenge", sessionId = "system", payload = buildJsonObject { put("nonce", "N1") }, id = "c1"),
        )
        connector.listeners[0].onMessage(challenge)
        runCurrent()
        assertTrue(connector.sent.any { it.contains("auth.response") && it.contains("podpis:N1") && it.contains("dev-1") })
        assertEquals(1, client.pendingCount.value)
        connector.listeners[0].onMessage(ready())
        runCurrent()
        assertEquals(0, client.pendingCount.value)
        assertTrue(connector.sent.any { it.contains("\"id\":\"m1\"") })
    }

    @Test
    fun deviceRevocationReportsRejection() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val got = mutableListOf<TransportRejection>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { client.rejections.toList(got) }
        client.start()
        runCurrent()
        connector.listeners[0].onOpen()
        connector.listeners[0].onClosed(CLOSE_REVOKED, null)
        runCurrent()
        assertEquals(1, got.size)
        assertTrue(got[0].revoked)
    }

    @Test
    fun signatureRefusalsAreCountedWithoutClearingIdentity() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val got = mutableListOf<TransportRejection>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { client.rejections.toList(got) }
        client.start()
        runCurrent()
        repeat(3) { i ->
            connector.listeners[i].onOpen()
            connector.listeners[i].onClosed(CLOSE_UNAUTHORIZED, null)
            runCurrent()
            advanceTimeBy(10_000)
            runCurrent()
        }
        assertTrue(got.all { !it.revoked })
        assertEquals(3, got.last().refusals)
    }

    @Test
    fun badCoreAddressDoesNotBreakLoopAndOnlyRetries() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = ReconnectingCoreClient(
            scope = backgroundScope,
            connector = connector,
            baseUrl = { "to-no-address" },
            backoff = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 }),
        )
        client.start()
        runCurrent()
        assertTrue(connector.urls.isEmpty())
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
