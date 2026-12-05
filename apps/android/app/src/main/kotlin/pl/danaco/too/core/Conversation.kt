// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/Conversation.kt
// Responsibility:   Implements Conversation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import pl.danaco.too.contract.MessageInfo

/** Rola dymka rozmowy. */
enum class Role { User, Assistant }

/** Stan dymka: wiadomość użytkownika (wysyłanie/wysłano/błąd) albo odpowiedź (strumień/koniec/przerwana/błąd). */
enum class BubbleState { Sending, Sent, Failed, Streaming, Complete, Interrupted, AnswerFailed }

data class Bubble(
    val id: String,
    val role: Role,
    val text: String,
    val state: BubbleState,
    val time: String,
    /** Kolejny oczekiwany numer fragmentu (kontrola duplikatów i kolejności). */
    val nextChunk: Long = 0,
)

data class ConversationState(
    val conversationId: String? = null,
    val bubbles: List<Bubble> = emptyList(),
) {
    val streaming: Boolean get() = bubbles.any { it.role == Role.Assistant && it.state == BubbleState.Streaming }
}

/**
 * Reduktor rozmowy — przeniesiony z klienta web (`apps/web/src/core/conversation.ts`): fragmenty odpowiedzi dopisywane do
 * dymka w toku, duplikaty pomijane po numerze fragmentu, historia z `GET /api/conversations/{id}/messages`.
 */
object ConversationReducer {
    private val timeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())

    fun shortTime(iso: String): String = runCatching { timeFormat.format(Instant.parse(iso)) }.getOrDefault("")

    fun nowTime(): String = timeFormat.format(Instant.now())

    fun addUser(state: ConversationState, id: String, text: String, time: String): ConversationState =
        state.copy(bubbles = state.bubbles + Bubble(id, Role.User, text, BubbleState.Sending, time))

    fun markSent(state: ConversationState, id: String, sent: Boolean): ConversationState =
        state.copy(bubbles = state.bubbles.map { if (it.id == id) it.copy(state = if (sent) BubbleState.Sent else BubbleState.Failed) else it })

    fun markSending(state: ConversationState, id: String): ConversationState =
        state.copy(bubbles = state.bubbles.map { if (it.id == id) it.copy(state = BubbleState.Sending) else it })

    /**
     * Ustalenie „Wysłanie w trakcie strumienia rozbija odpowiedź”: dymek odpowiedzi w toku szukany w CAŁEJ liście (indeks), nie tylko na końcu — nowy dymek użytkownika
     * może stać za trwającą odpowiedzią, więc `lastOrNull` gubił strumień i fragmenty lądowały w nowym dymku.
     */
    private fun streamingIndex(state: ConversationState): Int =
        state.bubbles.indexOfLast { it.role == Role.Assistant && it.state == BubbleState.Streaming }

    private fun List<Bubble>.replaceAt(index: Int, bubble: Bubble): List<Bubble> =
        mapIndexed { i, b -> if (i == index) bubble else b }

    fun applyChunk(state: ConversationState, conversationId: String, index: Long, text: String, time: String): ConversationState {
        if (state.conversationId != conversationId) return state
        val at = streamingIndex(state)
        if (at >= 0) {
            val current = state.bubbles[at]
            if (index < current.nextChunk) return state
            return state.copy(bubbles = state.bubbles.replaceAt(at, current.copy(text = current.text + text, nextChunk = index + 1)))
        }
        val bubble = Bubble("odp-${state.bubbles.size}-$index", Role.Assistant, text, BubbleState.Streaming, time, index + 1)
        return state.copy(bubbles = state.bubbles + bubble)
    }

    fun endAnswer(state: ConversationState, conversationId: String, reason: String, time: String): ConversationState {
        if (state.conversationId != conversationId) return state
        val target = when (reason) {
            "interrupted" -> BubbleState.Interrupted
            "failed" -> BubbleState.AnswerFailed
            else -> BubbleState.Complete
        }
        val at = streamingIndex(state)
        if (at < 0) {
            return if (target == BubbleState.AnswerFailed) {
                state.copy(bubbles = state.bubbles + Bubble("odp-${state.bubbles.size}-error", Role.Assistant, "", BubbleState.AnswerFailed, time))
            } else {
                state
            }
        }
        return state.copy(bubbles = state.bubbles.replaceAt(at, state.bubbles[at].copy(state = target)))
    }

    fun fromHistory(conversationId: String, items: List<MessageInfo>): ConversationState = ConversationState(
        conversationId = conversationId,
        bubbles = items.filter { it.role == "user" || it.role == "assistant" }.map { m ->
            val user = m.role == "user"
            Bubble(
                id = m.messageId,
                role = if (user) Role.User else Role.Assistant,
                text = m.text,
                state = when {
                    user -> BubbleState.Sent
                    m.status == "interrupted" -> BubbleState.Interrupted
                    m.status == "failed" -> BubbleState.AnswerFailed
                    else -> BubbleState.Complete
                },
                time = shortTime(m.createdAt),
            )
        },
    )
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
