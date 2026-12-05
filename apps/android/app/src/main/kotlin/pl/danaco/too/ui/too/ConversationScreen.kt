// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/ConversationScreen.kt
// Responsibility:   Implements ConversationScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AssistChip
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import pl.danaco.too.R
import pl.danaco.too.core.Bubble
import pl.danaco.too.core.BubbleState
import pl.danaco.too.core.LinkState
import pl.danaco.too.core.Role
import pl.danaco.too.core.TooSession
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTokens

private val SUGGESTIONS = listOf("Co mam dziś w kalendarzu?", "Pokaż pracujących agentów", "Zapamiętaj, że…")

/** Rozmowa (makieta too-02): wątek, odpowiedź strumieniowana przez WebSocket/SSE, pole wiadomości, podpowiedzi. */
@Composable
fun ConversationScreen(session: TooSession, focusInput: Boolean, onHistory: () -> Unit) {
    val c = LocalTooColors.current
    val state by session.conversation.collectAsStateWithLifecycle()
    val recent by session.recent.collectAsStateWithLifecycle()
    val link by session.link.collectAsStateWithLifecycle()
    var input by rememberSaveable { mutableStateOf("") }
    val list = rememberLazyListState()
    val focus = remember { FocusRequester() }
    val title = recent.firstOrNull { it.conversationId == state.conversationId }?.title
        ?: if (state.conversationId != null) "Rozmowa" else "Nowa rozmowa"

    LaunchedEffect(state.bubbles.size, state.bubbles.lastOrNull()?.text?.length) {
        if (state.bubbles.isNotEmpty()) list.animateScrollToItem(state.bubbles.size - 1)
    }
    LaunchedEffect(focusInput) { if (focusInput) runCatching { focus.requestFocus() } }

    fun send(text: String) {
        if (text.isBlank()) return
        input = ""
        session.submit(text)
    }

    Column(Modifier.fillMaxSize().background(c.background)) {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleLarge, color = c.text, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, softWrap = false, modifier = Modifier.testTag("title_conversation"))
                Text(
                    if (state.bubbles.isEmpty()) "Napisz pierwszą wiadomość" else messageCount(state.bubbles.size),
                    color = c.text3,
                    fontSize = 12.sp,
                )
            }
            LinkBadge(link)
            IconButton(onClick = onHistory, modifier = Modifier.testTag("button_history")) {
                Icon(painterResource(R.drawable.ic_chat), contentDescription = "Historia rozmów", tint = c.text2)
            }
            IconButton(onClick = { session.newConversation() }, modifier = Modifier.testTag("button_new_conversation")) {
                Text("+", fontSize = 26.sp, color = c.accent, modifier = Modifier.semantics { contentDescription = "Nowa rozmowa" })
            }
        }
        if (link is LinkState.Offline) {
            ErrorBox(
                "Brak połączenia z serwerem",
                "Wiadomości zostaną wysłane po przywróceniu połączenia.",
                Modifier.padding(horizontal = 16.dp),
            )
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (state.bubbles.isEmpty()) {
                Column(Modifier.align(Alignment.Center).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(painterResource(R.drawable.ic_chat), null, tint = c.accent, modifier = Modifier.size(40.dp))
                    Spacer(Modifier.size(12.dp))
                    Text("Zacznij rozmowę", style = MaterialTheme.typography.titleLarge, color = c.text)
                    Text(
                        "Asystent odpowiada na bieżąco — tekst pojawia się w trakcie pisania.",
                        color = c.text2,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            LazyColumn(
                state = list,
                modifier = Modifier.fillMaxSize().testTag("list_messages"),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(state.bubbles, key = { it.id }) { bubble ->
                    BubbleView(bubble) { session.submitRetry(bubble.id) }
                }
            }
        }
        if (state.bubbles.isEmpty()) {
            LazyRow(contentPadding = PaddingValues(horizontal = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(SUGGESTIONS) { s -> AssistChip(onClick = { input = s }, label = { Text(s) }) }
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(12.dp)
                .background(c.surface, RoundedCornerShape(TooTokens.Radius.xxl))
                .border(1.dp, c.line, RoundedCornerShape(TooTokens.Radius.xxl))
                .padding(start = 6.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                placeholder = { Text("Napisz wiadomość…") },
                modifier = Modifier.weight(1f).focusRequester(focus).testTag("field_message"),
                maxLines = 5,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { send(input) }),
                colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
                    unfocusedBorderColor = androidx.compose.ui.graphics.Color.Transparent,
                    focusedBorderColor = androidx.compose.ui.graphics.Color.Transparent,
                ),
            )
            FilledIconButton(
                onClick = { send(input) },
                enabled = input.isNotBlank(),
                modifier = Modifier.size(46.dp).testTag("button_send"),
            ) {
                Icon(painterResource(R.drawable.ic_send), contentDescription = "Wyślij")
            }
        }
    }
}

@Composable
private fun BubbleView(bubble: Bubble, onRetry: () -> Unit) {
    val c = LocalTooColors.current
    val user = bubble.role == Role.User
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (user) Arrangement.End else Arrangement.Start) {
        if (!user) {
            Box(
                Modifier.size(28.dp).background(Brush.linearGradient(TooTokens.aurora), CircleShape),
                contentAlignment = Alignment.Center,
            ) { Text("T", color = c.onAccent, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
            Spacer(Modifier.width(8.dp))
        }
        Column(
            Modifier
                .widthIn(max = 310.dp)
                .background(
                    if (user) c.bubbleUser else c.surface,
                    RoundedCornerShape(
                        topStart = 18.dp, topEnd = 18.dp,
                        bottomStart = if (user) 18.dp else 4.dp, bottomEnd = if (user) 4.dp else 18.dp,
                    ),
                )
                .then(if (user) Modifier else Modifier.border(1.dp, c.line, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 4.dp, bottomEnd = 18.dp)))
                .padding(horizontal = 14.dp, vertical = 10.dp)
                .testTag(if (user) "bubble_user" else "bubble_answer"),
        ) {
            val text = when {
                bubble.text.isNotEmpty() -> bubble.text + if (bubble.state == BubbleState.Streaming) " ▍" else ""
                bubble.state == BubbleState.AnswerFailed -> ""
                else -> "…"
            }
            if (text.isNotEmpty()) {
                SelectionContainer {
                    Text(text, color = if (user) c.onBubbleUser else c.text, style = MaterialTheme.typography.bodyLarge)
                }
            }
            val meta = when (bubble.state) {
                BubbleState.Sending -> "wysyłanie…"
                BubbleState.Failed -> "Nie wysłano."
                BubbleState.Streaming -> "pisze…"
                BubbleState.Interrupted -> "${bubble.time} · Odpowiedź przerwana."
                BubbleState.AnswerFailed -> "Odpowiedź przerwał błąd. Wyślij wiadomość ponownie."
                else -> bubble.time
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    meta,
                    color = when {
                        bubble.state == BubbleState.AnswerFailed || bubble.state == BubbleState.Failed -> c.error
                        user -> c.onBubbleUser.copy(alpha = 0.75f)
                        else -> c.text3
                    },
                    fontSize = 11.sp,
                )
                if (bubble.state == BubbleState.Failed) {
                    TextButton(onClick = onRetry, modifier = Modifier.testTag("button_retry")) { Text("Wyślij ponownie", color = c.onBubbleUser) }
                }
            }
        }
    }
}

/** „1 wiadomość”, „2 wiadomości”, „5 wiadomości” — formy z contracts/schemas/text-pl.json (rozmowa.licznik). */
internal fun messageCount(n: Int): String {
    val form = when {
        n == 1 -> "wiadomość"
        n % 10 in 2..4 && n % 100 !in 12..14 -> "wiadomości"
        else -> "wiadomości"
    }
    return "$n $form"
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
