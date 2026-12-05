// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/test/kotlin/pl/danaco/too/client/EnvelopeCodecTest.kt
// Responsibility:   Implements EnvelopeCodecTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import java.time.Instant
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.contract.EnvelopeStatus
import kotlin.test.Test
import kotlin.test.assertIs

class EnvelopeCodecTest {

    private val chunkJson = """
        {"type":"chat.chunk","id":"3b9c1d0e-0000-4000-8000-000000000001","sessionId":"s1",
         "payload":{"conversationId":"r1","index":2,"text":"dobry, "},
         "status":"ok","timestamp":"2026-10-14T10:00:00.123Z","field_future":true}
    """.trimIndent()

    @Test
    fun parsesValidEnvelopeIgnoringUnknownFields() {
        val envelope = EnvelopeCodec.parse(chunkJson).getOrThrow()
        assertEquals("chat.chunk", envelope.type)
        assertEquals("s1", envelope.sessionId)
        assertEquals(EnvelopeStatus.OK, envelope.status)
    }

    @Test
    fun unpacksAnswerFragment() {
        val event = EnvelopeCodec.toEvent(EnvelopeCodec.parse(chunkJson).getOrThrow())
        val chunk = assertIs<CoreEvent.Chunk>(event)
        assertEquals("r1", chunk.conversationId)
        assertEquals(2L, chunk.index)
        assertEquals("dobry, ", chunk.text)
    }

    @Test
    fun unpacksAnswerEnd() {
        val text = """{"type":"chat.end","id":"e2","sessionId":"s1",
            "payload":{"conversationId":"r1","reason":"interrupted","chunks":3},
            "status":"ok","timestamp":"2026-10-14T10:00:01Z"}"""
        val end = assertIs<CoreEvent.End>(EnvelopeCodec.toEvent(EnvelopeCodec.parse(text).getOrThrow()))
        assertEquals(ChatEndReason.INTERRUPTED, end.reason)
        assertEquals(3L, end.chunks)
    }

    @Test
    fun errorEnvelopeGivesFailureEvent() {
        val text = """{"type":"error","id":"e3","sessionId":"s1",
            "payload":{"code":"E_RATE_LIMITED","message":"Zbyt wiele żądań."},
            "status":"error","timestamp":"2026-10-14T10:00:02Z"}"""
        val failure = assertIs<CoreEvent.Failure>(EnvelopeCodec.toEvent(EnvelopeCodec.parse(text).getOrThrow()))
        assertEquals("E_RATE_LIMITED", failure.code)
    }

    @Test
    fun unknownTypeIsNotAnError() {
        val text = """{"type":"memory.changed","id":"e4","sessionId":"s1","payload":{},"status":"ok","timestamp":"2026-10-14T10:00:03Z"}"""
        val event = EnvelopeCodec.toEvent(EnvelopeCodec.parse(text).getOrThrow())
        assertEquals(CoreEvent.Unknown("e4", "memory.changed"), event)
    }

    @Test
    fun corruptedPayloadGivesFailureInsteadOfException() {
        val text = """{"type":"chat.chunk","id":"e5","sessionId":"s1","payload":{"x":1},"status":"ok","timestamp":"2026-10-14T10:00:04Z"}"""
        assertIs<CoreEvent.Failure>(EnvelopeCodec.toEvent(EnvelopeCodec.parse(text).getOrThrow()))
    }

    @Test
    fun rejectsInvalidJsonAndMissingFields() {
        assertTrue(EnvelopeCodec.parse("to nie jest json").isFailure)
        assertTrue(EnvelopeCodec.parse("""{"type":"chat.chunk"}""").isFailure)
        assertTrue(
            EnvelopeCodec.parse(
                """{"type":"","id":"x","sessionId":"s","payload":{},"status":"ok","timestamp":"2026-10-14T10:00:04Z"}""",
            ).isFailure,
        )
    }

    @Test
    fun rejectsUnknownStatus() {
        val text = """{"type":"chat.chunk","id":"e6","sessionId":"s1","payload":{},"status":"dziwny","timestamp":"2026-10-14T10:00:04Z"}"""
        assertTrue(EnvelopeCodec.parse(text).isFailure)
    }

    @Test
    fun buildsMessageEnvelopeAndReadsItBack() {
        val sent = EnvelopeCodec.chatMessage("s1", "r1", "Cześć", id = "m1", now = Instant.parse("2026-10-14T10:00:00Z"))
        val text = EnvelopeCodec.encode(sent)
        assertTrue(text.contains("\"type\":\"chat.message\""))
        assertTrue(text.contains("\"timestamp\":\"2026-10-14T10:00:00Z\""))
        val back = EnvelopeCodec.parse(text).getOrThrow()
        assertEquals(sent, back)
        assertEquals(JsonPrimitive("Cześć"), (back.payload as kotlinx.serialization.json.JsonObject)["text"])
    }

    @Test
    fun buildWithArbitraryPayload() {
        val envelope = EnvelopeCodec.envelope("chat.message", "s1", buildJsonObject { put("a", 1) })
        assertTrue(envelope.id.isNotBlank())
        assertEquals(EnvelopeStatus.OK, envelope.status)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
