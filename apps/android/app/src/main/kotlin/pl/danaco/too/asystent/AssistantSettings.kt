// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.assistant

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Strona ekranu, przy której stoi uchwyt nakładki. */
enum class Page { LEFT, RIGHT }

/** Ustawienia asystenta systemowego i nakładki krawędzi (bez sekretów). */
data class Assistant(
    /** Uchwyt nakładki przy krawędzi ekranu (wymaga zgody „Wyświetlanie nad innymi aplikacjami”). */
    val overlay: Boolean = false,
    val page: Page = Page.RIGHT,
    /** Położenie uchwytu w pionie: 0 — góra ekranu, 100 — dół. */
    val location: Int = 40,
    /** Widoczność uchwytu w procentach (30–100). */
    val visibility: Int = 80,
    /** Po odpowiedzi głosowej Too od razu słucha dalej. */
    val continuousConversation: Boolean = true,
    /** Wypowiedź w trakcie odpowiedzi przerywa odczytywanie. */
    val speechInterruption: Boolean = true,
    /** Kreator „Too jako asystent” został pokazany po sparowaniu. */
    val wizardShown: Boolean = false,
) {
    fun corrected(): Assistant = copy(location = location.coerceIn(0, 100), visibility = visibility.coerceIn(MIN_VISIBILITY, 100))

    companion object {
        const val MIN_VISIBILITY = 30
    }
}

interface AssistantStore {
    val state: StateFlow<Assistant>

    fun change(change: (Assistant) -> Assistant)
}

class AssistantMemory(start: Assistant = Assistant()) : AssistantStore {
    private val _state = MutableStateFlow(start)
    override val state: StateFlow<Assistant> = _state.asStateFlow()

    override fun change(change: (Assistant) -> Assistant) {
        _state.value = change(_state.value).corrected()
    }
}

class AssistantPrefs(private val prefs: SharedPreferences) : AssistantStore {
    private val _state = MutableStateFlow(read())
    override val state: StateFlow<Assistant> = _state.asStateFlow()

    override fun change(change: (Assistant) -> Assistant) {
        synchronized(this) {
            val n = change(_state.value).corrected()
            prefs.edit()
                .putBoolean("nakladka", n.overlay)
                .putString("strona", n.page.name)
                .putInt("polozenie", n.location)
                .putInt("widocznosc", n.visibility)
                .putBoolean("rozmowa_ciagla", n.continuousConversation)
                .putBoolean("przerywanie_mowa", n.speechInterruption)
                .putBoolean("kreator_pokazany", n.wizardShown)
                .apply()
            _state.value = n
        }
    }

    private fun read(): Assistant {
        val d = Assistant()
        return Assistant(
            overlay = prefs.getBoolean("nakladka", d.overlay),
            page = runCatching { Page.valueOf(prefs.getString("strona", null) ?: d.page.name) }.getOrDefault(d.page),
            location = prefs.getInt("polozenie", d.location),
            visibility = prefs.getInt("widocznosc", d.visibility),
            continuousConversation = prefs.getBoolean("rozmowa_ciagla", d.continuousConversation),
            speechInterruption = prefs.getBoolean("przerywanie_mowa", d.speechInterruption),
            wizardShown = prefs.getBoolean("kreator_pokazany", d.wizardShown),
        ).corrected()
    }
}
