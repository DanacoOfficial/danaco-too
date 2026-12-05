// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/assistant/VoiceConversationTest.kt
// Responsibility:   Implements VoiceConversationTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class VoiceConversationTest {
    private val speech = ByteArray(VoiceConversation.MIN_BYTES * 2) { 1 }

    private class FakeMicrophone(var consent: Boolean = true) : Microphone {
        val recordings = ArrayDeque<ByteArray?>()
        var listeners = 0
        var interruption: CompletableDeferred<Unit>? = null

        override fun hasConsent() = consent

        override suspend fun recordUtterance(finish: () -> Boolean): ByteArray? {
            listeners++
            return if (recordings.isEmpty()) ByteArray(0) else recordings.removeFirst()
        }

        override suspend fun awaitSpeech() {
            val p = interruption ?: awaitCancellation()
            p.await()
        }
    }

    private class FakeServer : VoiceServer {
        val recognitions = ArrayDeque<String>()
        val questions = mutableListOf<String>()
        var recognitionError: Problem? = null
        var synthesisError: Problem? = null

        override suspend fun recognize(pcm: ByteArray): String {
            recognitionError?.let { throw VoiceError(it) }
            return recognitions.removeFirstOrNull() ?: ""
        }

        override suspend fun ask(text: String): String {
            questions += text
            return "Odpowiedź na: $text"
        }

        override suspend fun synthesize(text: String): ByteArray {
            synthesisError?.let { throw VoiceError(it) }
            return byteArrayOf(9)
        }
    }

    private class FakeSpeaker(var withoutEnd: Boolean = false) : Speaker {
        var playbacks = 0
        var stops = 0

        override suspend fun play(audio: ByteArray) {
            playbacks++
            if (withoutEnd) awaitCancellation()
        }

        override fun stop() {
            stops++
        }
    }

    private fun TestScope.conversation(
        microphone: FakeMicrophone,
        server: FakeServer,
        speaker: FakeSpeaker,
        settings: Assistant = Assistant(continuousConversation = false, speechInterruption = false),
    ) = VoiceConversation(this, microphone, server, speaker) { settings }

    @Test
    fun singleTurnWithoutContinuousConversation() = runTest(StandardTestDispatcher()) {
        val m = FakeMicrophone().apply { recordings += speech }
        val s = FakeServer().apply { recognitions += "która godzina" }
        val g = FakeSpeaker()
        val r = conversation(m, s, g)
        r.speak()
        advanceUntilIdle()
        assertEquals(listOf("która godzina"), s.questions)
        assertEquals("która godzina", r.command.value)
        assertEquals("Odpowiedź na: która godzina", r.answer.value)
        assertEquals(1, g.playbacks)
        assertEquals(1, m.listeners)
        assertEquals(Phase.READY, r.phase.value)
        assertNull(r.problem.value)
    }

    @Test
    fun continuousConversationListensAfterAnswerAndSilenceEndsWithoutMessage() = runTest(StandardTestDispatcher()) {
        val m = FakeMicrophone().apply { recordings += speech; recordings += speech; recordings += ByteArray(0) }
        val s = FakeServer().apply { recognitions += "pierwsze"; recognitions += "drugie" }
        val g = FakeSpeaker()
        val r = conversation(m, s, g, Assistant(continuousConversation = true, speechInterruption = false))
        r.speak()
        advanceUntilIdle()
        assertEquals(listOf("pierwsze", "drugie"), s.questions)
        assertEquals(3, m.listeners)
        assertEquals(2, r.turns)
        assertEquals(Phase.READY, r.phase.value)
        assertNull(r.problem.value, "cisza po odpowiedzi kończy rozmowę bez błędu")
    }

    @Test
    fun speechInterruptionStopsReadoutAndListensImmediately() = runTest(StandardTestDispatcher()) {
        val m = FakeMicrophone().apply {
            recordings += speech; recordings += speech
            interruption = CompletableDeferred(Unit)
        }
        val s = FakeServer().apply { recognitions += "opowiedz długo"; recognitions += "stop, inne pytanie" }
        val g = FakeSpeaker(withoutEnd = true)
        val r = conversation(m, s, g, Assistant(continuousConversation = false, speechInterruption = true))
        r.speak()
        advanceUntilIdle()
        assertTrue(g.stops >= 2, "głośnik zatrzymany po przerwaniu")
        assertEquals(listOf("opowiedz długo", "stop, inne pytanie"), s.questions)
        assertEquals(Phase.READY, r.phase.value)
    }

    @Test
    fun missingMicrophoneConsent() = runTest(StandardTestDispatcher()) {
        val r = conversation(FakeMicrophone(consent = false), FakeServer(), FakeSpeaker())
        r.speak()
        advanceUntilIdle()
        assertEquals(Problem.MICROPHONE, r.problem.value)
        assertEquals(Phase.READY, r.phase.value)
    }

    @Test
    fun nothingSaidOnFirstListening() = runTest(StandardTestDispatcher()) {
        val r = conversation(FakeMicrophone(), FakeServer(), FakeSpeaker())
        r.speak()
        advanceUntilIdle()
        assertEquals(Problem.NOTHING_HEARD, r.problem.value)
    }

    @Test
    fun speechDisabledOnServer() = runTest(StandardTestDispatcher()) {
        val m = FakeMicrophone().apply { recordings += speech }
        val s = FakeServer().apply { recognitionError = Problem.SPEECH_DISABLED }
        val r = conversation(m, s, FakeSpeaker())
        r.speak()
        advanceUntilIdle()
        assertEquals(Problem.SPEECH_DISABLED, r.problem.value)
        assertTrue(s.questions.isEmpty())
    }

    @Test
    fun typedMessageWithoutSynthesisStaysOnScreen() = runTest(StandardTestDispatcher()) {
        val s = FakeServer().apply { synthesisError = Problem.SPEECH_DISABLED }
        val g = FakeSpeaker()
        val m = FakeMicrophone()
        val r = conversation(m, s, g, Assistant(continuousConversation = true))
        r.write("  co nowego  ")
        advanceUntilIdle()
        assertEquals(listOf("co nowego"), s.questions)
        assertEquals("Odpowiedź na: co nowego", r.answer.value)
        assertEquals(0, g.playbacks)
        assertEquals(0, m.listeners, "bez głosu rozmowa ciągła nie zaczyna nasłuchu")
        assertNull(r.problem.value)
    }

    @Test
    fun interruptStopsReadout() = runTest(StandardTestDispatcher()) {
        val m = FakeMicrophone().apply { recordings += speech }
        val s = FakeServer().apply { recognitions += "długa odpowiedź" }
        val g = FakeSpeaker(withoutEnd = true)
        val r = conversation(m, s, g)
        r.speak()
        advanceUntilIdle()
        assertEquals(Phase.SPEAKS, r.phase.value)
        r.interrupt()
        advanceUntilIdle()
        assertEquals(Phase.READY, r.phase.value)
        assertTrue(g.stops >= 1)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
