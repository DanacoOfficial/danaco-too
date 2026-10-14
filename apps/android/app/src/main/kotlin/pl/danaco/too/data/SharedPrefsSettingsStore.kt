package pl.danaco.too.data

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.SettingsStore

/** Ustawienia w SharedPreferences (bez sekretów — adres rdzenia i poziom autonomii). */
class SharedPrefsSettingsStore(
    private val prefs: SharedPreferences,
    defaultUseMockCore: Boolean,
) : SettingsStore {

    private val state = MutableStateFlow(read(defaultUseMockCore))
    override val settings: StateFlow<AppSettings> = state.asStateFlow()

    override fun update(transform: (AppSettings) -> AppSettings) {
        synchronized(this) {
            val next = transform(state.value)
            prefs.edit()
                .putString(KEY_URL, next.coreUrl)
                .putInt(KEY_AUTONOMY, next.autonomy.value)
                .putBoolean(KEY_MOCK, next.useMockCore)
                .apply()
            state.value = next
        }
    }

    private fun read(defaultUseMockCore: Boolean): AppSettings = AppSettings(
        coreUrl = prefs.getString(KEY_URL, null) ?: AppSettings.DEFAULT_CORE_URL,
        autonomy = runCatching { AutonomyLevel.fromValue(prefs.getInt(KEY_AUTONOMY, AutonomyLevel.APPROVE.value)) }
            .getOrDefault(AutonomyLevel.APPROVE),
        useMockCore = prefs.getBoolean(KEY_MOCK, defaultUseMockCore),
    )

    private companion object {
        const val KEY_URL = "core_url"
        const val KEY_AUTONOMY = "autonomy"
        const val KEY_MOCK = "use_mock_core"
    }
}

/** Ustawienia w pamięci — testy i podglądy. */
class InMemorySettingsStore(initial: AppSettings = AppSettings()) : SettingsStore {
    private val state = MutableStateFlow(initial)
    override val settings: StateFlow<AppSettings> = state.asStateFlow()

    override fun update(transform: (AppSettings) -> AppSettings) {
        state.value = transform(state.value)
    }
}
