// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/EventChannel.kt
// Responsibility:   Implements EventChannel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package pl.danaco.too.core

import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.onTimeout
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** Koperta zdarzenia rdzenia (pola koperty kontraktu; ładunek jako obiekt JSON). */
@Serializable
data class CoreEvent(
    val type: String,
    val id: String = "",
    val sessionId: String = "",
    val payload: JsonObject = JsonObject(emptyMap()),
    val status: String = "ok",
    val timestamp: String = "",
    val seq: Long? = null,
) {
    fun text(field: String): String? = payload[field]?.jsonPrimitive?.contentOrNull
}

enum class Transport { WebSocket, Sse }

/** Stan kanału zdarzeń. */
sealed interface LinkState {
    data object Idle : LinkState
    data object Connecting : LinkState
    data class Online(val transport: Transport) : LinkState
    data class Offline(val retryInSeconds: Int) : LinkState
}

/** Urządzenie odwołane albo nierozpoznane — trzeba sparować ponownie. */
class DeviceRejectedException(val revoked: Boolean) : Exception(if (revoked) "Urządzenie odwołane" else "Urządzenie nierozpoznane")

/**
 * Kanał zdarzeń jak w kliencie web: najpierw WebSocket `/ws` (wyzwanie `auth.challenge` podpisywane kluczem urządzenia,
 * wznowienie `lastEventId`), a gdy gniazdo nie dojdzie do gotowości — zapas SSE `GET /api/events` na 60 s.
 * Ponowienia: 1, 2, 4 … 30 s; brak aktywności przez 35 s zrywa połączenie.
 */
class EventChannel(
    private val api: CoreApi,
    private val scope: CoroutineScope,
    private val onRejected: (DeviceRejectedException) -> Unit,
    /**
     * Odmowa podpisu (4401/401) — NIE kasuje identyczności (CLI-01). Dostaje narastający licznik odmów od
     * ostatniego `stream.ready` i informację, czy zegar został już skorygowany z nagłówka Date. Wywołujący decyduje
     * (dopiero po ≥3 odmowach ze skorygowanym zegarem), czy zaproponować ponowne parowanie.
     */
    private val onRefused: (count: Int, clockCorrected: Boolean) -> Unit = { _, _ -> },
) {
    /** Kolejne odmowy podpisu od ostatniego udanego uwierzytelnienia. */
    private val refusals = java.util.concurrent.atomic.AtomicInteger(0)
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }
    private val streamHttp: OkHttpClient = api.http.newBuilder()
        .readTimeout(INACTIVITY_MS, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val _state = MutableStateFlow<LinkState>(LinkState.Idle)
    val state: StateFlow<LinkState> = _state.asStateFlow()

    private val _events = MutableSharedFlow<CoreEvent>(extraBufferCapacity = 512, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val events: SharedFlow<CoreEvent> = _events.asSharedFlow()

    @Volatile
    var lastSeq: Long? = null
        private set

    private var job: Job? = null
    private var webSocketBlockedUntil = 0L
    private val wake = Channel<Unit>(Channel.CONFLATED)

    fun start() {
        if (job?.isActive == true) return
        lastSeq = null
        webSocketBlockedUntil = 0L
        job = scope.launch { loop() }
    }

    fun stop() {
        job?.cancel()
        job = null
        _state.value = LinkState.Idle
    }

    /** Przerywa oczekiwanie na ponowienie (np. po powrocie sieci). */
    fun reconnectNow() {
        wake.trySend(Unit)
    }

    /** Zapomina punkt wznowienia (po E_RESUME_GAP). */
    fun resetResume() {
        lastSeq = null
    }

    private suspend fun loop() {
        var attempt = 0
        while (coroutineContext.isActive) {
            if (_state.value !is LinkState.Online) _state.value = LinkState.Connecting
            try {
                cycle { attempt = 0 }
            } catch (e: DeviceRejectedException) {
                _state.value = LinkState.Idle
                onRejected(e)
                return
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                // błąd cyklu — ponowienie niżej
            }
            val waitMs = backoffMs(attempt++)
            _state.value = LinkState.Offline(((waitMs + 999) / 1000).toInt())
            select {
                wake.onReceive { }
                onTimeout(waitMs) { }
            }
        }
    }

    private suspend fun cycle(onReady: () -> Unit) {
        if (System.currentTimeMillis() >= webSocketBlockedUntil) {
            val result = runWebSocket(onReady)
            if (result.rejected != null) throw result.rejected
            if (result.reachedReady) return
            webSocketBlockedUntil = System.currentTimeMillis() + WS_PAUSE_MS
        }
        runSse(onReady)
    }

    private class WsResult(val reachedReady: Boolean, val rejected: DeviceRejectedException? = null)

    private suspend fun runWebSocket(onReady: () -> Unit): WsResult {
        val signer = api.signerOrNull() ?: throw DeviceRejectedException(false)
        val done = CompletableDeferred<WsResult>()
        var ready = false
        var firstChallenge = true
        val activity = MutableStateFlow(System.currentTimeMillis())
        val request = Request.Builder().url(api.webSocketUrl()).build()
        val socket = streamHttp.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                activity.value = System.currentTimeMillis()
                val event = parse(text) ?: return
                when (event.type) {
                    "auth.challenge" -> {
                        val nonce = event.text("nonce").orEmpty()
                        val payload = buildJsonObject {
                            put("deviceId", signer.deviceId)
                            put("signature", signer.key.signBase64(Signing.challengeText(nonce, signer.deviceId)))
                            val resume = if (firstChallenge) lastSeq else null
                            if (resume != null) put("lastEventId", resume)
                        }
                        firstChallenge = false
                        val response = buildJsonObject {
                            put("type", "auth.response")
                            put("id", UUID.randomUUID().toString())
                            put("sessionId", "system")
                            put("payload", payload)
                            put("status", "ok")
                            put("timestamp", java.time.Instant.now().toString())
                        }
                        webSocket.send(response.toString())
                        return
                    }
                    "system.heartbeat" -> return
                    "stream.ready" -> if (!ready) {
                        ready = true
                        refusals.set(0)
                        _state.value = LinkState.Online(Transport.WebSocket)
                        onReady()
                    }
                }
                deliver(event)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, null)
                finish(code)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = finish(code)

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = finish(0)

            private fun finish(code: Int) {
                // Tylko odwołanie (4403) kasuje identyczność. 4401 (zła/odrzucona odpowiedź na wyzwanie) to odmowa:
                // liczymy ją i ponawiamy — pojedyncze 4401 NIE kasuje tożsamości (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”).
                val rejected = if (code == CLOSE_REVOKED) DeviceRejectedException(true) else null
                if (code == CLOSE_UNAUTHORIZED && !ready) onRefused(refusals.incrementAndGet(), api.clockCorrected)
                done.complete(WsResult(ready, rejected))
            }
        })
        return try {
            watch(done, activity) { ready }
        } finally {
            socket.cancel()
        }
    }

    /** Czeka na zakończenie gniazda; zrywa je, gdy przez [INACTIVITY_MS] nie przyszła żadna ramka. */
    private suspend fun <T> watch(done: CompletableDeferred<T>, activity: StateFlow<Long>, ready: () -> Boolean): T {
        while (true) {
            val result = select {
                done.onAwait { it }
                onTimeout(5_000) { null }
            }
            if (result != null) return result
            val idle = System.currentTimeMillis() - activity.value
            if (idle > INACTIVITY_MS || (!ready() && idle > CONNECT_TIMEOUT_MS)) {
                done.cancel()
                throw IllegalStateException("Brak aktywności kanału")
            }
        }
    }

    private suspend fun runSse(onReady: () -> Unit) = withContext(Dispatchers.IO) {
        val call = streamHttp.newCall(api.sseRequest(lastSeq))
        coroutineContext.job.invokeOnCompletion { call.cancel() }
        call.execute().use { response ->
            if (!response.isSuccessful) {
                val error = api.errorOf(response.code, response.body?.string().orEmpty())
                // Odwołanie (403 + E_DEVICE_REVOKED) kasuje identyczność; 401 to tylko odmowa podpisu (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”) —
                // liczymy ją i ponawiamy przez backoff, bez kasowania tożsamości.
                if (error.code == "E_DEVICE_REVOKED") throw DeviceRejectedException(true)
                if (response.code == 401) onRefused(refusals.incrementAndGet(), api.clockCorrected)
                throw error
            }
            val source = response.body?.source() ?: return@use
            val parser = SseParser()
            while (coroutineContext.isActive) {
                val line = source.readUtf8Line() ?: break
                for (frame in parser.feed(line)) {
                    val event = parse(frame.data) ?: continue
                    if (event.type == "system.heartbeat") continue
                    if (event.type == "stream.ready") {
                        _state.value = LinkState.Online(Transport.Sse)
                        onReady()
                    }
                    deliver(event)
                }
            }
        }
    }

    private fun parse(text: String): CoreEvent? = runCatching { json.decodeFromString(CoreEvent.serializer(), text) }.getOrNull()

    private fun deliver(event: CoreEvent) {
        event.seq?.let { seq -> lastSeq = maxOf(lastSeq ?: 0, seq) }
        _events.tryEmit(event)
    }

    companion object {
        const val INACTIVITY_MS = 35_000L
        const val CONNECT_TIMEOUT_MS = 15_000L
        const val WS_PAUSE_MS = 60_000L
        const val CLOSE_UNAUTHORIZED = 4401
        const val CLOSE_REVOKED = 4403

        fun backoffMs(attempt: Int): Long = minOf(30_000L, 1000L shl attempt.coerceIn(0, 5))
    }
}

/** Parser Server-Sent Events wiersz po wierszu (pola id, event, data; komentarze „:” pomijane). */
class SseParser {
    data class Frame(val id: String?, val event: String, val data: String)

    private var id: String? = null
    private var event = "message"
    private val data = mutableListOf<String>()

    fun feed(line: String): List<Frame> {
        if (line.isEmpty()) {
            val out = if (data.isNotEmpty()) listOf(Frame(id, event, data.joinToString("\n"))) else emptyList()
            event = "message"
            data.clear()
            return out
        }
        if (line.startsWith(":")) return emptyList()
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        var value = if (colon < 0) "" else line.substring(colon + 1)
        if (value.startsWith(" ")) value = value.substring(1)
        when (field) {
            "id" -> id = value
            "event" -> event = value
            "data" -> data += value
        }
        return emptyList()
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
