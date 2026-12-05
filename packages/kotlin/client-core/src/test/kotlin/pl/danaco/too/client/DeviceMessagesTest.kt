// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/test/kotlin/pl/danaco/too/client/DeviceMessagesTest.kt
// Responsibility:   Implements DeviceMessagesTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import pl.danaco.too.contract.EnvelopeStatus

class DeviceMessagesTest {
    @Test
    fun `voice audio carries base64 pcm and sequence`() {
        val pcm = byteArrayOf(1, 2, 3, 4)
        val envelope = DeviceCodec.voiceAudio("s1", "u1", 7, pcm)
        assertEquals(DeviceEvents.VOICE_AUDIO, envelope.type)
        assertEquals(EnvelopeStatus.OK, envelope.status)
        val payload = envelope.payload.jsonObject
        assertEquals("7", payload["seq"]!!.jsonPrimitive.content)
        assertContentEquals(pcm, DeviceCodec.fromBase64(payload["data"]!!.jsonPrimitive.content))
    }

    @Test
    fun `voice start declares pcm encoding and reply mode`() {
        val envelope = DeviceCodec.voiceStart("s", VoiceStart("u", 16_000, AudioEncoding.PCM_S16LE, speakReply = true))
        val payload = envelope.payload.jsonObject
        assertEquals("pcm_s16le", payload["encoding"]!!.jsonPrimitive.content)
        assertEquals("true", payload["speakReply"]!!.jsonPrimitive.content)
        assertEquals("pl", payload["language"]!!.jsonPrimitive.content)
    }

    @Test
    fun `incoming sms send command is decoded from a typed event`() {
        val text = """{"type":"sms.send","id":"e1","sessionId":"s","status":"ok","timestamp":"2026-10-14T10:00:00Z",
            "payload":{"commandId":"c1","to":"+48500100200","body":"Będę za 10 minut.","category":"personal","level":2}}"""
        val envelope = EnvelopeCodec.parse(text).getOrThrow()
        val event = EnvelopeCodec.toEvent(envelope)
        val typed = assertIs<CoreEvent.Typed>(event)
        val command = assertIs<DeviceCommand.SendSms>(DeviceCodec.decode(typed).getOrThrow())
        assertEquals("c1", command.value.commandId)
        assertEquals(2, command.value.level)
        assertEquals("personal", command.value.category)
    }

    @Test
    fun `transcript uses the final field name on the wire`() {
        val text = """{"type":"voice.transcript","id":"e2","sessionId":"s","status":"ok","timestamp":"2026-10-14T10:00:00Z",
            "payload":{"utteranceId":"u","text":"cześć","final":true}}"""
        val typed = assertIs<CoreEvent.Typed>(EnvelopeCodec.toEvent(EnvelopeCodec.parse(text).getOrThrow()))
        val command = assertIs<DeviceCommand.Transcript>(DeviceCodec.decode(typed).getOrThrow())
        assertTrue(command.value.isFinal)
        assertEquals("cześć", command.value.text)
    }

    @Test
    fun `unknown type stays unknown and malformed payload fails softly`() {
        val unknown = EnvelopeCodec.parse("""{"type":"memory.changed","id":"e3","sessionId":"s","status":"ok","timestamp":"t","payload":{}}""").getOrThrow()
        assertIs<CoreEvent.Unknown>(EnvelopeCodec.toEvent(unknown))
        val bad = CoreEvent.Typed("e4", DeviceEvents.SMS_SEND, kotlinx.serialization.json.JsonObject(emptyMap()))
        assertTrue(DeviceCodec.decode(bad).isFailure)
    }

    @Test
    fun `missed call keeps its id as envelope id for idempotence`() {
        val envelope = DeviceCodec.callMissed("s", CallMissed("call-1", "+48221234567", null, "2026-10-14T09:12:00Z", 2))
        assertEquals("call-1", envelope.id)
        assertEquals("2", envelope.payload.jsonObject["attempts"]!!.jsonPrimitive.content)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
