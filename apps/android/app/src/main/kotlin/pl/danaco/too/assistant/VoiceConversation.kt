// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/VoiceConversation.kt
// Responsibility:   Implements VoiceConversation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select

/** Faza rozmowy głosowej asystenta. */
enum class Phase { READY, LISTENS, THINKS, SPEAKS }

/** Problem do pokazania w panelu (klucz tekstu z `texts.android.assistant`). */
enum class Problem(val key: String) {
    MICROPHONE("assistant.noMicrophone"),
    MICROPHONE_ERROR("assistant.microphoneError"),
    SPEECH_DISABLED("assistant.speechDisabled"),
    CONNECTION("assistant.connectionError"),
    NOTHING_HEARD("assistant.notHeard"),
    NO_ANSWER("assistant.noAnswer"),
    NO_PAIRING("assistant.noPairing"),
}

/** Błąd usług głosu i rozmowy przetłumaczony na [Problem]. */
class VoiceError(val problem: Problem, cause: Throwable? = null) : Exception(problem.name, cause)

/** Mikrofon: PCM 16-bit, mono, [CZESTOTLIWOSC] Hz. */
interface Microphone {
    fun hasConsent(): Boolean

    /**
     * Nagrywa jedną wypowiedź: kończy po ciszy następującej po mowie, po [zakoncz] albo po limicie. Zwraca pustą tablicę,
     * gdy nikt nic nie powiedział; `null`, gdy mikrofonu nie udało się uruchomić.
     */
    suspend fun recordUtterance(finish: () -> Boolean): ByteArray?

    /** Czeka, aż użytkownik zacznie mówić w trakcie odtwarzania odpowiedzi (przerwanie mową). */
    suspend fun awaitSpeech()
}

/** Serwer Too: rozpoznawanie mowy, rozmowa z asystentem, synteza mowy. Błędy jako [BladGlosu]. */
interface VoiceServer {
    suspend fun recognize(pcm: ByteArray): String

    suspend fun ask(text: String): String

    suspend fun synthesize(text: String): ByteArray
}

/** Odtwarzanie odpowiedzi; [odtworz] wraca po końcu nagrania albo po [zatrzymaj]. */
interface Speaker {
    suspend fun play(audio: ByteArray)

    fun stop()
}

/**
 * Rozmowa głosowa asystenta systemowego z serwerem Too (trasy `/api/voice/recognize`, `/api/conversations`, `/api/voice/synthesize`):
 * nasłuch → rozpoznanie → odpowiedź asystenta → odczytanie na głos. W trybie ciągłym po odczytaniu od razu kolejny
 * nasłuch (cisza kończy rozmowę bez komunikatu); przy przerywaniu mową wypowiedź w trakcie odczytu zatrzymuje głośnik
 * i rozpoczyna nasłuch.
 */
class VoiceConversation(
    private val scope: CoroutineScope,
    private val microphone: Microphone,
    private val server: VoiceServer,
    private val speaker: Speaker,
    private val settings: () -> Assistant,
) {
    private val _phase = MutableStateFlow(Phase.READY)
    val phase: StateFlow<Phase> = _phase.asStateFlow()

    private val _command = MutableStateFlow("")
    val command: StateFlow<String> = _command.asStateFlow()

    private val _answer = MutableStateFlow("")
    val answer: StateFlow<String> = _answer.asStateFlow()

    private val _problem = MutableStateFlow<Problem?>(null)
    val problem: StateFlow<Problem?> = _problem.asStateFlow()

    /** Liczba zakończonych tur (polecenie + odpowiedź) — do testów i dziennika. */
    var turns: Int = 0
        private set

    @Volatile private var finishRequest = false
    private var work: Job? = null

    val ongoing: Boolean get() = work?.isActive == true

    /** „Mów”: zaczyna nasłuch; w trakcie nasłuchu kończy wypowiedź; w trakcie odczytu przerywa go i słucha. */
    fun speak() {
        when (_phase.value) {
            Phase.LISTENS -> finishRequest = true
            Phase.SPEAKS -> {
                speaker.stop()
                run(null)
            }
            else -> run(null)
        }
    }

    /** Wiadomość wpisana w panelu: ta sama ścieżka co po rozpoznaniu mowy. */
    fun write(text: String) {
        if (text.isBlank()) return
        run(text.trim())
    }

    /** Zatrzymuje wszystko: nasłuch, oczekiwanie i odczyt. */
    fun interrupt() {
        work?.cancel()
        work = null
        speaker.stop()
        _phase.value = Phase.READY
    }

    private fun run(text: String?) {
        work?.cancel()
        speaker.stop()
        _problem.value = null
        work = scope.launch {
            try {
                loop(text)
            } catch (e: CancellationException) {
                throw e
            } catch (e: VoiceError) {
                _problem.value = e.problem
            } finally {
                if (work == null || work === kotlin.coroutines.coroutineContext[Job]) _phase.value = Phase.READY
            }
        }
    }

    private suspend fun loop(initialText: String?) {
        var text = initialText
        var automatic = false
        while (true) {
            if (text == null) {
                if (!microphone.hasConsent()) throw VoiceError(Problem.MICROPHONE)
                finishRequest = false
                _phase.value = Phase.LISTENS
                val pcm = microphone.recordUtterance { finishRequest } ?: throw VoiceError(Problem.MICROPHONE_ERROR)
                if (pcm.size < MIN_BYTES) {
                    if (automatic) return
                    throw VoiceError(Problem.NOTHING_HEARD)
                }
                _phase.value = Phase.THINKS
                val recognized = server.recognize(pcm).trim()
                if (recognized.isEmpty()) {
                    if (automatic) return
                    throw VoiceError(Problem.NOTHING_HEARD)
                }
                text = recognized
            }
            _command.value = text
            _answer.value = ""
            _phase.value = Phase.THINKS
            val reply = server.ask(text)
            _answer.value = reply
            turns++
            text = null
            when (readAloud(reply)) {
                Readout.INTERRUPTED -> automatic = false
                Readout.READ_ALOUD -> if (settings().continuousConversation) automatic = true else return
                Readout.NO_VOICE -> return
            }
        }
    }

    private enum class Readout { READ_ALOUD, INTERRUPTED, NO_VOICE }

    /** Odczytuje odpowiedź na głos. Bez syntezy (wyłączona na serwerze, brak sieci) odpowiedź zostaje tylko na ekranie. */
    private suspend fun readAloud(text: String): Readout {
        if (text.isBlank()) return Readout.NO_VOICE
        val audio = try {
            server.synthesize(text)
        } catch (e: VoiceError) {
            if (e.problem != Problem.SPEECH_DISABLED) _problem.value = e.problem
            return Readout.NO_VOICE
        }
        _phase.value = Phase.SPEAKS
        if (!settings().speechInterruption || !microphone.hasConsent()) {
            speaker.play(audio)
            return Readout.READ_ALOUD
        }
        val speechInterrupted = coroutineScope {
            val readout = async { speaker.play(audio) }
            val speech = async { microphone.awaitSpeech() }
            val interrupted = select {
                readout.onAwait { false }
                speech.onAwait { true }
            }
            if (interrupted) {
                speaker.stop()
                readout.cancel()
            } else {
                speech.cancel()
            }
            interrupted
        }
        return if (speechInterrupted) Readout.INTERRUPTED else Readout.READ_ALOUD
    }

    companion object {
        const val FREQUENCY = 16_000

        /** Krótsze nagranie (poniżej 0,3 s) traktujemy jak brak wypowiedzi. */
        const val MIN_BYTES = FREQUENCY * 2 * 3 / 10
    }
}

/**
 * Detektor końca wypowiedzi po energii: kończy po [ciszaMs] ciszy następującej po mowie, po [czekanieMs] bez żadnej
 * mowy (wynik „nic nie powiedziano”) albo po [maksMs].
 */
class UtteranceDetector(
    private val prog: Double = 900.0,
    private val silenceMs: Long = 1_200,
    private val waitMs: Long = 6_000,
    private val maxMs: Long = 20_000,
) {
    var was: Boolean = false
        private set
    private var start = -1L
    private var silenceSince = -1L

    /** Zwraca true, gdy należy zakończyć nagrywanie. */
    fun frame(pcm: ByteArray, nowMs: Long): Boolean {
        if (start < 0) start = nowMs
        if (energy(pcm) >= prog) {
            was = true
            silenceSince = -1
        } else if (silenceSince < 0) {
            silenceSince = nowMs
        }
        if (nowMs - start >= maxMs) return true
        if (!was) return nowMs - start >= waitMs
        return silenceSince >= 0 && nowMs - silenceSince >= silenceMs
    }

    companion object {
        fun energy(pcm: ByteArray): Double {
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

/** Wykrycie początku mowy w trakcie odczytu: [ramki] kolejnych głośnych ramek powyżej [prog]. */
class InterruptionDetector(private val prog: Double = 2_500.0, private val frames: Int = 3) {
    private var subsequent = 0

    fun frame(pcm: ByteArray): Boolean {
        subsequent = if (UtteranceDetector.energy(pcm) >= prog) subsequent + 1 else 0
        return subsequent >= frames
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
