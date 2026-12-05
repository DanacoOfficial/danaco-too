// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/chat/ChatViewModel.kt
// Responsibility:   Implements ChatViewModel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.chat

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.MessageStatus

class ChatViewModel(
    private val repository: CoreRepository,
    private val conversationId: String = DEFAULT_CONVERSATION,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) : ViewModel() {

    private val _state = MutableStateFlow(ChatUiState())
    val state: StateFlow<ChatUiState> = _state.asStateFlow()

    init {
        // Subskrypcje zdarzeń przed wczytaniem historii, żeby nie zgubić pierwszych fragmentów.
        viewModelScope.launch { repository.events.collect { e -> _state.update { ChatReducer.event(it, e, conversationId) } } }
        viewModelScope.launch { repository.connection.collect { c -> _state.update { ChatReducer.connection(it, c) } } }
        viewModelScope.launch { repository.pending.collect { p -> _state.update { ChatReducer.pending(it, p) } } }
        loadHistory()
    }

    fun loadHistory() {
        _state.update { ChatReducer.loading(it) }
        viewModelScope.launch {
            val result = repository.loadHistory(conversationId)
            _state.update { ChatReducer.historyLoaded(it, result) }
        }
    }

    fun onInputChange(text: String) = _state.update { ChatReducer.inputChanged(it, text) }

    fun send() {
        val current = _state.value
        if (!current.canSend) return
        val text = current.input.trim()
        val id = newId()
        _state.update { ChatReducer.userSent(it, id, text) }
        dispatch(id, text)
    }

    /** Ponawia wysyłkę wiadomości, która nie została przyjęta. */
    fun retry(messageId: String) {
        val message = _state.value.messages.firstOrNull { it.id == messageId && it.status == MessageStatus.FAILED } ?: return
        _state.update { ChatReducer.retrying(it, messageId) }
        dispatch(messageId, message.text)
    }

    fun dismissProblem() = _state.update { ChatReducer.dismissProblem(it) }

    private fun dispatch(id: String, text: String) {
        viewModelScope.launch {
            val result = repository.sendMessage(conversationId, id, text)
            _state.update { ChatReducer.sendResult(it, id, result) }
        }
    }

    companion object {
        const val DEFAULT_CONVERSATION: String = "main"
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
