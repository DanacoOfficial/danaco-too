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
    fun adresGniazdaZamieniaSchematIDodajeWznowienie() {
        assertEquals("wss://too.example.pl/v1/ws", webSocketUrl("https://too.example.pl", null))
        assertEquals("ws://10.0.2.2:18481/v1/ws?lastEventId=a%2Fb", webSocketUrl("http://10.0.2.2:18481/", "a/b"))
        assertEquals("wss://host/baza/v1/ws", webSocketUrl("https://host/baza/", null))
    }

    @Test
    fun adresGniazdaOdrzucaZlyAdres() {
        assertTrue(runCatching { webSocketUrl("ftp://host", null) }.isFailure)
        assertTrue(runCatching { webSocketUrl("https://", null) }.isFailure)
    }

    @Test
    fun ponawiaPolaczeniePoZerwaniuZWykladniczymOpoznieniem() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        assertEquals(1, connector.urls.size)
        assertEquals(ConnectionState.Connecting, client.state.value)

        // Pierwsze zerwanie bez otwarcia: czekamy 1000 ms.
        connector.listeners[0].onClosed(IOException("brak sieci"))
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
        advanceTimeBy(999)
        runCurrent()
        assertEquals(1, connector.urls.size)
        advanceTimeBy(1)
        runCurrent()
        assertEquals(2, connector.urls.size)

        // Drugie zerwanie: 2000 ms.
        connector.listeners[1].onClosed(IOException("brak sieci"))
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(2, 2_000), client.state.value)
        advanceTimeBy(2_000)
        runCurrent()
        assertEquals(3, connector.urls.size)

        // Otwarcie zeruje licznik prób.
        connector.listeners[2].onOpen()
        assertEquals(ConnectionState.Connected, client.state.value)
        connector.listeners[2].onClosed(null)
        runCurrent()
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
        client.stop()
        assertEquals(ConnectionState.Disconnected, client.state.value)
    }

    @Test
    fun opoznienieNiePrzekraczaMaksimum() {
        val policy = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 })
        assertEquals(listOf(1_000L, 2_000L, 4_000L, 8_000L, 8_000L, 8_000L), (0..5).map { policy.delayMs(it) })
        val jittered = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.2, random = { 1.0 })
        assertTrue(jittered.delayMs(5) <= 8_000)
        assertEquals(1_200L, jittered.delayMs(0))
    }

    @Test
    fun wznawiaOdOstatniegoZdarzenia() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        assertTrue(connector.urls[0].endsWith("/v1/ws"))
        connector.listeners[0].onOpen()
        connector.listeners[0].onMessage(chunk("e1", 0, "Dzień "))
        connector.listeners[0].onMessage(chunk("e2", 1, "dobry"))
        assertEquals("e2", client.resumePoint)
        connector.listeners[0].onClosed(IOException("zerwane"))
        runCurrent()
        advanceTimeBy(1_000)
        runCurrent()
        assertEquals("wss://too.example.pl/v1/ws?lastEventId=e2", connector.urls[1])
    }

    @Test
    fun pomijaDuplikatyIUszkodzoneRamki() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val got = mutableListOf<Envelope>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { client.events.toList(got) }
        client.start()
        runCurrent()
        val listener = connector.listeners[0]
        listener.onOpen()
        listener.onMessage(chunk("e1", 0, "a"))
        listener.onMessage(chunk("e1", 0, "a"))
        listener.onMessage("{nie json")
        listener.onMessage(chunk("e2", 1, "b"))
        assertEquals(listOf("e1", "e2"), got.map { it.id })
        assertEquals(1, client.malformedCount.value)
    }

    @Test
    fun kolejkujeWiadomosciOfflineIWysylaPoOtwarciuWKolejnosci() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        val first = EnvelopeCodec.chatMessage("s1", "r1", "pierwsza", id = "m1")
        val second = EnvelopeCodec.chatMessage("s1", "r1", "druga", id = "m2")
        assertEquals(SendOutcome.QUEUED, client.send(first))
        assertEquals(SendOutcome.QUEUED, client.send(second))
        assertEquals(2, client.pendingCount.value)

        client.start()
        runCurrent()
        assertTrue(connector.sent.isEmpty())
        connector.listeners[0].onOpen()
        assertEquals(0, client.pendingCount.value)
        assertEquals(2, connector.sent.size)
        assertTrue(connector.sent[0].contains("\"id\":\"m1\""))
        assertTrue(connector.sent[1].contains("\"id\":\"m2\""))

        val third = EnvelopeCodec.chatMessage("s1", "r1", "trzecia", id = "m3")
        assertEquals(SendOutcome.SENT, client.send(third))
        assertEquals(3, connector.sent.size)
    }

    @Test
    fun niewyslanaWiadomoscZostajeWKolejcePoZerwaniu() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector)
        client.start()
        runCurrent()
        connector.listeners[0].onOpen()
        connector.listeners[0].onClosed(null)
        runCurrent()
        assertEquals(SendOutcome.QUEUED, client.send(EnvelopeCodec.chatMessage("s1", "r1", "x", id = "m9")))
        assertEquals(1, client.pendingCount.value)
        advanceTimeBy(1_000)
        runCurrent()
        connector.listeners[1].onOpen()
        assertEquals(0, client.pendingCount.value)
        assertTrue(connector.sent.single().contains("\"id\":\"m9\""))
    }

    @Test
    fun dolaczaNaglowkiUwierzytelnienia() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = TestScopeClient(backgroundScope, connector, HandshakeAuth { method, path ->
            mapOf("X-Test" to "$method $path")
        })
        client.start()
        runCurrent()
        assertEquals("GET /v1/ws", connector.headers[0]["X-Test"])
        assertNull(connector.headers[0]["X-Inny"])
    }

    @Test
    fun zlyAdresRdzeniaNieWywracaPetliATylkoPonawia() = runTest(StandardTestDispatcher()) {
        val connector = FakeConnector()
        val client = ReconnectingCoreClient(
            scope = backgroundScope,
            connector = connector,
            baseUrl = { "to-nie-adres" },
            backoff = BackoffPolicy(baseMs = 1_000, maxMs = 8_000, jitter = 0.0, random = { 0.5 }),
        )
        client.start()
        runCurrent()
        assertTrue(connector.urls.isEmpty())
        assertEquals(ConnectionState.Reconnecting(1, 1_000), client.state.value)
    }
}
