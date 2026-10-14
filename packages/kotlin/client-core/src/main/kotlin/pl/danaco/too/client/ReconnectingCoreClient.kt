package pl.danaco.too.client

import java.net.URI
import java.net.URLEncoder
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
import pl.danaco.too.contract.Envelope

/** Ścieżka gniazda rdzenia (C1: GET /v1/ws). */
const val WEBSOCKET_PATH: String = "/v1/ws"

/** Nazwa parametru wznowienia: identyfikator ostatniej odebranej koperty. */
const val RESUME_PARAM: String = "lastEventId"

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

/**
 * Klient WebSocket z ponowieniem połączenia, wznowieniem od ostatniego zdarzenia,
 * deduplikacją po `id` koperty i kolejką offline (w pamięci; trwała kolejka — C2 ciąg dalszy).
 */
class ReconnectingCoreClient(
    private val scope: CoroutineScope,
    private val connector: SocketConnector,
    private val baseUrl: () -> String,
    private val auth: HandshakeAuth = HandshakeAuth.None,
    private val backoff: BackoffPolicy = BackoffPolicy(),
    private val seenCapacity: Int = 512,
) : CoreTransport {

    private val lock = Any()
    private val queue = ArrayDeque<Envelope>()
    private val seen = LinkedHashSet<String>()
    private var session: SocketSession? = null
    private var connected = false
    private var job: Job? = null

    @Volatile
    private var lastEventId: String? = null

    private val _state = MutableStateFlow<ConnectionState>(ConnectionState.Disconnected)
    override val state: StateFlow<ConnectionState> = _state.asStateFlow()

    private val _pending = MutableStateFlow(0)
    override val pendingCount: StateFlow<Int> = _pending.asStateFlow()

    private val _events = MutableSharedFlow<Envelope>(extraBufferCapacity = 256, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    override val events: Flow<Envelope> = _events.asSharedFlow()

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
                    // Połączenie mogło zostać otwarte, zanim sesja była znana.
                    drainLocked()
                    _pending.value = queue.size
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
            failures.set(0)
            synchronized(lock) {
                connected = true
                drainLocked()
                _pending.value = queue.size
            }
            _state.value = ConnectionState.Connected
        }

        override fun onMessage(text: String) {
            val envelope = EnvelopeCodec.parse(text).getOrElse {
                _malformed.value += 1
                return
            }
            synchronized(lock) {
                if (!seen.add(envelope.id)) return
                if (seen.size > seenCapacity) seen.remove(seen.first())
                lastEventId = envelope.id
            }
            _events.tryEmit(envelope)
        }

        override fun onClosed(cause: Throwable?) {
            closed.complete(cause)
        }
    }
}
