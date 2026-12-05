// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/AndroidVoice.kt
// Responsibility:   Implements AndroidVoice.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.TooSession
import pl.danaco.too.voice.AudioRecordCapture

/** Mikrofon telefonu (AudioRecord 16 kHz) z detektorem końca wypowiedzi i wykrywaniem przerwania mową. */
class AndroidMicrophone(private val capture: AudioRecordCapture) : Microphone {
    override fun hasConsent(): Boolean = capture.hasPermission()

    override suspend fun recordUtterance(finish: () -> Boolean): ByteArray? {
        val detector = UtteranceDetector()
        val buffer = ByteArrayOutputStream()
        val ok = capture.record { frame, now ->
            buffer.write(frame)
            finish() || detector.frame(frame, now)
        }
        if (!ok) return null
        return if (detector.was) buffer.toByteArray() else ByteArray(0)
    }

    override suspend fun awaitSpeech() {
        val detector = InterruptionDetector()
        var speechDetected = false
        // Źródło „rozmowa” włącza tłumienie echa, więc odczytywana odpowiedź nie przerywa sama siebie.
        val ok = capture.record(MediaRecorder.AudioSource.VOICE_COMMUNICATION) { frame, _ ->
            val speech = detector.frame(frame)
            if (speech) speechDetected = true
            speech
        }
        // Błąd mikrofonu (nie ruszył / odczyt się urwał) to NIE jest przerwanie mową: nie kończymy odczytu
        // odpowiedzi, tylko czekamy na jego naturalny koniec (anulowanie korutyny). Powrót = realnie wykryta mowa.
        if (!ok || !speechDetected) kotlinx.coroutines.awaitCancellation()
    }
}

/** Odtwarzanie Ogg/Opus z syntezy mowy (MediaPlayer, kanał asystenta). */
class AndroidSpeaker(private val context: Context) : Speaker {
    @Volatile private var player: MediaPlayer? = null
    @Volatile private var end: (() -> Unit)? = null

    override suspend fun play(audio: ByteArray) {
        val file = withContext(Dispatchers.IO) {
            File(context.cacheDir, "answer-too.ogg").apply { writeBytes(audio) }
        }
        suspendCancellableCoroutine { k ->
            val mp = MediaPlayer()
            val finish = {
                if (player === mp) player = null
                runCatching { mp.release() }
                if (k.isActive) k.resume(Unit)
            }
            end = finish
            player = mp
            try {
                mp.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                mp.setDataSource(file.absolutePath)
                mp.setOnCompletionListener { finish() }
                mp.setOnErrorListener { _, _, _ -> finish(); true }
                mp.prepare()
                mp.start()
            } catch (e: Exception) {
                finish()
            }
            k.invokeOnCancellation { stop() }
        }
    }

    override fun stop() {
        val mp = player ?: return
        runCatching { mp.stop() }
        end?.invoke()
    }
}

/** Serwer Too przez sesję urządzenia: `/api/voice/recognize`, rozmowa bieżąca, `/api/voice/synthesize`. */
class TooServer(private val session: TooSession) : VoiceServer {
    override suspend fun recognize(pcm: ByteArray): String = convert { session.core.stt(pcm, VoiceConversation.FREQUENCY) }

    override suspend fun ask(text: String): String = convert { session.ask(text) }

    override suspend fun synthesize(text: String): ByteArray = convert { session.core.tts(text) }

    private suspend fun <T> convert(block: suspend () -> T): T {
        if (session.device.value == null) throw VoiceError(Problem.NO_PAIRING)
        session.start()
        return try {
            block()
        } catch (e: CoreApiException) {
            throw VoiceError(problemFor(e.code), e)
        }
    }

    companion object {
        fun problemFor(code: String): Problem = when (code) {
            "E_VOICE_UNAVAILABLE" -> Problem.SPEECH_DISABLED
            "E_TIMEOUT" -> Problem.NO_ANSWER
            "E_UNAUTHORIZED", "E_DEVICE_REVOKED" -> Problem.NO_PAIRING
            else -> Problem.CONNECTION
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
