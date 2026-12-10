// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/LegacyStorageMigration.kt
// Responsibility:   Moves device identity and settings stored by version 0.1.4 to the current storage names.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import android.content.SharedPreferences
import java.security.KeyStore

/** Magazyn par klucz–wartość używany przez migrację; w aplikacji opakowuje SharedPreferences, w testach mapę. */
interface MigrationStore {
    fun all(): Map<String, Any?>

    fun putAll(values: Map<String, Any?>)

    fun clear()
}

/** Opakowanie SharedPreferences; zapis jest synchroniczny (commit), bo migracja poprzedza pierwszy odczyt tożsamości. */
class PrefsMigrationStore(private val prefs: SharedPreferences) : MigrationStore {
    override fun all(): Map<String, Any?> = prefs.all

    override fun putAll(values: Map<String, Any?>) {
        val editor = prefs.edit()
        for ((key, value) in values) {
            when (value) {
                is String -> editor.putString(key, value)
                is Boolean -> editor.putBoolean(key, value)
                is Int -> editor.putInt(key, value)
                is Long -> editor.putLong(key, value)
                is Float -> editor.putFloat(key, value)
                is Set<*> -> editor.putStringSet(key, value.filterIsInstance<String>().toSet())
            }
        }
        editor.commit()
    }

    override fun clear() {
        prefs.edit().clear().commit()
    }
}

/** Magazyn bez wpisów; zastępuje magazyn, którego migracja nie obejmuje. */
object EmptyMigrationStore : MigrationStore {
    override fun all(): Map<String, Any?> = emptyMap()

    override fun putAll(values: Map<String, Any?>) = Unit

    override fun clear() = Unit
}

/** Wynik migracji: co przeniesiono z zapisu wersji 0.1.4. */
data class MigrationOutcome(
    val identity: Boolean,
    val identityLost: Boolean,
    val settings: Boolean,
    val session: Boolean,
    val assistant: Boolean = false,
)

/**
 * Wersja 0.1.4 zapisywała tożsamość, ustawienia i sesję pod polskimi nazwami plików i kluczy, a ziarno klucza
 * urządzenia szyfrowała kluczem Keystore o aliasie [LEGACY_SEED_ALIAS]. Migracja przenosi te dane do bieżących nazw,
 * przeszyfrowuje ziarno bieżącym kluczem i usuwa stare wpisy, dzięki czemu po aktualizacji urządzenie pozostaje
 * sparowane. Gdy starego ziarna nie da się odszyfrować, przenoszony jest tylko adres rdzenia, a urządzenie paruje się
 * ponownie. Migracja jest idempotentna: dane bieżące nigdy nie są nadpisywane.
 */
class LegacyStorageMigration(
    private val legacyIdentity: MigrationStore,
    private val identity: MigrationStore,
    private val legacySettings: MigrationStore,
    private val settings: MigrationStore,
    private val legacySession: MigrationStore,
    private val session: MigrationStore,
    private val legacyWrapper: SeedWrapper,
    private val wrapper: SeedWrapper,
    private val dropLegacyKey: () -> Unit,
    private val legacyAssistant: MigrationStore = EmptyMigrationStore,
    private val assistant: MigrationStore = EmptyMigrationStore,
) {
    fun run(): MigrationOutcome {
        var identityMoved = false
        var identityLost = false
        val oldIdentity = legacyIdentity.all()
        if (oldIdentity.isNotEmpty()) {
            val oldSeed = oldIdentity[LEGACY_SEED] as? String
            if (identity.all()[SEED] == null && oldSeed != null) {
                val seed = runCatching { legacyWrapper.unwrap(oldSeed) }.getOrNull()
                if (seed != null) {
                    val moved = IDENTITY_KEYS.mapNotNull { (old, new) -> oldIdentity[old]?.let { new to it } }.toMap()
                    identity.putAll(moved + (SEED to wrapper.wrap(seed)))
                    seed.fill(0)
                    identityMoved = true
                } else {
                    (oldIdentity[LEGACY_CORE_ADDRESS] as? String)?.let { identity.putAll(mapOf(CORE_ADDRESS to it)) }
                    identityLost = oldIdentity[LEGACY_DEVICE_ID] != null
                }
            }
            legacyIdentity.clear()
            runCatching(dropLegacyKey)
        }

        var settingsMoved = false
        val oldSettings = legacySettings.all()
        if (oldSettings.isNotEmpty()) {
            if (settings.all().isEmpty()) {
                settings.putAll(oldSettings)
                settingsMoved = true
            }
            legacySettings.clear()
        }

        var sessionMoved = false
        val oldSession = legacySession.all()
        if (oldSession.isNotEmpty()) {
            val conversation = oldSession[LEGACY_CONVERSATION]
            if (conversation != null && session.all()[CONVERSATION] == null) {
                session.putAll(mapOf(CONVERSATION to conversation))
                sessionMoved = true
            }
            legacySession.clear()
        }
        var assistantMoved = false
        val oldAssistant = legacyAssistant.all()
        if (oldAssistant.isNotEmpty()) {
            if (assistant.all().isEmpty()) {
                val moved = ASSISTANT_KEYS.mapNotNull { (old, new) -> oldAssistant[old]?.let { new to it } }.toMap()
                val page = (moved["page"] as? String)?.let { LEGACY_PAGES[it] ?: it }
                assistant.putAll(if (page != null) moved + ("page" to page) else moved)
                assistantMoved = true
            }
            legacyAssistant.clear()
        }
        return MigrationOutcome(identityMoved, identityLost, settingsMoved, sessionMoved, assistantMoved)
    }

    companion object {
        /** Alias klucza Keystore, którym wersja 0.1.4 szyfrowała ziarno klucza urządzenia. */
        const val LEGACY_SEED_ALIAS = "danaco-too-ziarno-urzadzenia"

        /** Nazwy plików SharedPreferences wersji 0.1.4 (tożsamość, ustawienia, sesja, widżet). */
        const val LEGACY_IDENTITY_FILE = "tozsamosc"
        const val LEGACY_SETTINGS_FILE = "ustawienia"
        const val LEGACY_SESSION_FILE = "sesja"
        const val LEGACY_WIDGET_FILE = "widzet"
        const val LEGACY_ASSISTANT_FILE = "asystent"

        private const val LEGACY_SEED = "ziarno"
        private const val LEGACY_DEVICE_ID = "deviceId"
        private const val LEGACY_CORE_ADDRESS = "adresRdzenia"
        private const val LEGACY_CONVERSATION = "ostatniaRozmowa"
        private const val SEED = "seed"
        private const val CORE_ADDRESS = "coreAddress"
        private const val CONVERSATION = "lastConversation"
        private val IDENTITY_KEYS = mapOf("deviceId" to "deviceId", "nazwa" to "name", "poziom" to "level", LEGACY_CORE_ADDRESS to CORE_ADDRESS)
        private val ASSISTANT_KEYS = mapOf(
            "nakladka" to "overlay",
            "strona" to "page",
            "polozenie" to "location",
            "widocznosc" to "visibility",
            "rozmowa_ciagla" to "continuous_conversation",
            "przerywanie_mowa" to "speech_interruption",
            "kreator_pokazany" to "wizard_shown",
        )
        private val LEGACY_PAGES = mapOf("LEWA" to "LEFT", "PRAWA" to "RIGHT")

        /** Usuwa stary klucz Keystore; brak wpisu nie jest błędem. */
        fun deleteLegacyKeystoreEntry() {
            KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(LEGACY_SEED_ALIAS)
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
