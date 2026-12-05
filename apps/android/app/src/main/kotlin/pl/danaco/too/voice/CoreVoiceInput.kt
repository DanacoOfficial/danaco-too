// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/voice/CoreVoiceInput.kt
// Responsibility:   Implements CoreVoiceInput.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.voice

import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import pl.danaco.too.device.VoiceInput
import pl.danaco.too.device.VoiceResult

/**
 * Wejście głosowe przez rdzeń: nagrywa PCM, wysyła do rdzenia (STT po jego stronie) i czeka na końcową
 * transkrypcję. Zakończenie wypowiedzi: cisza (VAD), limit czasu albo [finish] (drugie dotknięcie).
 */
class CoreVoiceInput(
    private val controller: VoiceController,
    private val capture: AudioRecordCapture,
    private val transcriptTimeoutMs: Long = 20_000,
) : VoiceInput {
    @Volatile private var finishRequested = false

    override val isAvailable: Boolean = true

    override fun hasPermission(): Boolean = capture.hasPermission()

    /** Prosi o zakończenie bieżącej wypowiedzi (np. drugie dotknięcie mikrofonu). */
    override fun finish() {
        finishRequested = true
    }

    override suspend fun listenOnce(): VoiceResult = listen(speakReply = false)

    /** Wypowiedź w trybie samochodowym: rdzeń odpowiada mową. Zwraca transkrypcję dla ekranu. */
    suspend fun listen(speakReply: Boolean): VoiceResult {
        if (!capture.hasPermission()) return VoiceResult.Failed("Brak zgody na mikrofon.")
        finishRequested = false
        val utterance = controller.beginUtterance(speakReply = speakReply)
        val vad = EnergyVad()
        val started = try {
            capture.record { frame, now ->
                controller.audio(frame)
                finishRequested || vad.onFrame(frame, now)
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            controller.cancelUtterance()
            throw e
        }
        if (!started) {
            controller.cancelUtterance()
            return VoiceResult.Failed("Nie udało się uruchomić mikrofonu.")
        }
        controller.endUtterance()
        return try {
            val transcript = withTimeout(transcriptTimeoutMs) {
                controller.transcripts.first { it.isFinal && it.utteranceId == utterance }
            }
            if (transcript.text.isBlank()) VoiceResult.Failed("Nie usłyszałem wypowiedzi.") else VoiceResult.Transcript(transcript.text)
        } catch (_: TimeoutCancellationException) {
            controller.cancelUtterance()
            VoiceResult.Failed("Rdzeń nie odpowiedział na wypowiedź.")
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
