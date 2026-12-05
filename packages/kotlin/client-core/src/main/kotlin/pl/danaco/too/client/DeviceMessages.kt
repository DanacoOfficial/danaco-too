// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/main/kotlin/pl/danaco/too/client/DeviceMessages.kt
// Responsibility:   Implements DeviceMessages.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import java.time.Instant
import java.util.Base64
import java.util.UUID
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import pl.danaco.too.contract.Envelope

/**
 * Zdarzenia głosu, SMS i połączeń klienta urządzenia. Typy i ładunki są zdefiniowane w tym pliku;
 * kontrakt (`contracts/schemas/contract.json`) zawiera z nich tylko `phone.event`, `voice.stt` i `voice.tts`.
 */
object DeviceEvents {
    // klient → rdzeń
    const val VOICE_START: String = "voice.start"
    const val VOICE_AUDIO: String = "voice.audio"
    const val VOICE_END: String = "voice.end"
    const val VOICE_INTERRUPT: String = "voice.interrupt"
    const val SMS_RECEIVED: String = "sms.received"
    const val SMS_SEND_RESULT: String = "sms.send.result"
    const val CALL_MISSED: String = "call.missed"

    // rdzeń → klient
    const val VOICE_TRANSCRIPT: String = "voice.transcript"
    const val VOICE_TTS_CHUNK: String = "voice.tts.chunk"
    const val VOICE_TTS_END: String = "voice.tts.end"
    const val SMS_SEND: String = "sms.send"
    const val SMS_CANCEL: String = "sms.cancel"

    /** Typy przychodzące, które klient rozpakowuje jako [CoreEvent.Typed]. */
    val inbound: Set<String> = setOf(VOICE_TRANSCRIPT, VOICE_TTS_CHUNK, VOICE_TTS_END, SMS_SEND, SMS_CANCEL)
}

/** Kodowanie dźwięku w kopertach głosu. */
@Serializable
enum class AudioEncoding {
    @SerialName("pcm_s16le") PCM_S16LE,
    @SerialName("opus") OPUS,
}

@Serializable
data class VoiceStart(
    val utteranceId: String,
    val sampleRate: Int,
    val encoding: AudioEncoding,
    val language: String = "pl",
    /** true = rdzeń traktuje transkrypcję jako polecenie rozmowy i odpowiada mową (tryb samochodowy). */
    val speakReply: Boolean = false,
)

@Serializable
data class VoiceAudio(val utteranceId: String, val seq: Long, val data: String)

@Serializable
data class VoiceEnd(val utteranceId: String, val chunks: Long)

@Serializable
data class VoiceInterrupt(val utteranceId: String? = null)

@Serializable
data class VoiceTranscript(
    val utteranceId: String,
    val text: String,
    @SerialName("final") val isFinal: Boolean,
)

@Serializable
data class VoiceTtsChunk(
    val utteranceId: String,
    val seq: Long,
    val sampleRate: Int,
    val encoding: AudioEncoding,
    val data: String,
)

@Serializable
data class VoiceTtsEnd(val utteranceId: String, val reason: String = "complete")

@Serializable
data class SmsReceived(
    val id: String,
    val from: String,
    /** Pusta, gdy filtr na urządzeniu uznał wiadomość za kod jednorazowy lub hasło (treść nie opuszcza telefonu). */
    val body: String,
    val receivedAt: String,
    val filtered: Boolean = false,
)

/** Polecenie wysyłki SMS od rdzenia (decyzja „SMS: telefon jako jedyna bramka”); urządzenie z rolą `sms_gateway` wykonuje je po zatwierdzeniu. */
@Serializable
data class SmsSend(
    val commandId: String,
    val draftId: String? = null,
    val to: String,
    val body: String,
    /** Identyfikator kategorii (np. `personal`, `finanse`). */
    val category: String,
    /** Poziom autonomii wyliczony przez rdzeń dla tej wiadomości (0–3). */
    val level: Int,
    val contactName: String? = null,
)

@Serializable
data class SmsCancel(val commandId: String)

@Serializable
data class SmsSendResult(
    val commandId: String,
    /** held | pending_approval | scheduled | cancelled | sent | failed | refused */
    val state: String,
    val reason: String? = null,
    val sendAt: String? = null,
)

@Serializable
data class CallMissed(
    val id: String,
    val number: String,
    val contactName: String? = null,
    val at: String,
    val attempts: Int = 1,
)

/** Budowa i odczyt kopert głosu, SMS i połączeń. */
object DeviceCodec {
    private val json get() = EnvelopeCodec.json

    private fun <T> build(
        type: String,
        sessionId: String,
        serializer: KSerializer<T>,
        payload: T,
        id: String = UUID.randomUUID().toString(),
        now: Instant = Instant.now(),
    ): Envelope = EnvelopeCodec.envelope(type, sessionId, json.encodeToJsonElement(serializer, payload), id, now = now)

    fun base64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    fun fromBase64(text: String): ByteArray = Base64.getDecoder().decode(text)

    fun voiceStart(sessionId: String, p: VoiceStart) = build(DeviceEvents.VOICE_START, sessionId, VoiceStart.serializer(), p)

    fun voiceAudio(sessionId: String, utteranceId: String, seq: Long, pcm: ByteArray) =
        build(DeviceEvents.VOICE_AUDIO, sessionId, VoiceAudio.serializer(), VoiceAudio(utteranceId, seq, base64(pcm)))

    fun voiceEnd(sessionId: String, p: VoiceEnd) = build(DeviceEvents.VOICE_END, sessionId, VoiceEnd.serializer(), p)

    fun voiceInterrupt(sessionId: String, utteranceId: String?) =
        build(DeviceEvents.VOICE_INTERRUPT, sessionId, VoiceInterrupt.serializer(), VoiceInterrupt(utteranceId))

    fun smsReceived(sessionId: String, p: SmsReceived) =
        build(DeviceEvents.SMS_RECEIVED, sessionId, SmsReceived.serializer(), p, id = p.id)

    fun smsSendResult(sessionId: String, p: SmsSendResult) =
        build(DeviceEvents.SMS_SEND_RESULT, sessionId, SmsSendResult.serializer(), p)

    fun callMissed(sessionId: String, p: CallMissed) =
        build(DeviceEvents.CALL_MISSED, sessionId, CallMissed.serializer(), p, id = p.id)

    /** Polecenie przychodzące rozpakowane z ładunku [CoreEvent.Typed]. */
    fun decode(event: CoreEvent.Typed): Result<DeviceCommand> = runCatching {
        when (event.type) {
            DeviceEvents.VOICE_TRANSCRIPT ->
                DeviceCommand.Transcript(json.decodeFromJsonElement(VoiceTranscript.serializer(), event.payload))
            DeviceEvents.VOICE_TTS_CHUNK ->
                DeviceCommand.TtsChunk(json.decodeFromJsonElement(VoiceTtsChunk.serializer(), event.payload))
            DeviceEvents.VOICE_TTS_END ->
                DeviceCommand.TtsEnd(json.decodeFromJsonElement(VoiceTtsEnd.serializer(), event.payload))
            DeviceEvents.SMS_SEND -> DeviceCommand.SendSms(json.decodeFromJsonElement(SmsSend.serializer(), event.payload))
            DeviceEvents.SMS_CANCEL -> DeviceCommand.CancelSms(json.decodeFromJsonElement(SmsCancel.serializer(), event.payload))
            else -> error("Nieznany typ ${event.type}")
        }
    }
}

/** Polecenie dla urządzenia (po rozpakowaniu). */
sealed interface DeviceCommand {
    data class Transcript(val value: VoiceTranscript) : DeviceCommand
    data class TtsChunk(val value: VoiceTtsChunk) : DeviceCommand
    data class TtsEnd(val value: VoiceTtsEnd) : DeviceCommand
    data class SendSms(val value: SmsSend) : DeviceCommand
    data class CancelSms(val value: SmsCancel) : DeviceCommand
}

internal fun typedEvent(envelope: Envelope): CoreEvent.Typed = CoreEvent.Typed(envelope.id, envelope.type, envelope.payload)

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
