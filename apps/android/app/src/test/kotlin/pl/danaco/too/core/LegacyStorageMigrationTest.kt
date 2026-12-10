// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/core/LegacyStorageMigrationTest.kt
// Responsibility:   Tests the migration of storage written by version 0.1.4.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LegacyStorageMigrationTest {

    private class MapStore(initial: Map<String, Any?> = emptyMap()) : MigrationStore {
        val values = initial.toMutableMap()
        override fun all(): Map<String, Any?> = values.toMap()
        override fun putAll(values: Map<String, Any?>) { this.values.putAll(values) }
        override fun clear() = values.clear()
    }

    /** Szyfrowanie próbne: przedrostek nazwy klucza i Base64; inny przedrostek przy odczycie oznacza zły klucz. */
    private class PrefixWrapper(private val name: String) : SeedWrapper {
        override fun wrap(seed: ByteArray): String = "$name:" + Base64.getEncoder().encodeToString(seed)
        override fun unwrap(wrapped: String): ByteArray {
            require(wrapped.startsWith("$name:")) { "zły klucz" }
            return Base64.getDecoder().decode(wrapped.removePrefix("$name:"))
        }
    }

    private val seed = ByteArray(32) { it.toByte() }
    private val legacy = PrefixWrapper("stary")
    private val current = PrefixWrapper("nowy")

    private class Stores(
        val legacyIdentity: MapStore = MapStore(),
        val identity: MapStore = MapStore(),
        val legacySettings: MapStore = MapStore(),
        val settings: MapStore = MapStore(),
        val legacySession: MapStore = MapStore(),
        val session: MapStore = MapStore(),
        val legacyAssistant: MapStore = MapStore(),
        val assistant: MapStore = MapStore(),
    ) {
        var keyDropped = false
    }

    private fun migrate(s: Stores, legacyWrapper: SeedWrapper = legacy): MigrationOutcome = LegacyStorageMigration(
        s.legacyIdentity, s.identity, s.legacySettings, s.settings, s.legacySession, s.session,
        legacyWrapper, current, { s.keyDropped = true }, s.legacyAssistant, s.assistant,
    ).run()

    @Test
    fun `assistant settings move with English keys and page names`() {
        val s = Stores(
            legacyAssistant = MapStore(mapOf(
                "nakladka" to true, "strona" to "PRAWA", "polozenie" to 70, "widocznosc" to 2,
                "rozmowa_ciagla" to false, "przerywanie_mowa" to true, "kreator_pokazany" to true,
            )),
        )
        assertTrue(migrate(s).assistant)
        assertEquals(
            mapOf<String, Any?>(
                "overlay" to true, "page" to "RIGHT", "location" to 70, "visibility" to 2,
                "continuous_conversation" to false, "speech_interruption" to true, "wizard_shown" to true,
            ),
            s.assistant.values,
        )
        assertTrue(s.legacyAssistant.values.isEmpty())
        // Bieżące ustawienia asystenta wygrywają z zapisem wersji 0.1.4.
        val again = Stores(legacyAssistant = MapStore(mapOf("strona" to "LEWA")), assistant = MapStore(mapOf("page" to "RIGHT")))
        assertFalse(migrate(again).assistant)
        assertEquals("RIGHT", again.assistant.values["page"])
    }

    @Test
    fun `paired device keeps its identity after the update`() {
        val s = Stores(
            legacyIdentity = MapStore(mapOf(
                "ziarno" to legacy.wrap(seed), "deviceId" to "dev-1", "nazwa" to "Pixel", "poziom" to "full",
                "adresRdzenia" to "https://too.danaco-group.pl",
            )),
        )
        val outcome = migrate(s)
        assertTrue(outcome.identity)
        assertFalse(outcome.identityLost)
        assertEquals("dev-1", s.identity.values["deviceId"])
        assertEquals("Pixel", s.identity.values["name"])
        assertEquals("full", s.identity.values["level"])
        assertEquals("https://too.danaco-group.pl", s.identity.values["coreAddress"])
        assertTrue(seed.contentEquals(current.unwrap(s.identity.values["seed"] as String)), "ziarno przeszyfrowane bieżącym kluczem")
        assertTrue(s.legacyIdentity.values.isEmpty())
        assertTrue(s.keyDropped)
    }

    @Test
    fun `undecryptable seed keeps only the core address and reports re-pairing`() {
        val s = Stores(legacyIdentity = MapStore(mapOf("ziarno" to "obcy:xx", "deviceId" to "dev-1", "adresRdzenia" to "https://x.test")))
        val outcome = migrate(s)
        assertFalse(outcome.identity)
        assertTrue(outcome.identityLost)
        assertEquals(mapOf<String, Any?>("coreAddress" to "https://x.test"), s.identity.values)
        assertTrue(s.legacyIdentity.values.isEmpty())
    }

    @Test
    fun `settings and last conversation move once and current data is never overwritten`() {
        val s = Stores(
            legacySettings = MapStore(mapOf("core_url" to "https://a.test", "quiet_hours" to true, "quiet_start" to 22)),
            legacySession = MapStore(mapOf("ostatniaRozmowa" to "conv-7")),
        )
        val outcome = migrate(s)
        assertTrue(outcome.settings)
        assertTrue(outcome.session)
        assertEquals(mapOf<String, Any?>("core_url" to "https://a.test", "quiet_hours" to true, "quiet_start" to 22), s.settings.values)
        assertEquals("conv-7", s.session.values["lastConversation"])

        // Ponowne uruchomienie po wyczyszczeniu starych plików nic nie zmienia.
        s.legacySettings.values["core_url"] = "https://b.test"
        assertFalse(migrate(s).settings)
        assertEquals("https://a.test", s.settings.values["core_url"])
    }

    @Test
    fun `existing current identity wins over legacy data`() {
        val s = Stores(
            legacyIdentity = MapStore(mapOf("ziarno" to legacy.wrap(seed), "deviceId" to "stary")),
            identity = MapStore(mapOf("seed" to current.wrap(ByteArray(32)), "deviceId" to "nowy")),
        )
        val outcome = migrate(s)
        assertFalse(outcome.identity)
        assertEquals("nowy", s.identity.values["deviceId"])
        assertTrue(s.legacyIdentity.values.isEmpty())
    }

    @Test
    fun `fresh install does nothing`() {
        val s = Stores()
        assertEquals(MigrationOutcome(identity = false, identityLost = false, settings = false, session = false), migrate(s))
        assertFalse(s.keyDropped)
        assertNull(s.identity.values["seed"])
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
