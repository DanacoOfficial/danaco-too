// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/core/CoreLayerTest.kt
// Responsibility:   Implements CoreLayerTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Test

class CoreLayerTest {
    private fun hex(s: String) = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }

    @Test
    fun ed25519MatchesRfc8032Vector1() {
        val key = Ed25519Key(hex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))
        assertEquals(
            "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
            java.util.Base64.getDecoder().decode(key.publicKeyBase64).hex(),
        )
        assertEquals(
            "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
            key.sign(ByteArray(0)).hex(),
        )
    }

    @Test
    fun requestTextHasSevenLinesLikeCore() {
        val text = Signing.requestText("post", "/api/conversations?limit=5", "{}".toByteArray(), 1700000000, "abcdefghijklmnop", "dev-1")
        val lines = text.split("\n")
        assertEquals(7, lines.size)
        assertEquals("DANACO-TOO-V1", lines[0])
        assertEquals("POST", lines[1])
        assertEquals("/api/conversations?limit=5", lines[2])
        assertEquals("44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a", lines[3])
        assertEquals("DANACO-TOO-WS-V1\nn1\ndev-1", Signing.challengeText("n1", "dev-1"))
    }

    @Test
    fun canonicalJsonSortsKeysAndKeepsPolishLetters() {
        val obj = Json.parseToJsonElement("""{"name":"żółw","kind":"server_sudo","secret":{"port":22,"b":true,"a":"x\ny"}}""") as JsonObject
        assertEquals("""{"kind":"server_sudo","name":"żółw","secret":{"a":"x\ny","b":true,"port":22}}""", Signing.canonicalJson(obj))
    }

    @Test
    fun nonceFitsCorePattern() {
        repeat(20) { assertTrue(Regex("^[A-Za-z0-9_-]{16,64}$").matches(Signing.nonce())) }
    }

    @Test
    fun reducerStreamsChunksSkipsDuplicatesAndEnds() {
        var s = ConversationState(conversationId = "r1")
        s = ConversationReducer.addUser(s, "u1", "Cześć", "10:00")
        s = ConversationReducer.markSent(s, "u1", true)
        s = ConversationReducer.applyChunk(s, "r1", 0, "Dzień ", "10:00")
        s = ConversationReducer.applyChunk(s, "r1", 1, "dobry", "10:00")
        s = ConversationReducer.applyChunk(s, "r1", 1, "dobry", "10:00")
        s = ConversationReducer.applyChunk(s, "other", 2, "X", "10:00")
        assertTrue(s.streaming)
        s = ConversationReducer.endAnswer(s, "r1", "complete", "10:01")
        assertEquals(listOf(BubbleState.Sent, BubbleState.Complete), s.bubbles.map { it.state })
        assertEquals("Dzień dobry", s.bubbles.last().text)
    }

    @Test
    fun reducerFailedWithoutChunksAddsErrorBubble() {
        val s = ConversationReducer.endAnswer(ConversationState(conversationId = "r1"), "r1", "failed", "10:00")
        assertEquals(BubbleState.AnswerFailed, s.bubbles.single().state)
    }

    @Test
    fun sseParserReadsFramesAndSkipsComments() {
        val p = SseParser()
        val lines = listOf(": heartbeat", "", "id: 7", "event: chat.chunk", "data: {\"a\":1}", "")
        val frames = lines.flatMap { p.feed(it) }
        assertEquals(1, frames.size)
        assertEquals("7", frames[0].id)
        assertEquals("chat.chunk", frames[0].event)
        assertEquals("{\"a\":1}", frames[0].data)
    }

    @Test
    fun backoffGrowsToThirtySeconds() {
        assertEquals(listOf(1000L, 2000L, 4000L, 8000L, 16000L, 30000L, 30000L), (0..6).map { EventChannel.backoffMs(it) })
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
