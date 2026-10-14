package pl.danaco.too.client

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import pl.danaco.too.contract.Envelope

/** Stan połączenia z rdzeniem. */
sealed interface ConnectionState {
    /** Połączenie nie jest utrzymywane (przed startem lub po zatrzymaniu). */
    data object Disconnected : ConnectionState

    /** Pierwsza próba połączenia. */
    data object Connecting : ConnectionState

    data object Connected : ConnectionState

    /** Oczekiwanie [delayMs] przed próbą numer [attempt] (od 1). */
    data class Reconnecting(val attempt: Int, val delayMs: Long) : ConnectionState
}

/** Wynik wysłania koperty. */
enum class SendOutcome {
    /** Wysłano na otwarte połączenie. */
    SENT,

    /** Brak połączenia — koperta czeka w kolejce i zostanie wysłana po powrocie sieci. */
    QUEUED,
}

/** Transport koperty wobec rdzenia. */
interface CoreTransport {
    val state: StateFlow<ConnectionState>

    /** Liczba kopert oczekujących na wysłanie (kolejka offline). */
    val pendingCount: StateFlow<Int>

    /** Zdarzenia przychodzące (bez duplikatów, w kolejności odbioru). */
    val events: Flow<Envelope>

    fun start()

    fun stop()

    fun send(envelope: Envelope): SendOutcome
}

/** Nagłówki uwierzytelnienia dla uzgodnienia połączenia (ADR-12: podpis kluczem urządzenia). */
fun interface HandshakeAuth {
    suspend fun headers(method: String, path: String): Map<String, String>

    companion object {
        val None: HandshakeAuth = HandshakeAuth { _, _ -> emptyMap() }
    }
}

/** Otwarta sesja gniazda. */
interface SocketSession {
    fun send(text: String): Boolean

    fun close(code: Int, reason: String)
}

/** Odbiornik zdarzeń gniazda; wywoływany z dowolnego wątku. */
interface SocketListener {
    fun onOpen()

    fun onMessage(text: String)

    /** Zamknięcie lub błąd — po tym zdarzeniu gniazdo jest nieużywalne. */
    fun onClosed(cause: Throwable?)
}

/** Fabryka gniazd (OkHttp w aplikacji, atrapa w testach). */
fun interface SocketConnector {
    fun connect(url: String, headers: Map<String, String>, listener: SocketListener): SocketSession
}
