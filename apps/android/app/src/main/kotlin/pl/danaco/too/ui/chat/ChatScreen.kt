// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/chat/ChatScreen.kt
// Responsibility:   Implements ChatScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pl.danaco.too.R
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.data.SampleData
import pl.danaco.too.designtokens.TooRadius
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.device.VoiceInput
import pl.danaco.too.device.VoiceResult
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.ui.EmptyState
import pl.danaco.too.ui.ErrorState
import pl.danaco.too.ui.LoadingState
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooThemeAccess

/** Połączenie ekranu rozmowy z modelem widoku, głosem i paskiem komunikatów. */
@Composable
fun ChatRoute(
    state: ChatUiState,
    viewModel: ChatViewModel,
    voice: VoiceInput,
    snackbar: SnackbarHostState,
    onOpenCar: (() -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    val unavailableText = stringResource(R.string.chat_voice_unavailable)
    val deniedText = stringResource(R.string.chat_voice_denied)
    var listening by remember { mutableStateOf(false) }
    val currentInput by rememberUpdatedState(state.input)

    fun listen() {
        scope.launch {
            listening = true
            val result = try {
                voice.listenOnce()
            } finally {
                listening = false
            }
            when (result) {
                is VoiceResult.Transcript -> viewModel.onInputChange((currentInput + " " + result.text).trim())
                VoiceResult.Unavailable -> snackbar.showSnackbar(unavailableText)
                is VoiceResult.Failed -> snackbar.showSnackbar(result.reason)
            }
        }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) listen() else scope.launch { snackbar.showSnackbar(deniedText) }
    }
    ChatScreen(
        state = state,
        onInputChange = viewModel::onInputChange,
        onSend = viewModel::send,
        onRetrySend = viewModel::retry,
        onRetryLoad = viewModel::loadHistory,
        onDismissProblem = viewModel::dismissProblem,
        onMic = {
            when {
                !voice.isAvailable -> scope.launch { snackbar.showSnackbar(unavailableText) }
                listening -> voice.finish()
                !voice.hasPermission() -> permission.launch(Manifest.permission.RECORD_AUDIO)
                else -> listen()
            }
        },
        onOpenCar = onOpenCar,
    )
}

/** Ekran rozmowy bez zależności od modelu widoku (podglądy i testy interfejsu). */
@Composable
fun ChatScreen(
    state: ChatUiState,
    onInputChange: (String) -> Unit,
    onSend: () -> Unit,
    onRetrySend: (String) -> Unit,
    onRetryLoad: () -> Unit,
    onDismissProblem: () -> Unit,
    onMic: () -> Unit,
    modifier: Modifier = Modifier,
    onOpenCar: (() -> Unit)? = null,
) {
    Column(modifier.fillMaxSize().testTag("screen_conversation")) {
        ConnectionBar(state.connection, state.pending)
        if (onOpenCar != null) {
            TextButton(
                onClick = onOpenCar,
                modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).padding(horizontal = TooSpacing.space2).testTag("button_car_mode"),
            ) { Text(stringResource(R.string.chat_car_mode)) }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (val phase = state.phase) {
                ChatPhase.Loading -> LoadingState(stringResource(R.string.chat_loading), Modifier.testTag("state_loading"))
                is ChatPhase.Error -> ErrorState(
                    title = stringResource(R.string.chat_error_title),
                    detail = phase.message,
                    retryLabel = stringResource(R.string.chat_retry_load),
                    onRetry = onRetryLoad,
                    modifier = Modifier.testTag("state_error"),
                )
                ChatPhase.Ready -> if (state.isEmpty) {
                    EmptyState(
                        stringResource(R.string.chat_empty_title),
                        stringResource(R.string.chat_empty_hint),
                        Modifier.testTag("state_empty"),
                    )
                } else {
                    MessageList(state.messages, onRetrySend)
                }
            }
        }
        state.problem?.let { ProblemBanner(it.message, onDismissProblem) }
        MessageInput(state.input, state.canSend, onInputChange, onSend, onMic)
    }
}

@Composable
private fun ConnectionBar(connection: ConnectionState, pending: Int) {
    val colors = TooThemeAccess.colors
    val (background, text) = when (connection) {
        ConnectionState.Connected -> colors.okBackground to stringResource(R.string.link_connected)
        ConnectionState.Connecting -> colors.surface2 to stringResource(R.string.link_connecting)
        is ConnectionState.Reconnecting ->
            colors.warningBackground to stringResource(R.string.link_reconnecting, (connection.delayMs + 999) / 1000, connection.attempt)
        ConnectionState.Disconnected -> colors.surface2 to stringResource(R.string.link_disconnected)
    }
    val full = if (pending > 0) "$text · ${stringResource(R.string.link_pending, pending)}" else text
    Surface(
        color = background,
        modifier = Modifier
            .fillMaxWidth()
            .testTag("bar_connection_state")
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Text(
            full,
            style = MaterialTheme.typography.labelMedium,
            color = colors.text,
            modifier = Modifier.padding(horizontal = TooSpacing.space4, vertical = TooSpacing.space2),
        )
    }
}

@Composable
private fun MessageList(messages: List<ChatMessage>, onRetrySend: (String) -> Unit) {
    val listState = rememberLazyListState()
    val lastLength = messages.lastOrNull()?.text?.length
    LaunchedEffect(messages.size, lastLength) {
        if (messages.isNotEmpty()) listState.scrollToItem(messages.lastIndex)
    }
    val description = stringResource(R.string.chat_messages_list)
    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .testTag("list_messages")
            .semantics { contentDescription = description },
        contentPadding = androidx.compose.foundation.layout.PaddingValues(TooSpacing.space4),
        verticalArrangement = Arrangement.spacedBy(TooSpacing.space3),
    ) {
        items(messages, key = { it.id }) { message -> MessageBubble(message, onRetrySend) }
    }
}

@Composable
private fun MessageBubble(message: ChatMessage, onRetrySend: (String) -> Unit) {
    val colors = TooThemeAccess.colors
    val mine = message.role == MessageRole.USER
    val author = stringResource(if (mine) R.string.chat_author_user else R.string.chat_author_assistant)
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = if (mine) Alignment.End else Alignment.Start,
    ) {
        Text(author, style = MaterialTheme.typography.labelMedium, color = colors.text3)
        Surface(
            shape = RoundedCornerShape(TooRadius.lg),
            color = if (mine) colors.accentBackground else colors.surface,
            border = if (mine) null else BorderStroke(1.dp, colors.line),
            modifier = Modifier.widthIn(max = 340.dp).testTag("message"),
        ) {
            Text(
                message.text,
                style = MaterialTheme.typography.bodyLarge,
                color = colors.text,
                modifier = Modifier.padding(horizontal = TooSpacing.space4, vertical = TooSpacing.space3),
            )
        }
        MessageStatusLine(message, onRetrySend)
    }
}

@Composable
private fun MessageStatusLine(message: ChatMessage, onRetrySend: (String) -> Unit) {
    val colors = TooThemeAccess.colors
    val label = when (message.status) {
        MessageStatus.SENDING -> stringResource(R.string.chat_status_sending)
        MessageStatus.QUEUED -> stringResource(R.string.chat_status_queued)
        MessageStatus.STREAMING -> stringResource(R.string.chat_status_streaming)
        MessageStatus.INTERRUPTED -> stringResource(R.string.chat_status_interrupted)
        MessageStatus.FAILED ->
            stringResource(if (message.role == MessageRole.USER) R.string.chat_status_failed else R.string.chat_status_answer_failed)
        MessageStatus.SENT, MessageStatus.COMPLETE -> null
    } ?: return
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = if (message.status == MessageStatus.FAILED) colors.error else colors.text3,
        )
        if (message.status == MessageStatus.FAILED && message.role == MessageRole.USER) {
            TextButton(
                onClick = { onRetrySend(message.id) },
                modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin),
            ) { Text(stringResource(R.string.chat_retry_send)) }
        }
    }
}

@Composable
private fun ProblemBanner(message: String, onDismiss: () -> Unit) {
    val colors = TooThemeAccess.colors
    Surface(color = colors.errorBackground, modifier = Modifier.fillMaxWidth().testTag("message_error")) {
        Row(Modifier.padding(start = TooSpacing.space4), verticalAlignment = Alignment.CenterVertically) {
            Text(
                message,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.text,
                modifier = Modifier.weight(1f).padding(vertical = TooSpacing.space2),
            )
            TextButton(onClick = onDismiss, modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin)) {
                Text(stringResource(R.string.chat_problem_dismiss))
            }
        }
    }
}

@Composable
private fun MessageInput(
    input: String,
    canSend: Boolean,
    onInputChange: (String) -> Unit,
    onSend: () -> Unit,
    onMic: () -> Unit,
) {
    Surface(color = MaterialTheme.colorScheme.surface, tonalElevation = 2.dp) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = TooSpacing.space2, vertical = TooSpacing.space2),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(TooSpacing.space1),
        ) {
            OutlinedTextField(
                value = input,
                onValueChange = onInputChange,
                modifier = Modifier.weight(1f).testTag("field_message"),
                placeholder = { Text(stringResource(R.string.chat_input_hint)) },
                maxLines = 5,
                shape = RoundedCornerShape(TooRadius.lg),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            IconButton(
                onClick = onMic,
                modifier = Modifier.size(TooSize.touchMin).testTag("button_microphone"),
            ) {
                Icon(painterResource(R.drawable.ic_mic), contentDescription = stringResource(R.string.chat_mic))
            }
            IconButton(
                onClick = onSend,
                enabled = canSend,
                modifier = Modifier.size(TooSize.touchMin).testTag("button_send"),
                colors = IconButtonDefaults.filledIconButtonColors(),
            ) {
                Icon(painterResource(R.drawable.ic_send), contentDescription = stringResource(R.string.chat_send))
            }
        }
    }
}

// ---- Podglądy (atrapa danych z SampleData) ----

@Preview(name = "Rozmowa — light", showBackground = true)
@Composable
private fun PreviewChatLight() = TooTheme(darkTheme = false) {
    ChatScreen(previewState(), {}, {}, {}, {}, {}, {})
}

@Preview(name = "Rozmowa — dark", showBackground = true, backgroundColor = 0xFF0E1524)
@Composable
private fun PreviewChatDark() = TooTheme(darkTheme = true) {
    ChatScreen(previewState(), {}, {}, {}, {}, {}, {})
}

@Preview(name = "Rozmowa — empty", showBackground = true)
@Composable
private fun PreviewChatEmpty() = TooTheme(darkTheme = false) {
    ChatScreen(ChatUiState(phase = ChatPhase.Ready, connection = ConnectionState.Connected), {}, {}, {}, {}, {}, {})
}

@Preview(name = "Rozmowa — błąd", showBackground = true)
@Composable
private fun PreviewChatError() = TooTheme(darkTheme = false) {
    ChatScreen(
        ChatUiState(phase = ChatPhase.Error("Brak odpowiedzi rdzenia."), connection = ConnectionState.Reconnecting(2, 4000)),
        {}, {}, {}, {}, {}, {},
    )
}

private fun previewState() = ChatUiState(
    phase = ChatPhase.Ready,
    messages = SampleData.history + ChatMessage("p3", MessageRole.USER, "Zleć agentowi sprawdzenie, czemu rośnie.", MessageStatus.QUEUED),
    connection = ConnectionState.Reconnecting(1, 2000),
    pending = 1,
    input = "",
)

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
