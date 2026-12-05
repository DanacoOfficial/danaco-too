// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/data/SharedPrefsSettingsStore.kt
// Responsibility:   Implements SharedPrefsSettingsStore.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.data

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.SettingsStore

/** Ustawienia w SharedPreferences (bez sekretów — adres rdzenia, poziom autonomii, cisza, zgody). */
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
                .putBoolean(KEY_KEEP, next.keepConnected)
                .putBoolean(KEY_GATEWAY, next.smsGatewayEnabled)
                .putStringSet(KEY_CONSENT, next.smsConsentCategories)
                .putBoolean(KEY_DND, next.doNotDisturb)
                .putBoolean(KEY_QUIET, next.quietHoursEnabled)
                .putInt(KEY_QSTART, next.quietStartMinutes)
                .putInt(KEY_QEND, next.quietEndMinutes)
                .putBoolean(KEY_URGENT, next.urgentPassesQuiet)
                .putLong(KEY_QUICK, next.quickQuietUntilEpochMs)
                .putInt(KEY_REMIND, next.missedCallReminderMinutes)
                .putBoolean(KEY_SPEAK, next.speakReminders)
                .apply()
            state.value = next
        }
    }

    private fun read(defaultUseMockCore: Boolean): AppSettings {
        val d = AppSettings()
        return AppSettings(
            coreUrl = prefs.getString(KEY_URL, null) ?: AppSettings.DEFAULT_CORE_URL,
            autonomy = runCatching { AutonomyLevel.fromValue(prefs.getInt(KEY_AUTONOMY, AutonomyLevel.APPROVE.value)) }
                .getOrDefault(AutonomyLevel.APPROVE),
            useMockCore = prefs.getBoolean(KEY_MOCK, defaultUseMockCore),
            keepConnected = prefs.getBoolean(KEY_KEEP, d.keepConnected),
            smsGatewayEnabled = prefs.getBoolean(KEY_GATEWAY, d.smsGatewayEnabled),
            smsConsentCategories = prefs.getStringSet(KEY_CONSENT, emptySet()).orEmpty().toSet(),
            doNotDisturb = prefs.getBoolean(KEY_DND, d.doNotDisturb),
            quietHoursEnabled = prefs.getBoolean(KEY_QUIET, d.quietHoursEnabled),
            quietStartMinutes = prefs.getInt(KEY_QSTART, d.quietStartMinutes),
            quietEndMinutes = prefs.getInt(KEY_QEND, d.quietEndMinutes),
            urgentPassesQuiet = prefs.getBoolean(KEY_URGENT, d.urgentPassesQuiet),
            quickQuietUntilEpochMs = prefs.getLong(KEY_QUICK, 0),
            missedCallReminderMinutes = prefs.getInt(KEY_REMIND, d.missedCallReminderMinutes),
            speakReminders = prefs.getBoolean(KEY_SPEAK, d.speakReminders),
        )
    }

    private companion object {
        const val KEY_URL = "core_url"
        const val KEY_AUTONOMY = "autonomy"
        const val KEY_MOCK = "use_mock_core"
        const val KEY_KEEP = "keep_connected"
        const val KEY_GATEWAY = "sms_gateway"
        const val KEY_CONSENT = "sms_consent"
        const val KEY_DND = "dnd"
        const val KEY_QUIET = "quiet_hours"
        const val KEY_QSTART = "quiet_start"
        const val KEY_QEND = "quiet_end"
        const val KEY_URGENT = "urgent_passes"
        const val KEY_QUICK = "quick_quiet_until"
        const val KEY_REMIND = "missed_reminder_min"
        const val KEY_SPEAK = "speak_reminders"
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
