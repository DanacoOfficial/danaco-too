// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/voice/VoiceControllerTest.kt
// Responsibility:   Implements VoiceControllerTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.voice

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import pl.danaco.too.client.AudioEncoding
import pl.danaco.too.client.DeviceCodec
import pl.danaco.too.client.DeviceEvents
import pl.danaco.too.client.VoiceTranscript
import pl.danaco.too.client.VoiceTtsChunk
import pl.danaco.too.client.VoiceTtsEnd
import pl.danaco.too.contract.Envelope

class VoiceControllerTest {
    private class RecordingSink : PcmSink {
        val writes = mutableListOf<Pair<ByteArray, Int>>()
        var stops = 0

        override fun write(pcm: ByteArray, sampleRate: Int) {
            writes += pcm to sampleRate
        }

        override fun stop() {
            stops++
        }
    }

    private val sent = mutableListOf<Envelope>()
    private val sink = RecordingSink()
    private var counter = 0
    private val controller = VoiceController("s", { sent += it }, sink, { "u${++counter}" })

    private fun tts(utterance: String, seq: Long, data: ByteArray = byteArrayOf(1, 0, 2, 0)) =
        VoiceTtsChunk(utterance, seq, 16_000, AudioEncoding.PCM_S16LE, DeviceCodec.base64(data))

    @Test
    fun `utterance streams start audio and end in order`() {
        val id = controller.beginUtterance(speakReply = true)
        controller.audio(byteArrayOf(1, 2))
        controller.audio(byteArrayOf(3, 4))
        controller.endUtterance()
        assertEquals(
            listOf(DeviceEvents.VOICE_START, DeviceEvents.VOICE_AUDIO, DeviceEvents.VOICE_AUDIO, DeviceEvents.VOICE_END),
            sent.map { it.type },
        )
        assertEquals("u1", id)
        assertEquals(VoicePhase.THINKING, controller.phase.value)
    }

    @Test
    fun `audio outside listening is ignored`() {
        controller.audio(byteArrayOf(1, 2))
        controller.beginUtterance()
        controller.endUtterance()
        controller.audio(byteArrayOf(1, 2))
        assertEquals(listOf(DeviceEvents.VOICE_START, DeviceEvents.VOICE_END), sent.map { it.type })
    }

    @Test
    fun `tts chunks are played and the phase follows speaking then idle`() {
        controller.beginUtterance(speakReply = true)
        controller.endUtterance()
        controller.onTtsChunk(tts("u1", 0, byteArrayOf(9, 0)))
        assertEquals(VoicePhase.SPEAKING, controller.phase.value)
        assertContentEquals(byteArrayOf(9, 0), sink.writes.single().first)
        assertEquals(16_000, sink.writes.single().second)
        controller.onTtsEnd(VoiceTtsEnd("u1"))
        assertEquals(VoicePhase.IDLE, controller.phase.value)
    }

    @Test
    fun `interrupt stops playback at once and tells the core`() {
        controller.beginUtterance(speakReply = true)
        controller.endUtterance()
        controller.onTtsChunk(tts("u1", 0))
        sent.clear()
        controller.interruptSpeech()
        assertEquals(1, sink.stops)
        assertEquals(VoicePhase.IDLE, controller.phase.value)
        assertEquals(listOf(DeviceEvents.VOICE_INTERRUPT), sent.map { it.type })
    }

    @Test
    fun `late tts chunks after an interrupt are dropped`() {
        controller.beginUtterance(speakReply = true)
        controller.endUtterance()
        controller.onTtsChunk(tts("u1", 0))
        controller.interruptSpeech()
        val before = sink.writes.size
        controller.onTtsChunk(tts("u1", 1))
        assertEquals(before, sink.writes.size)
    }

    @Test
    fun `speaking over the assistant interrupts it before the new utterance`() {
        controller.beginUtterance(speakReply = true)
        controller.endUtterance()
        controller.onTtsChunk(tts("u1", 0))
        sent.clear()
        controller.beginUtterance()
        assertEquals(listOf(DeviceEvents.VOICE_INTERRUPT, DeviceEvents.VOICE_START), sent.map { it.type })
        assertEquals(1, sink.stops)
        assertEquals(VoicePhase.LISTENING, controller.phase.value)
    }

    @Test
    fun `cancelled utterance returns to idle and invalid base64 is ignored`() {
        controller.beginUtterance()
        controller.cancelUtterance()
        assertEquals(VoicePhase.IDLE, controller.phase.value)
        controller.beginUtterance()
        controller.endUtterance()
        controller.onTtsChunk(VoiceTtsChunk("u2", 0, 16_000, AudioEncoding.PCM_S16LE, "!!!"))
        assertTrue(sink.writes.isEmpty())
        assertEquals(VoicePhase.THINKING, controller.phase.value)
    }

    @Test
    fun `final transcript is remembered`() {
        controller.onTranscript(VoiceTranscript("u1", "częściowo", false))
        assertEquals("", controller.lastTranscript.value)
        controller.onTranscript(VoiceTranscript("u1", "Co z kopią?", true))
        assertEquals("Co z kopią?", controller.lastTranscript.value)
    }

    @Test
    fun `energy vad ends the utterance after silence following speech`() {
        val vad = EnergyVad(threshold = 500.0, silenceMs = 1_000, maxMs = 20_000)
        val loud = ByteArray(3200) { if (it % 2 == 0) 0x00 else 0x20 }
        val quiet = ByteArray(3200)
        assertFalse(vad.onFrame(quiet, 0))
        assertFalse(vad.onFrame(quiet, 900), "cisza bez mowy nie kończy wypowiedzi")
        assertFalse(vad.onFrame(loud, 1_000))
        assertFalse(vad.onFrame(quiet, 1_100))
        assertFalse(vad.onFrame(quiet, 2_000))
        assertTrue(vad.onFrame(quiet, 2_200))
    }

    @Test
    fun `energy vad stops at the time limit`() {
        val vad = EnergyVad(maxMs = 5_000)
        assertFalse(vad.onFrame(ByteArray(3200), 0))
        assertTrue(vad.onFrame(ByteArray(3200), 5_000))
        assertTrue(EnergyVad.rms(ByteArray(0)) == 0.0)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
