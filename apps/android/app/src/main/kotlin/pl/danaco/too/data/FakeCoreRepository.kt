// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/data/FakeCoreRepository.kt
// Responsibility:   Implements FakeCoreRepository.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.data

import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import pl.danaco.too.client.AudioEncoding
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.client.DeviceCodec
import pl.danaco.too.client.DeviceEvents
import pl.danaco.too.client.EnvelopeCodec
import pl.danaco.too.client.VoiceTranscript
import pl.danaco.too.client.VoiceTtsChunk
import pl.danaco.too.client.VoiceTtsEnd
import pl.danaco.too.contract.Envelope
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.contract.OrderState
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.DecisionOption
import pl.danaco.too.domain.ManagedCoreRepository
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.MemoryKind
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.domain.SendResult

/** Dane przykładowe z makiet (too-01, too-04, too-07) — do podglądów, atrapy rdzenia i testów. */
object SampleData {
    val history: List<ChatMessage> = listOf(
        ChatMessage("h1", MessageRole.USER, "Co z kopią bazy na danaco-kvm-gra2 po nocy?", MessageStatus.SENT),
        ChatMessage(
            "h2",
            MessageRole.ASSISTANT,
            "Kopia zakończyła się o 03:12: 41,2 GB, bez błędów. Na dysku zostało 38 % wolnego miejsca. " +
                "Uwaga: trzy ostatnie kopie rosną o ok. 2 % tygodniowo.",
            MessageStatus.COMPLETE,
        ),
    )

    val decisions: List<Decision> = listOf(
        Decision(
            id = "d1",
            title = "Wybór bazy dla pamięci",
            summary = "Dwie opcje spełniają wymagania. Rekomendacja: pierwsza (prostsze utrzymanie).",
            options = listOf(
                DecisionOption("Jedna baza ze wektorami", "Koszt 0 zł · utrzymanie proste"),
                DecisionOption("Osobny magazyn wektorów", "Koszt +18 zł/mies. · szybsze wyszukiwanie"),
            ),
            state = OrderState.AWAITING_DECISION,
        ),
        Decision(
            id = "d2",
            title = "Wydanie na produkcję",
            summary = "Testy przeszły, czeka na zgodę Danaco Official.",
            options = emptyList(),
            state = OrderState.AWAITING_DECISION,
        ),
    )

    val memory: List<MemoryEntry> = listOf(
        MemoryEntry("m1", "Termin K-2026/114 na wtorek", "Rozmowa 12.10 · wygasa za 6 dni", MemoryKind.SHORT, "Rozmowa"),
        MemoryEntry("m2", "Okno serwisowe czw. 22:00", "SMS 13.10 · wygasa jutro", MemoryKind.SHORT, "SMS"),
        MemoryEntry("m3", "Odpowiedzi głosowe do 2 zdań", "Rozmowa 02.10 · bez wygaśnięcia", MemoryKind.LONG, "Rozmowa"),
        MemoryEntry("m4", "Wydanie zmiany", "Test → przegląd → produkcja za zgodą", MemoryKind.PROCESS, "Proces"),
    )
}

/** Atrapa rdzenia: odpowiada strumieniowo na każdą wiadomość. Nie łączy się z siecią. */
class FakeCoreRepository(
    private val scope: CoroutineScope,
    private val chunkDelayMs: Long = 350,
    private val history: List<ChatMessage> = SampleData.history,
    private val historyFailure: Throwable? = null,
    private val decisions: List<Decision> = SampleData.decisions,
    private val memory: List<MemoryEntry> = SampleData.memory,
    initialConnection: ConnectionState = ConnectionState.Connected,
) : ManagedCoreRepository {

    private val counter = AtomicLong()
    private val bus = MutableSharedFlow<CoreEvent>(extraBufferCapacity = 64)
    private val state = MutableStateFlow(initialConnection)

    override val connection: Flow<ConnectionState> = state
    override val pending: Flow<Int> = MutableStateFlow(0)
    override val events: Flow<CoreEvent> = bus.asSharedFlow()

    /** Wiadomości wysłane przez klienta (do asercji w testach). */
    val sentMessages: MutableList<Triple<String, String, String>> = mutableListOf()

    override suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>> =
        historyFailure?.let { Result.failure(it) } ?: Result.success(history)

    override suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult {
        sentMessages += Triple(conversationId, messageId, text)
        scope.launch {
            val fragments = REPLY.split(' ').mapIndexed { index, word ->
                if (index == REPLY.count { it == ' ' }) word else "$word "
            }
            fragments.forEachIndexed { index, fragment ->
                if (chunkDelayMs > 0) delay(chunkDelayMs)
                bus.emit(CoreEvent.Chunk("fake-${counter.incrementAndGet()}", conversationId, index.toLong(), fragment))
            }
            bus.emit(
                CoreEvent.End("fake-${counter.incrementAndGet()}", conversationId, ChatEndReason.COMPLETE, fragments.size.toLong()),
            )
        }
        return SendResult.Sent
    }

    /** Koperty wysłane przez klienta przez [sendEnvelope] (do asercji). */
    val sentEnvelopes: MutableList<Envelope> = java.util.Collections.synchronizedList(mutableListOf())

    private var speakReply = false
    private var voiceJob: Job? = null

    /** Wstrzyknięcie zdarzenia z rdzenia (podgląd i testy). */
    fun inject(event: CoreEvent) {
        bus.tryEmit(event)
    }

    /**
     * Atrapa głosu: po `voice.end` odpowiada transkrypcją, a przy `speakReply` także strumieniem tonów jako
     * mową (PCM 16 kHz); `voice.interrupt` przerywa strumień.
     */
    override suspend fun sendEnvelope(envelope: Envelope): SendResult {
        sentEnvelopes += envelope
        when (envelope.type) {
            DeviceEvents.VOICE_START -> {
                speakReply = envelope.payload.jsonObject["speakReply"]?.jsonPrimitive?.booleanOrNull ?: false
            }
            DeviceEvents.VOICE_END -> {
                val utterance = envelope.payload.jsonObject["utteranceId"]?.jsonPrimitive?.content ?: "u"
                voiceJob = scope.launch {
                    if (chunkDelayMs > 0) delay(chunkDelayMs)
                    val json = EnvelopeCodec.json
                    fun typed(type: String, element: kotlinx.serialization.json.JsonElement) =
                        CoreEvent.Typed("fake-${counter.incrementAndGet()}", type, element)
                    bus.emit(
                        typed(
                            DeviceEvents.VOICE_TRANSCRIPT,
                            json.encodeToJsonElement(VoiceTranscript.serializer(), VoiceTranscript(utterance, "Co z kopią bazy po nocy?", true)),
                        ),
                    )
                    if (speakReply) {
                        bus.emit(CoreEvent.Chunk("fake-${counter.incrementAndGet()}", "main", 0, "Kopia zakończyła się o 03:12, bez błędów."))
                        repeat(6) { seq ->
                            val pcm = tone(frequency = if (seq % 2 == 0) 440.0 else 554.0, millis = 400)
                            bus.emit(
                                typed(
                                    DeviceEvents.VOICE_TTS_CHUNK,
                                    json.encodeToJsonElement(
                                        VoiceTtsChunk.serializer(),
                                        VoiceTtsChunk(utterance, seq.toLong(), 16_000, AudioEncoding.PCM_S16LE, DeviceCodec.base64(pcm)),
                                    ),
                                ),
                            )
                            delay(350)
                        }
                        bus.emit(CoreEvent.End("fake-${counter.incrementAndGet()}", "main", ChatEndReason.COMPLETE, 1))
                        bus.emit(typed(DeviceEvents.VOICE_TTS_END, json.encodeToJsonElement(VoiceTtsEnd.serializer(), VoiceTtsEnd(utterance))))
                    }
                }
            }
            DeviceEvents.VOICE_INTERRUPT -> voiceJob?.cancel()
        }
        return SendResult.Sent
    }

    private fun tone(frequency: Double, millis: Int): ByteArray {
        val samples = 16_000 * millis / 1000
        val out = ByteArray(samples * 2)
        for (i in 0 until samples) {
            val v = (Math.sin(2 * Math.PI * frequency * i / 16_000) * 6000).toInt().toShort().toInt()
            out[2 * i] = (v and 0xFF).toByte()
            out[2 * i + 1] = ((v shr 8) and 0xFF).toByte()
        }
        return out
    }

    override suspend fun loadDecisions(): Result<List<Decision>> = Result.success(decisions)

    override suspend fun loadMemory(): Result<List<MemoryEntry>> = Result.success(memory)

    override fun close() = Unit

    private companion object {
        const val REPLY = "Dzień dobry, Danaco Official. To jest odpowiedź atrapy rdzenia, widoczna strumieniowo."
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
