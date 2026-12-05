// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/main/kotlin/pl/danaco/too/client/CoreTransport.kt
// Responsibility:   Implements CoreTransport.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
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

/** Nagłówki uwierzytelnienia dla uzgodnienia połączenia (decyzja „Uwierzytelnienie urządzeń”: podpis kluczem urządzenia). */
fun interface HandshakeAuth {
    suspend fun headers(method: String, path: String): Map<String, String>

    companion object {
        val None: HandshakeAuth = HandshakeAuth { _, _ -> emptyMap() }
    }
}

/** Podpis Base64 wyzwania `auth.challenge` nad `WS_PREFIX\nnonce\ndeviceId` (decyzja „Uwierzytelnienie urządzeń”). */
data class WsSignature(val deviceId: String, val signatureBase64: String)

/**
 * Uwierzytelnienie gniazda wyzwaniem `auth.challenge` (decyzja „Uwierzytelnienie urządzeń”, jak w EventChannel klienta web): rdzeń wysyła nonce,
 * klient odsyła `auth.response` z podpisem kluczem urządzenia. Zwraca null, gdy urządzenie nie ma tożsamości.
 */
fun interface WsChallengeAuth {
    suspend fun sign(nonce: String): WsSignature?

    companion object {
        /** Brak uwierzytelnienia — gniazdo bez wyzwania (tylko do testów). */
        val None: WsChallengeAuth = WsChallengeAuth { null }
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

    /**
     * Zamknięcie lub błąd — po tym zdarzeniu gniazdo jest nieużywalne.
     * [code] to kod zamknięcia WebSocket (0 przy błędzie sieci bez kodu).
     */
    fun onClosed(code: Int, cause: Throwable?)
}

/** Fabryka gniazd (OkHttp w aplikacji, atrapa w testach). */
fun interface SocketConnector {
    fun connect(url: String, headers: Map<String, String>, listener: SocketListener): SocketSession
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
