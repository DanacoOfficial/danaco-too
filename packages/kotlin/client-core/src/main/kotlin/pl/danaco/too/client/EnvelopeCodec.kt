// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/main/kotlin/pl/danaco/too/client/EnvelopeCodec.kt
// Responsibility:   Implements EnvelopeCodec.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import java.time.Instant
import java.util.UUID
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import pl.danaco.too.contract.ChatChunk
import pl.danaco.too.contract.ChatEnd
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.contract.ChatUserMessage
import pl.danaco.too.contract.ContractEvents
import pl.danaco.too.contract.DeviceAction
import pl.danaco.too.contract.DeviceActionResult
import pl.danaco.too.contract.DeviceRegistered
import pl.danaco.too.contract.Envelope
import pl.danaco.too.contract.EnvelopeStatus
import pl.danaco.too.contract.ErrorPayload

/** Zdarzenie rdzenia rozpakowane z koperty. */
sealed interface CoreEvent {
    /** Identyfikator koperty (do wznowienia i deduplikacji). */
    val envelopeId: String

    data class Chunk(
        override val envelopeId: String,
        val conversationId: String,
        val index: Long,
        val text: String,
    ) : CoreEvent

    data class End(
        override val envelopeId: String,
        val conversationId: String,
        val reason: ChatEndReason,
        val chunks: Long,
    ) : CoreEvent

    data class Failure(
        override val envelopeId: String,
        val code: String,
        val message: String,
    ) : CoreEvent

    data class Registered(
        override val envelopeId: String,
        val registered: DeviceRegistered,
    ) : CoreEvent

    /** Zdarzenie głosu/SMS spoza kontraktu 0.1.0 (patrz [DeviceEvents]); rozpakowuje je [DeviceCodec.decode]. */
    data class Typed(
        override val envelopeId: String,
        val type: String,
        val payload: kotlinx.serialization.json.JsonElement,
    ) : CoreEvent

    /**
     * Polecenie wykonania narzędzia na urządzeniu (`device.action`, decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”). Rdzeń wysyła je tylko w turze
     * właściciela; urządzenie wykonuje i odsyła [DeviceActionResult] kopertą `device.action.result`.
     */
    data class ActionRequest(
        override val envelopeId: String,
        val action: DeviceAction,
    ) : CoreEvent

    /** Typ nieznany tej wersji klienta — pomijany, ale liczony do wznowienia. */
    data class Unknown(
        override val envelopeId: String,
        val type: String,
    ) : CoreEvent
}

/** Parsowanie i budowa kopert kontraktu. */
object EnvelopeCodec {
    val json: Json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

    /** Parsuje tekst ramki WebSocket na kopertę; błąd zwraca jako [Result.failure]. */
    fun parse(text: String): Result<Envelope> = runCatching {
        val envelope = json.decodeFromString(Envelope.serializer(), text)
        require(envelope.id.isNotBlank()) { "Pusty identyfikator koperty" }
        require(envelope.type.isNotBlank()) { "Pusty typ koperty" }
        envelope
    }

    fun encode(envelope: Envelope): String = json.encodeToString(Envelope.serializer(), envelope)

    fun envelope(
        type: String,
        sessionId: String,
        payload: JsonElement,
        id: String = UUID.randomUUID().toString(),
        status: EnvelopeStatus = EnvelopeStatus.OK,
        now: Instant = Instant.now(),
    ): Envelope = Envelope(
        type = type,
        id = id,
        sessionId = sessionId,
        payload = payload,
        status = status,
        timestamp = now.toString(),
    )

    /** Koperta `device.action.result` z wynikiem wykonania narzędzia urządzenia (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”). */
    fun deviceActionResult(
        sessionId: String,
        result: DeviceActionResult,
        id: String = UUID.randomUUID().toString(),
        now: Instant = Instant.now(),
    ): Envelope = envelope(
        type = ContractEvents.DEVICE_ACTION_RESULT,
        sessionId = sessionId,
        payload = json.encodeToJsonElement(DeviceActionResult.serializer(), result),
        id = id,
        status = if (result.ok) EnvelopeStatus.OK else EnvelopeStatus.ERROR,
        now = now,
    )

    /** Koperta `chat.message` z wiadomością użytkownika. */
    fun chatMessage(
        sessionId: String,
        conversationId: String,
        text: String,
        id: String = UUID.randomUUID().toString(),
        now: Instant = Instant.now(),
    ): Envelope = envelope(
        type = ContractEvents.CHAT_MESSAGE,
        sessionId = sessionId,
        payload = json.encodeToJsonElement(ChatUserMessage.serializer(), ChatUserMessage(conversationId, text)),
        id = id,
        now = now,
    )

    /** Rozpakowuje ładunek według pola `type` i `status`. */
    fun toEvent(envelope: Envelope): CoreEvent = runCatching {
        if (envelope.status == EnvelopeStatus.ERROR || envelope.type == ContractEvents.ERROR) {
            val error = json.decodeFromJsonElement(ErrorPayload.serializer(), envelope.payload)
            return@runCatching CoreEvent.Failure(envelope.id, error.code, error.message)
        }
        when (envelope.type) {
            ContractEvents.CHAT_CHUNK -> {
                val chunk = json.decodeFromJsonElement(ChatChunk.serializer(), envelope.payload)
                CoreEvent.Chunk(envelope.id, chunk.conversationId, chunk.index, chunk.text)
            }
            ContractEvents.CHAT_END -> {
                val end = json.decodeFromJsonElement(ChatEnd.serializer(), envelope.payload)
                CoreEvent.End(envelope.id, end.conversationId, end.reason, end.chunks)
            }
            ContractEvents.DEVICE_REGISTERED -> CoreEvent.Registered(
                envelope.id,
                json.decodeFromJsonElement(DeviceRegistered.serializer(), envelope.payload),
            )
            ContractEvents.DEVICE_ACTION -> CoreEvent.ActionRequest(
                envelope.id,
                json.decodeFromJsonElement(DeviceAction.serializer(), envelope.payload),
            )
            in DeviceEvents.inbound -> typedEvent(envelope)
            else -> CoreEvent.Unknown(envelope.id, envelope.type)
        }
    }.getOrElse {
        CoreEvent.Failure(envelope.id, "E_BAD_REQUEST", "Nie udało się odczytać ładunku zdarzenia ${envelope.type}.")
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
