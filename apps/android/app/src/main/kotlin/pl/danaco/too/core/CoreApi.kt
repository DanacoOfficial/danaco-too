// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/CoreApi.kt
// Responsibility:   Implements CoreApi.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import pl.danaco.too.contract.ConversationInfo
import pl.danaco.too.contract.ConversationList
import pl.danaco.too.contract.ContextSnapshot
import pl.danaco.too.contract.CredentialCheckResult
import pl.danaco.too.contract.CredentialInfo
import pl.danaco.too.contract.CredentialList
import pl.danaco.too.contract.DecisionList
import pl.danaco.too.contract.DeviceRegistered
import pl.danaco.too.contract.HealthStatus
import pl.danaco.too.contract.MemoryDeleted
import pl.danaco.too.contract.MemoryItem
import pl.danaco.too.contract.MemoryKind
import pl.danaco.too.contract.MemoryList
import pl.danaco.too.contract.MessageAccepted
import pl.danaco.too.contract.MessageInfo
import pl.danaco.too.contract.MessageList
import pl.danaco.too.contract.OrderList
import pl.danaco.too.contract.PhoneEventIn
import pl.danaco.too.contract.PhoneEventsRequest
import pl.danaco.too.contract.PhoneEventsResult
import pl.danaco.too.contract.SystemSnapshot
import pl.danaco.too.contract.UsageSummary

/** Błąd rdzenia z kodem kontraktu (`E_…`); [offline] — brak połączenia (sieć, DNS, czas). */
class CoreApiException(val code: String, message: String, val status: Int) : Exception(message) {
    val offline: Boolean get() = code == E_OFFLINE

    /** Odwołanie urządzenia: identyczność należy skasować (4403/403 + E_DEVICE_REVOKED) — ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”. */
    val revoked: Boolean get() = code == "E_DEVICE_REVOKED"

    /** Odmowa podpisu (zły/nierozpoznany podpis) — pojedynczy przypadek NIE kasuje identyczności (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”). */
    val unauthorized: Boolean get() = code == "E_UNAUTHORIZED" || status == 401

    companion object {
        const val E_OFFLINE = "E_OFFLINE"

        /** Odpowiedź rdzenia nie dała się sparsować (zły kształt JSON) — bez wywracania aplikacji. */
        const val E_BAD_RESPONSE = "E_BAD_RESPONSE"
    }
}

/** Komunikaty po polsku dla kodów, które użytkownik widzi najczęściej (jak w kliencie web). */
internal val LOCAL_MESSAGES: Map<String, String> = mapOf(
    CoreApiException.E_OFFLINE to "Brak połączenia z rdzeniem.",
    "E_UNAUTHORIZED" to "Rdzeń nie rozpoznaje tego urządzenia (podpis odrzucony).",
    "E_DEVICE_REVOKED" to "To urządzenie zostało odwołane. Sparuj je ponownie.",
    "E_PAIRING_CODE_INVALID" to "Kod jest nieprawidłowy albo został już użyty.",
    "E_PAIRING_CODE_EXPIRED" to "Kod wygasł (ważność 10 minut). Poproś o nowy.",
    "E_RATE_LIMITED" to "Zbyt wiele prób. Spróbuj ponownie za chwilę.",
    "E_CONFIRMATION_REQUIRED" to "Potwierdź działanie na urządzeniu, aby zapisać dostęp.",
    "E_CONFLICT" to "Aktywny dostęp o tej nazwie już istnieje. Odwołaj go najpierw.",
    "E_CREDENTIAL_KEY_UNAVAILABLE" to "Sejf jest niedostępny na serwerze (brak klucza). Zgłoś administratorowi.",
    "E_CREDENTIAL_REVOKED" to "Ten dostęp jest odwołany.",
)

/** Dane podpisu: identyfikator urządzenia i klucz. Przy rejestracji identyfikatorem jest [Signing.REGISTER_ID]. */
data class Signer(val deviceId: String, val key: Ed25519Key)

/**
 * Klient HTTP rdzenia Danaco Too: podpisane żądania `X-Too-*` (decyzja „Uwierzytelnienie urządzeń”) do tras `/api/…` — odpowiednik
 * `CoreClient` z klienta web.
 */
class CoreApi(
    private val baseUrl: () -> String,
    private val signer: () -> Signer?,
    val http: OkHttpClient = defaultHttp(),
) {
    val json: Json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
        explicitNulls = false
        coerceInputValues = true
    }

    private fun url(pathWithQuery: String): HttpUrl = (baseUrl().trimEnd('/') + pathWithQuery).toHttpUrl()

    /**
     * Różnica zegara (ms) wyliczona z nagłówka `Date` odpowiedzi rdzenia: czas serwera − czas lokalny.
     * Dodawana do znacznika podpisu, aby odchylony zegar telefonu nie powodował odrzucenia podpisu (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”).
     */
    @Volatile
    var clockOffsetMs: Long = 0L
        private set

    /** Prawda, gdy zegar został skorygowany z nagłówka Date (po choć jednej odpowiedzi rdzenia). */
    @Volatile
    var clockCorrected: Boolean = false
        private set

    /** Cel żądania dokładnie jak w linii żądania HTTP (ścieżka i zapytanie w postaci zakodowanej). */
    internal fun targetOf(url: HttpUrl): String = url.encodedPath + (url.encodedQuery?.let { "?$it" } ?: "")

    /** Korekta zegara z nagłówka `Date` odpowiedzi (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”): duże odchylenie telefonu psuje podpis. */
    private fun updateClock(response: Response) {
        val serverMs = response.headers.getDate("Date")?.time ?: return
        clockOffsetMs = serverMs - System.currentTimeMillis()
        clockCorrected = true
    }

    fun signedHeaders(method: String, url: HttpUrl, body: ByteArray, signer: Signer): Map<String, String> {
        val timestamp = (System.currentTimeMillis() + clockOffsetMs) / 1000
        val nonce = Signing.nonce()
        val text = Signing.requestText(method, targetOf(url), body, timestamp, nonce, signer.deviceId)
        val headers = linkedMapOf(
            "X-Too-Timestamp" to timestamp.toString(),
            "X-Too-Nonce" to nonce,
            "X-Too-Signature" to signer.key.signBase64(text),
        )
        if (signer.deviceId != Signing.REGISTER_ID) headers["X-Too-Device"] = signer.deviceId
        return headers
    }

    private suspend fun execute(method: String, pathWithQuery: String, body: String?, sign: Signer?): String =
        withContext(Dispatchers.IO) {
            val target = url(pathWithQuery)
            val bytes = body?.toByteArray(Charsets.UTF_8) ?: ByteArray(0)
            val builder = Request.Builder().url(target)
            if (sign != null) signedHeaders(method, target, bytes, sign).forEach { (k, v) -> builder.header(k, v) }
            val requestBody = body?.toRequestBody(JSON_TYPE)
            builder.method(method, requestBody ?: if (method == "POST" || method == "PUT") ByteArray(0).toRequestBody(null) else null)
            val response: Response = try {
                http.newCall(builder.build()).execute()
            } catch (e: IOException) {
                throw CoreApiException(CoreApiException.E_OFFLINE, LOCAL_MESSAGES.getValue(CoreApiException.E_OFFLINE), 0)
            }
            response.use { r ->
                updateClock(r)
                val text = r.body?.string().orEmpty()
                if (!r.isSuccessful) throw errorOf(r.code, text)
                text
            }
        }

    /** Bezpieczne parsowanie odpowiedzi: zły kształt JSON → [CoreApiException] E_BAD_RESPONSE zamiast wywrócenia aplikacji. */
    private fun <T> decode(serializer: KSerializer<T>, text: String): T = try {
        json.decodeFromString(serializer, text)
    } catch (e: kotlinx.serialization.SerializationException) {
        throw CoreApiException(CoreApiException.E_BAD_RESPONSE, "Rdzeń zwrócił odpowiedź w nieoczekiwanym formacie.", 0)
    } catch (e: IllegalArgumentException) {
        throw CoreApiException(CoreApiException.E_BAD_RESPONSE, "Rdzeń zwrócił odpowiedź w nieoczekiwanym formacie.", 0)
    }

    internal fun errorOf(status: Int, text: String): CoreApiException {
        var code = "HTTP_$status"
        var message = "Rdzeń odpowiedział błędem $status."
        runCatching {
            val obj = json.parseToJsonElement(text).jsonObject
            val payload = (obj["payload"] as? JsonObject) ?: obj
            payload["code"]?.jsonPrimitive?.contentOrNull?.let { code = it }
            payload["message"]?.jsonPrimitive?.contentOrNull?.let { message = it }
        }
        LOCAL_MESSAGES[code]?.let { local ->
            if (code != "E_UNAUTHORIZED" || status == 401) message = local
        }
        return CoreApiException(code, message, status)
    }

    fun signerOrNull(): Signer? = signer()

    private fun requireSigner(): Signer =
        signer() ?: throw CoreApiException("E_UNAUTHORIZED", LOCAL_MESSAGES.getValue("E_UNAUTHORIZED"), 401)

    suspend fun <T> call(method: String, path: String, serializer: KSerializer<T>, body: JsonElement? = null): T {
        val text = execute(method, path, body?.let { json.encodeToString(JsonElement.serializer(), it) }, requireSigner())
        return decode(serializer, text)
    }

    // --- trasy bez podpisu i rejestracja ---

    suspend fun health(): HealthStatus = decode(HealthStatus.serializer(), execute("GET", "/api/health", null, null))

    /** Rejestracja kodem jednorazowym; żądanie podpisane rejestrowanym kluczem (deviceId = „register”). */
    suspend fun register(code: String, name: String, key: Ed25519Key): DeviceRegistered {
        val body = buildJsonObject {
            put("pairingCode", code)
            put("deviceName", name)
            put("deviceType", "android")
            put("publicKey", key.publicKeyBase64)
        }
        val text = execute("POST", "/api/devices/registration", json.encodeToString(JsonElement.serializer(), body), Signer(Signing.REGISTER_ID, key))
        return decode(DeviceRegistered.serializer(), text)
    }

    /**
     * Zdarzenia telefonu (odebrany SMS, nieodebrane połączenie) do rdzenia — `POST /api/phone/events`
     * (phone.event w kontrakcie). decyzje „SMS: telefon jako jedyna bramka” i „Model wykonuje działania”: urządzenie zgłasza zdarzenie, model reaguje tylko na polecenie
     * właściciela. Zastępuje nieistniejące koperty sms.received/call.missed.
     */
    suspend fun phoneEvents(events: List<PhoneEventIn>): PhoneEventsResult =
        call("POST", "/api/phone/events", PhoneEventsResult.serializer(), json.encodeToJsonElement(PhoneEventsRequest.serializer(), PhoneEventsRequest(events)))

    // --- stan, rozmowy ---

    suspend fun snapshot(): SystemSnapshot = call("GET", "/api/status", SystemSnapshot.serializer())

    suspend fun conversations(limit: Int = 50): ConversationList = call("GET", "/api/conversations?limit=$limit", ConversationList.serializer())

    suspend fun createConversation(title: String?): ConversationInfo =
        call("POST", "/api/conversations", ConversationInfo.serializer(), buildJsonObject { if (title != null) put("title", title) })

    suspend fun history(id: String, after: Long = 0, limit: Int = 200): MessageList =
        call("GET", "/api/conversations/${enc(id)}/messages?after=$after&limit=$limit", MessageList.serializer())

    /**
     * Pełna historia rozmowy: pętla po [MessageList.hasMore] od kursora [MessageInfo.seq] (ustalenie „Historia ładuje tylko pierwszą stronę”).
     * Pojedyncze `history` zwracało tylko pierwszą stronę — długie rozmowy były ucinane.
     */
    suspend fun historyAll(id: String, limit: Int = 200, maxPages: Int = 100): MessageList {
        val all = mutableListOf<MessageInfo>()
        var after = 0L
        var hasMore = true
        var pages = 0
        while (hasMore && pages < maxPages) {
            val page = history(id, after, limit)
            all += page.items
            hasMore = page.hasMore && page.items.isNotEmpty()
            after = page.items.lastOrNull()?.seq ?: break
            pages++
        }
        return MessageList(conversationId = id, items = all, hasMore = false)
    }

    suspend fun send(id: String, text: String, clientId: String): MessageAccepted =
        call("POST", "/api/conversations/${enc(id)}/messages", MessageAccepted.serializer(), buildJsonObject {
            put("text", text)
            put("clientId", clientId)
        })

    // --- dzień: kontekst, koszt, zlecenia, decyzje ---

    suspend fun context(): ContextSnapshot = call("GET", "/api/context", ContextSnapshot.serializer())

    suspend fun usage(days: Int = 1): UsageSummary = call("GET", "/api/cost?days=$days", UsageSummary.serializer())

    suspend fun orders(): OrderList = call("GET", "/api/work-orders", OrderList.serializer())

    suspend fun decisions(state: String? = null): DecisionList =
        call("GET", "/api/decisions" + (state?.let { "?status=$it" } ?: ""), DecisionList.serializer())

    // --- pamięć ---

    suspend fun memoryReview(limit: Int = 50): MemoryList = call("GET", "/api/memory/review?limit=$limit", MemoryList.serializer())

    suspend fun memorySearch(q: String, limit: Int = 30): MemoryList =
        call("GET", "/api/memory/search?q=${enc(q)}&limit=$limit", MemoryList.serializer())

    suspend fun memoryWrite(kind: MemoryKind, text: String): MemoryItem =
        call("POST", "/api/memory", MemoryItem.serializer(), buildJsonObject {
            put("kind", kind.value)
            put("text", text)
            put("source", "user")
        })

    suspend fun memoryUpdate(id: String, text: String, kind: MemoryKind): MemoryItem =
        call("PUT", "/api/memory/${enc(id)}", MemoryItem.serializer(), buildJsonObject {
            put("text", text)
            put("kind", kind.value)
        })

    suspend fun memoryDelete(id: String): MemoryDeleted = call("DELETE", "/api/memory/${enc(id)}", MemoryDeleted.serializer())

    suspend fun undo(auditId: Long): JsonElement = call("POST", "/api/audit/$auditId/undo", JsonElement.serializer(), JsonObject(emptyMap()))

    // --- dostępy (sejf poświadczeń) ---

    suspend fun credentials(): CredentialList = call("GET", "/api/credentials", CredentialList.serializer())

    suspend fun addCredential(body: JsonObject): CredentialInfo = call("POST", "/api/credentials", CredentialInfo.serializer(), body)

    suspend fun revokeCredential(id: String): CredentialInfo = call("DELETE", "/api/credentials/${enc(id)}", CredentialInfo.serializer())

    suspend fun checkCredential(id: String): CredentialCheckResult =
        call("POST", "/api/credentials/${enc(id)}/verify", CredentialCheckResult.serializer(), JsonObject(emptyMap()))

    // --- głos (voice.stt, voice.tts) ---

    /** Rozpoznanie mowy: surowe PCM 16-bit mono (`LINEAR16`) → tekst. Ciało podpisane jak każde inne. */
    suspend fun stt(pcm: ByteArray, sampleRate: Int): String = withContext(Dispatchers.IO) {
        val s = requireSigner()
        val target = url("/api/voice/recognize?codec=LINEAR16&frequency=$sampleRate")
        val builder = Request.Builder().url(target)
        signedHeaders("POST", target, pcm, s).forEach { (k, v) -> builder.header(k, v) }
        builder.post(pcm.toRequestBody(AUDIO_TYPE))
        val response: Response = try {
            http.newCall(builder.build()).execute()
        } catch (e: IOException) {
            throw CoreApiException(CoreApiException.E_OFFLINE, LOCAL_MESSAGES.getValue(CoreApiException.E_OFFLINE), 0)
        }
        response.use { r ->
            updateClock(r)
            val text = r.body?.string().orEmpty()
            if (!r.isSuccessful) throw errorOf(r.code, text)
            runCatching { json.parseToJsonElement(text).jsonObject["text"]?.jsonPrimitive?.contentOrNull }.getOrNull().orEmpty()
        }
    }

    /** Synteza mowy: tekst → dźwięk Ogg/Opus. */
    suspend fun tts(text: String): ByteArray {
        val body = buildJsonObject { put("text", text.take(4800)) }
        val result = call("POST", "/api/voice/synthesize", JsonElement.serializer(), body).jsonObject
        val audio = result["audio"]?.jsonPrimitive?.contentOrNull.orEmpty()
        return java.util.Base64.getDecoder().decode(audio)
    }

    /** Adres strumienia SSE (zapas kanału zdarzeń) i nagłówki podpisu. */
    fun sseRequest(lastSeq: Long?): Request {
        val target = url("/api/events")
        val s = requireSigner()
        val builder = Request.Builder().url(target).header("Accept", "text/event-stream")
        signedHeaders("GET", target, ByteArray(0), s).forEach { (k, v) -> builder.header(k, v) }
        if (lastSeq != null) builder.header("Last-Event-ID", lastSeq.toString())
        return builder.build()
    }

    /** Adres gniazda `/ws` (https → wss). */
    fun webSocketUrl(): String {
        val base = baseUrl().trimEnd('/')
        return when {
            base.startsWith("https://") -> "wss://" + base.removePrefix("https://")
            base.startsWith("http://") -> "ws://" + base.removePrefix("http://")
            else -> base
        } + "/ws"
    }

    companion object {
        private val JSON_TYPE = "application/json".toMediaType()
        private val AUDIO_TYPE = "application/octet-stream".toMediaType()

        fun enc(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
