// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/main/kotlin/pl/danaco/too/client/ReconnectingCoreClient.kt
// Responsibility:   Implements ReconnectingCoreClient.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import java.net.URI
import java.net.URLEncoder
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import pl.danaco.too.contract.ContractEvents
import pl.danaco.too.contract.Envelope
import pl.danaco.too.contract.EnvelopeStatus

/**
 * Ścieżka gniazda rdzenia: `/ws` (decyzja „Kanał: WebSocket + SSE/HTTP”, jak klient web i EventChannel; NIE `/v1/ws`).
 */
const val WEBSOCKET_PATH: String = "/ws"

/** Nazwa parametru wznowienia: identyfikator ostatniej odebranej koperty. */
const val RESUME_PARAM: String = "lastEventId"

/** Kody zamknięcia gniazda z rdzenia (decyzja „Uwierzytelnienie urządzeń”). */
const val CLOSE_UNAUTHORIZED: Int = 4401
const val CLOSE_REVOKED: Int = 4403

/** Adres gniazda z adresu rdzenia (http→ws, https→wss) z opcjonalnym wznowieniem. */
fun webSocketUrl(baseUrl: String, lastEventId: String?): String {
    val uri = URI(baseUrl.trim().trimEnd('/'))
    val scheme = when (uri.scheme?.lowercase()) {
        "https", "wss" -> "wss"
        "http", "ws" -> "ws"
        else -> throw IllegalArgumentException("Adres rdzenia musi zaczynać się od http:// lub https://")
    }
    require(!uri.host.isNullOrBlank()) { "Adres rdzenia nie zawiera nazwy hosta" }
    val port = if (uri.port >= 0) ":${uri.port}" else ""
    val base = uri.rawPath.orEmpty().trimEnd('/')
    val query = lastEventId?.let { "?$RESUME_PARAM=${URLEncoder.encode(it, "UTF-8")}" }.orEmpty()
    return "$scheme://${uri.host}$port$base$WEBSOCKET_PATH$query"
}

/** Odrzucenie urządzenia przez rdzeń: [revoked] = odwołane (4403), inaczej odmowa podpisu (4401). */
data class TransportRejection(val revoked: Boolean, val refusals: Int)

/**
 * Klient WebSocket z ponowieniem połączenia, wznowieniem od ostatniego zdarzenia,
 * deduplikacją po `id` koperty i kolejką offline (w pamięci).
 *
 * Uwierzytelnienie wyzwaniem `auth.challenge` (decyzja „Uwierzytelnienie urządzeń”): po odebraniu wyzwania klient odsyła `auth.response`
 * podpisany kluczem urządzenia ([challengeAuth]). Połączenie jest „gotowe” (drenaż kolejki, stan Connected)
 * dopiero po `stream.ready` — nie po samym `onOpen`. Pojedyncze 4401 NIE kasuje tożsamości: liczy odmowy i ponawia;
 * identyczność kasuje dopiero wywołujący po `TransportRejection(revoked=true)` (4403) albo po ≥3 odmowach (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”).
 */
class ReconnectingCoreClient(
    private val scope: CoroutineScope,
    private val connector: SocketConnector,
    private val baseUrl: () -> String,
    private val auth: HandshakeAuth = HandshakeAuth.None,
    private val challengeAuth: WsChallengeAuth = WsChallengeAuth.None,
    private val backoff: BackoffPolicy = BackoffPolicy(),
    private val seenCapacity: Int = 512,
    /** Próg odmów (4401), po którym wywołujący proponuje ponowne parowanie. */
    private val refusalThreshold: Int = 3,
) : CoreTransport {

    private val lock = Any()
    private val queue = ArrayDeque<Envelope>()
    private val seen = LinkedHashSet<String>()
    private var session: SocketSession? = null
    private var connected = false
    private var job: Job? = null

    @Volatile
    private var lastEventId: String? = null

    /** Kolejne odmowy podpisu (4401) od ostatniego udanego `stream.ready`. */
    private val refusals = AtomicInteger(0)

    private val _state = MutableStateFlow<ConnectionState>(ConnectionState.Disconnected)
    override val state: StateFlow<ConnectionState> = _state.asStateFlow()

    private val _pending = MutableStateFlow(0)
    override val pendingCount: StateFlow<Int> = _pending.asStateFlow()

    private val _events = MutableSharedFlow<Envelope>(extraBufferCapacity = 256, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    override val events: Flow<Envelope> = _events.asSharedFlow()

    /** Odrzucenia urządzenia przez rdzeń (do decyzji o ponownym parowaniu — ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”). */
    private val _rejections = MutableSharedFlow<TransportRejection>(extraBufferCapacity = 8, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val rejections: Flow<TransportRejection> = _rejections.asSharedFlow()

    /** Liczba ramek, których nie udało się sparsować (do diagnostyki, bez treści). */
    val malformedCount: StateFlow<Int> get() = _malformed.asStateFlow()
    private val _malformed = MutableStateFlow(0)

    /** Ostatnio odebrany identyfikator koperty (punkt wznowienia). */
    val resumePoint: String? get() = lastEventId

    override fun start() {
        synchronized(lock) {
            if (job?.isActive == true) return
            job = scope.launch { runLoop() }
        }
    }

    override fun stop() {
        val current: SocketSession?
        synchronized(lock) {
            job?.cancel()
            job = null
            current = session
            session = null
            connected = false
        }
        current?.close(1000, "stop")
        _state.value = ConnectionState.Disconnected
    }

    override fun send(envelope: Envelope): SendOutcome = synchronized(lock) {
        queue.addLast(envelope)
        drainLocked()
        _pending.value = queue.size
        if (envelope in queue) SendOutcome.QUEUED else SendOutcome.SENT
    }

    private fun drainLocked() {
        val active = session
        // Dopóki rdzeń nie potwierdził uwierzytelnienia (stream.ready), kolejka czeka.
        if (!connected || active == null) return
        while (queue.isNotEmpty()) {
            if (!active.send(EnvelopeCodec.encode(queue.first()))) return
            queue.removeFirst()
        }
    }

    private suspend fun runLoop() {
        val failures = AtomicInteger(0)
        while (scope.isActive) {
            val attempt = failures.get()
            _state.value = if (attempt == 0) ConnectionState.Connecting else ConnectionState.Reconnecting(attempt, 0)
            val closed = CompletableDeferred<Throwable?>()
            try {
                val url = webSocketUrl(baseUrl(), lastEventId)
                val headers = auth.headers("GET", WEBSOCKET_PATH)
                val opened = connector.connect(url, headers, listenerFor(failures, closed))
                synchronized(lock) {
                    session = opened
                    connected = false
                }
                closed.await()
            } catch (cancel: kotlinx.coroutines.CancellationException) {
                throw cancel
            } catch (error: Exception) {
                closed.complete(error)
            }
            synchronized(lock) {
                session = null
                connected = false
            }
            val next = failures.incrementAndGet()
            val wait = backoff.delayMs(next - 1)
            _state.value = ConnectionState.Reconnecting(next, wait)
            delay(wait)
        }
    }

    private fun listenerFor(failures: AtomicInteger, closed: CompletableDeferred<Throwable?>) = object : SocketListener {
        override fun onOpen() {
            // Otwarte gniazdo nie znaczy jeszcze „gotowe”: czekamy na auth.challenge → auth.response → stream.ready.
            _state.value = ConnectionState.Connecting
        }

        override fun onMessage(text: String) {
            val envelope = EnvelopeCodec.parse(text).getOrElse {
                _malformed.value += 1
                return
            }
            when (envelope.type) {
                ContractEvents.AUTH_CHALLENGE -> {
                    respondToChallenge(envelope)
                    return
                }
                ContractEvents.SYSTEM_HEARTBEAT -> return
                ContractEvents.STREAM_READY -> {
                    failures.set(0)
                    refusals.set(0)
                    synchronized(lock) {
                        connected = true
                        drainLocked()
                        _pending.value = queue.size
                    }
                    _state.value = ConnectionState.Connected
                    // stream.ready przechodzi dalej (resumed/lastSeq), z deduplikacją niżej.
                }
            }
            synchronized(lock) {
                if (!seen.add(envelope.id)) return
                if (seen.size > seenCapacity) seen.remove(seen.first())
                lastEventId = envelope.id
            }
            _events.tryEmit(envelope)
        }

        override fun onClosed(code: Int, cause: Throwable?) {
            when (code) {
                CLOSE_REVOKED -> _rejections.tryEmit(TransportRejection(revoked = true, refusals = refusals.get()))
                CLOSE_UNAUTHORIZED -> {
                    val count = refusals.incrementAndGet()
                    _rejections.tryEmit(TransportRejection(revoked = false, refusals = count))
                }
            }
            closed.complete(cause)
        }
    }

    private fun respondToChallenge(challenge: Envelope) {
        val nonce = runCatching { challenge.payload.jsonObject["nonce"]?.jsonPrimitive?.contentOrNull }.getOrNull().orEmpty()
        scope.launch {
            val signed = runCatching { challengeAuth.sign(nonce) }.getOrNull() ?: return@launch
            val resume = lastEventId
            val payload = buildJsonObject {
                put("deviceId", signed.deviceId)
                put("signature", signed.signatureBase64)
                if (resume != null) put("lastEventId", resume)
            }
            val response = EnvelopeCodec.envelope(
                type = ContractEvents.AUTH_RESPONSE,
                sessionId = "system",
                payload = payload,
                id = UUID.randomUUID().toString(),
                status = EnvelopeStatus.OK,
                now = Instant.now(),
            )
            synchronized(lock) { session }?.send(EnvelopeCodec.encode(response))
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
