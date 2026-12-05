// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/memory/MemoryViewModel.kt
// Responsibility:   Implements MemoryViewModel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.memory

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.MemoryKind

sealed interface MemoryUiState {
    data object Loading : MemoryUiState

    data class Error(val message: String) : MemoryUiState

    data class Ready(val entries: List<MemoryEntry>, val tab: MemoryKind) : MemoryUiState {
        val visible: List<MemoryEntry> get() = entries.filter { it.kind == tab }
    }
}

class MemoryViewModel(private val repository: CoreRepository) : ViewModel() {

    private val _state = MutableStateFlow<MemoryUiState>(MemoryUiState.Loading)
    val state: StateFlow<MemoryUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.value = MemoryUiState.Loading
        viewModelScope.launch {
            _state.value = repository.loadMemory().fold(
                onSuccess = { MemoryUiState.Ready(it, MemoryKind.SHORT) },
                onFailure = { MemoryUiState.Error(it.message ?: "Nieznany błąd") },
            )
        }
    }

    fun selectTab(kind: MemoryKind) {
        val current = _state.value
        if (current is MemoryUiState.Ready) _state.value = current.copy(tab = kind)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
