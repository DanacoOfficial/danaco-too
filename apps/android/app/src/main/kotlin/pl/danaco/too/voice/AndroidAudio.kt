// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/voice/AndroidAudio.kt
// Responsibility:   Implements AndroidAudio.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import java.util.concurrent.LinkedBlockingQueue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlin.coroutines.coroutineContext

/** Nagrywanie PCM 16 kHz mono (AudioRecord). Opus: zob. zgłoszenie zmiany kontraktu — `encoding` w `voice.start`. */
class AudioRecordCapture(private val context: Context, private val clock: () -> Long = System::currentTimeMillis) {

    fun hasPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /**
     * Nagrywa, aż [onFrame] zwróci true (koniec wypowiedzi) albo korutyna zostanie anulowana.
     * Ramka ma 100 ms (3200 B). Zwraca false, gdy nie udało się uruchomić mikrofonu.
     */
    @SuppressLint("MissingPermission")
    suspend fun record(
        source: Int = MediaRecorder.AudioSource.VOICE_RECOGNITION,
        onFrame: (ByteArray, Long) -> Boolean,
    ): Boolean = withContext(Dispatchers.IO) {
        if (!hasPermission()) return@withContext false
        if (!isValidSampleRate(VoiceController.SAMPLE_RATE)) return@withContext false
        val frame = VoiceController.SAMPLE_RATE / 10 * 2
        val minBuffer = AudioRecord.getMinBufferSize(
            VoiceController.SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBuffer <= 0) return@withContext false
        // Budowa AudioRecord może rzucić (UnsupportedOperationException/IllegalArgumentException zależnie od sprzętu).
        val recorder = runCatching {
            AudioRecord.Builder()
                .setAudioSource(source)
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(VoiceController.SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .build(),
                )
                .setBufferSizeInBytes(maxOf(minBuffer, frame * 4))
                .build()
        }.getOrNull() ?: return@withContext false
        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            recorder.release()
            return@withContext false
        }
        try {
            recorder.startRecording()
            val buffer = ByteArray(frame)
            while (coroutineContext.isActive) {
                var read = 0
                while (read < frame) {
                    val n = recorder.read(buffer, read, frame - read)
                    if (n <= 0) return@withContext read > 0 || n == 0
                    read += n
                }
                if (onFrame(buffer.copyOf(), clock())) break
            }
            true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            // Błąd mikrofonu (np. zajęty przez inną aplikację) — nie wywracaj rozmowy, zgłoś porażkę startu.
            false
        } finally {
            runCatching { recorder.stop() }
            runCatching { recorder.release() }
        }
    }

    private fun isValidSampleRate(rate: Int): Boolean = rate in 4_000..192_000
}

/** Odtwarzanie strumienia TTS (AudioTrack); zapis w osobnym wątku, `stop` opróżnia bufor natychmiast. */
class AudioTrackSink : PcmSink {
    private class Item(val pcm: ByteArray, val sampleRate: Int)

    private val queue = LinkedBlockingQueue<Item>()
    private val lock = Any()
    private var track: AudioTrack? = null
    private var trackRate = 0

    @Volatile private var generation = 0
    private val worker = Thread({ run() }, "danaco-tts").apply { isDaemon = true; start() }

    override fun write(pcm: ByteArray, sampleRate: Int) {
        queue.put(Item(pcm, sampleRate))
    }

    override fun stop() {
        synchronized(lock) {
            generation++
            queue.clear()
            track?.let {
                runCatching { it.pause() }
                runCatching { it.flush() }
            }
        }
    }

    private fun run() {
        while (true) {
            // Błąd jednego fragmentu (nieprawidłowy sampleRate, zajęte wyjście) nie może zabić wątku odtwarzania.
            try {
                val item = queue.take()
                val gen = generation
                if (!isValidSampleRate(item.sampleRate)) continue
                val t = synchronized(lock) { ensureTrack(item.sampleRate) } ?: continue
                var offset = 0
                while (offset < item.pcm.size && gen == generation) {
                    val n = t.write(item.pcm, offset, minOf(4096, item.pcm.size - offset))
                    if (n <= 0) break
                    offset += n
                }
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                // pomiń wadliwy fragment, czekaj na kolejny
            }
        }
    }

    private fun isValidSampleRate(rate: Int): Boolean = rate in 4_000..192_000

    private fun ensureTrack(sampleRate: Int): AudioTrack? {
        val current = track
        if (current != null && trackRate == sampleRate) {
            if (current.playState != AudioTrack.PLAYSTATE_PLAYING) current.play()
            return current
        }
        current?.release()
        val min = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val created = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(maxOf(min, sampleRate))
            .build()
        created.play()
        track = created
        trackRate = sampleRate
        return created
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
