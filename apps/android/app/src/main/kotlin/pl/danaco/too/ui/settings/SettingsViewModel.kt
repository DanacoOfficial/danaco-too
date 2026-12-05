// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/settings/SettingsViewModel.kt
// Responsibility:   Implements SettingsViewModel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.SettingsStore
import pl.danaco.too.domain.isValidCoreUrl

data class SettingsUiState(
    val saved: AppSettings,
    val urlInput: String,
    val urlInvalid: Boolean = false,
    /** Wybrano poziom 3 — działanie krytyczne wymagające potwierdzenia poza telefonem (decyzja „Uwierzytelnienie urządzeń”). */
    val criticalConfirmationNeeded: Boolean = false,
) {
    val urlDirty: Boolean get() = urlInput.trim() != saved.coreUrl
}

class SettingsViewModel(private val store: SettingsStore) : ViewModel() {

    private val _state = MutableStateFlow(
        SettingsUiState(saved = store.settings.value, urlInput = store.settings.value.coreUrl),
    )
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            store.settings.collect { saved -> _state.update { it.copy(saved = saved) } }
        }
    }

    fun onUrlChange(text: String) = _state.update { it.copy(urlInput = text, urlInvalid = false) }

    fun saveUrl() {
        val text = _state.value.urlInput.trim()
        if (!isValidCoreUrl(text)) {
            _state.update { it.copy(urlInvalid = true) }
            return
        }
        store.update { it.copy(coreUrl = text.trimEnd('/')) }
        _state.update { it.copy(urlInput = text.trimEnd('/'), urlInvalid = false) }
    }

    /**
     * Zmiana poziomu autonomii. Poziom 3 jest działaniem krytycznym (kontrakt): do czasu
     * potwierdzenia na innym urządzeniu nie jest stosowany, a ekran pokazuje wyjaśnienie.
     */
    fun selectAutonomy(level: AutonomyLevel) {
        if (level == AutonomyLevel.FULL) {
            _state.update { it.copy(criticalConfirmationNeeded = true) }
            return
        }
        store.update { it.copy(autonomy = level) }
    }

    fun dismissCriticalConfirmation() = _state.update { it.copy(criticalConfirmationNeeded = false) }

    fun setMockCore(enabled: Boolean) = store.update { it.copy(useMockCore = enabled) }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
