// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/decisions/DecisionsViewModel.kt
// Responsibility:   Implements DecisionsViewModel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.decisions

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.Decision
import pl.danaco.too.notify.NotifyResult
import pl.danaco.too.notify.SessionNotifier

sealed interface DecisionsUiState {
    data object Loading : DecisionsUiState

    data class Error(val message: String) : DecisionsUiState

    /** Lista wczytana; pusta oznacza brak spraw. */
    data class Ready(val items: List<Decision>) : DecisionsUiState
}

/** Jednorazowe komunikaty ekranu decyzji. */
sealed interface DecisionsMessage {
    data object Shown : DecisionsMessage

    /** Brak zgody na powiadomienia — ekran prosi o nią i ponawia dla [decision]. */
    data class NeedsPermission(val decision: Decision) : DecisionsMessage

    data object PermissionDenied : DecisionsMessage
}

class DecisionsViewModel(
    private val repository: CoreRepository,
    private val notifier: SessionNotifier,
) : ViewModel() {

    private val _state = MutableStateFlow<DecisionsUiState>(DecisionsUiState.Loading)
    val state: StateFlow<DecisionsUiState> = _state.asStateFlow()

    private val _messages = MutableSharedFlow<DecisionsMessage>(extraBufferCapacity = 8, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val messages: SharedFlow<DecisionsMessage> = _messages.asSharedFlow()

    init {
        load()
    }

    fun load() {
        _state.value = DecisionsUiState.Loading
        viewModelScope.launch {
            _state.value = repository.loadDecisions().fold(
                onSuccess = { DecisionsUiState.Ready(it) },
                onFailure = { DecisionsUiState.Error(it.message ?: "Nieznany błąd") },
            )
        }
    }

    fun showInSession(decision: Decision) {
        when (notifier.showInSession(decision)) {
            NotifyResult.SHOWN -> _messages.tryEmit(DecisionsMessage.Shown)
            NotifyResult.NO_PERMISSION -> _messages.tryEmit(DecisionsMessage.NeedsPermission(decision))
        }
    }

    fun permissionDenied() {
        _messages.tryEmit(DecisionsMessage.PermissionDenied)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
