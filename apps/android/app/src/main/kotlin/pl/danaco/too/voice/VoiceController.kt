// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/voice/VoiceController.kt
// Responsibility:   Implements VoiceController.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.voice

import java.util.UUID
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import pl.danaco.too.client.AudioEncoding
import pl.danaco.too.client.DeviceCodec
import pl.danaco.too.client.VoiceEnd
import pl.danaco.too.client.VoiceStart
import pl.danaco.too.client.VoiceTranscript
import pl.danaco.too.client.VoiceTtsChunk
import pl.danaco.too.client.VoiceTtsEnd
import pl.danaco.too.contract.Envelope

/** Stan rozmowy głosowej. */
enum class VoicePhase { IDLE, LISTENING, THINKING, SPEAKING }

/** Odtwarzacz strumienia TTS (AudioTrack w aplikacji, atrapa w testach). */
interface PcmSink {
    fun write(pcm: ByteArray, sampleRate: Int)

    /** Natychmiast przerywa i opróżnia bufor. */
    fun stop()
}

/** Kanał do rdzenia (wysyłka koperty). */
fun interface EnvelopeUplink {
    fun send(envelope: Envelope)
}

/**
 * Logika rozmowy głosowej (ADR-9: STT i TTS po stronie rdzenia). Nagrany dźwięk PCM 16 kHz jest wysyłany jako
 * `voice.audio`, rdzeń odsyła `voice.transcript` i strumień `voice.tts.chunk`. Przerwanie mowy wysyła
 * `voice.interrupt` i natychmiast zatrzymuje odtwarzanie (także przy zabraniu głosu w trakcie odpowiedzi).
 */
class VoiceController(
    private val sessionId: String,
    private val uplink: EnvelopeUplink,
    private val sink: PcmSink,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val _phase = MutableStateFlow(VoicePhase.IDLE)
    val phase: StateFlow<VoicePhase> = _phase.asStateFlow()

    private val _transcripts = MutableSharedFlow<VoiceTranscript>(extraBufferCapacity = 16)
    val transcripts: SharedFlow<VoiceTranscript> = _transcripts.asSharedFlow()

    private val _lastTranscript = MutableStateFlow("")
    val lastTranscript: StateFlow<String> = _lastTranscript.asStateFlow()

    private var utteranceId: String? = null
    private var seq = 0L
    private var speakingUtterance: String? = null

    val currentUtterance: String? get() = utteranceId

    /** Zaczyna wypowiedź; jeśli asystent mówi, najpierw go przerywa. */
    @Synchronized
    fun beginUtterance(sampleRate: Int = SAMPLE_RATE, speakReply: Boolean = false): String {
        if (_phase.value == VoicePhase.SPEAKING) interruptSpeech()
        val id = newId()
        utteranceId = id
        seq = 0
        uplink.send(DeviceCodec.voiceStart(sessionId, VoiceStart(id, sampleRate, AudioEncoding.PCM_S16LE, speakReply = speakReply)))
        _phase.value = VoicePhase.LISTENING
        return id
    }

    @Synchronized
    fun audio(pcm: ByteArray) {
        val id = utteranceId ?: return
        if (_phase.value != VoicePhase.LISTENING || pcm.isEmpty()) return
        uplink.send(DeviceCodec.voiceAudio(sessionId, id, seq++, pcm))
    }

    /** Koniec wypowiedzi użytkownika — rdzeń odpowie transkrypcją i mową. */
    @Synchronized
    fun endUtterance() {
        val id = utteranceId ?: return
        if (_phase.value != VoicePhase.LISTENING) return
        uplink.send(DeviceCodec.voiceEnd(sessionId, VoiceEnd(id, seq)))
        _phase.value = VoicePhase.THINKING
    }

    /** Anulowanie wypowiedzi bez wysyłania dźwięku do odpowiedzi. */
    @Synchronized
    fun cancelUtterance() {
        if (_phase.value == VoicePhase.LISTENING) {
            uplink.send(DeviceCodec.voiceInterrupt(sessionId, utteranceId))
            _phase.value = VoicePhase.IDLE
            utteranceId = null
        }
    }

    /** Przerwanie mowy asystenta (duży przycisk w trybie samochodowym albo zabranie głosu). */
    @Synchronized
    fun interruptSpeech() {
        if (_phase.value != VoicePhase.SPEAKING && _phase.value != VoicePhase.THINKING) return
        sink.stop()
        uplink.send(DeviceCodec.voiceInterrupt(sessionId, speakingUtterance ?: utteranceId))
        speakingUtterance = null
        _phase.value = VoicePhase.IDLE
    }

    @Synchronized
    fun onTranscript(value: VoiceTranscript) {
        if (value.isFinal) _lastTranscript.value = value.text
        _transcripts.tryEmit(value)
    }

    @Synchronized
    fun onTtsChunk(chunk: VoiceTtsChunk) {
        // Fragmenty przerwanej wypowiedzi (spóźnione w sieci) są odrzucane.
        if (_phase.value == VoicePhase.IDLE || _phase.value == VoicePhase.LISTENING) return
        // Fragment z poprzedniej/innej wypowiedzi (po jej przerwaniu) nie może odezwać się w bieżącej — porównaj utteranceId.
        val current = utteranceId
        if (current != null && chunk.utteranceId != current) return
        if (chunk.encoding != AudioEncoding.PCM_S16LE) return
        val bytes = runCatching { DeviceCodec.fromBase64(chunk.data) }.getOrNull() ?: return
        speakingUtterance = chunk.utteranceId
        _phase.value = VoicePhase.SPEAKING
        sink.write(bytes, chunk.sampleRate)
    }

    @Synchronized
    fun onTtsEnd(end: VoiceTtsEnd) {
        if (_phase.value == VoicePhase.SPEAKING || _phase.value == VoicePhase.THINKING) {
            speakingUtterance = null
            _phase.value = VoicePhase.IDLE
        }
    }

    companion object {
        const val SAMPLE_RATE: Int = 16_000
    }
}

/** Prosty detektor ciszy po energii (RMS) — kończy wypowiedź po [silenceMs] ciszy po mowie. */
class EnergyVad(
    private val threshold: Double = 900.0,
    private val silenceMs: Long = 1_200,
    private val maxMs: Long = 20_000,
) {
    private var heardSpeech = false
    private var silentSince: Long = -1
    private var startedAt: Long = -1

    /** Zwraca true, gdy wypowiedź należy zakończyć. [pcm] to 16-bitowe próbki little-endian. */
    fun onFrame(pcm: ByteArray, nowMs: Long): Boolean {
        if (startedAt < 0) startedAt = nowMs
        val loud = rms(pcm) >= threshold
        if (loud) {
            heardSpeech = true
            silentSince = -1
        } else if (silentSince < 0) {
            silentSince = nowMs
        }
        if (nowMs - startedAt >= maxMs) return true
        return heardSpeech && silentSince >= 0 && nowMs - silentSince >= silenceMs
    }

    companion object {
        fun rms(pcm: ByteArray): Double {
            val samples = pcm.size / 2
            if (samples == 0) return 0.0
            var sum = 0.0
            for (i in 0 until samples) {
                val v = ((pcm[2 * i + 1].toInt() shl 8) or (pcm[2 * i].toInt() and 0xFF)).toShort().toInt()
                sum += v.toDouble() * v
            }
            return Math.sqrt(sum / samples)
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
