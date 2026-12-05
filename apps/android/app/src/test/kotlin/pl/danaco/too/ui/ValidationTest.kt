// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/ui/ValidationTest.kt
// Responsibility:   Implements ValidationTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pl.danaco.too.ui.too.Motion
import pl.danaco.too.ui.too.Validation

/** Spacje niełamliwe (typografia) zamienione na zwykłe — porównanie treści zdań. */
private fun withoutNbsp(s: String?): String? = s?.replace('\u00A0', ' ')

class ValidationTest {
    @Test
    fun pairingCode() {
        assertNull(Validation.pairingCode("k7m2-qx9pd4"))
        assertEquals(Validation.Texts.PAIRING_CODE, Validation.pairingCode("K7M2"))
        assertEquals(Validation.Texts.PAIRING_CODE_CHARS, Validation.pairingCode("K7M2-QX9PD!"))
        assertEquals(Validation.Texts.REQUIRED, Validation.pairingCode(""))
        assertEquals("K7M2QX9PD4", Validation.cleanCode("k7m2 qx9-pd4"))
    }

    @Test
    fun nameAndAddress() {
        assertEquals(Validation.Texts.ONLY_SPACES, Validation.deviceName("   "))
        assertEquals(withoutNbsp("Wpisz co najmniej 2 znaki."), withoutNbsp(Validation.deviceName("A")))
        assertEquals(withoutNbsp("Wpisz najwyżej 60 znaków (teraz: 61)."), withoutNbsp(Validation.deviceName("x".repeat(61))))
        assertNull(Validation.serverAddress("https://too.danaco-group.pl"))
        assertNull(Validation.serverAddress("http://10.0.2.2:18481"))
        assertEquals(Validation.Texts.SERVER_ADDRESS, Validation.serverAddress("http://too.danaco-group.pl"))
        assertEquals(listOf("code", "address"), Validation.pairingForm("ABC", "Telefon", "ftp://x").keys.toList())
    }

    @Test
    fun numeralForms() {
        assertEquals("znak", Validation.form(1, Validation.Texts.CHARS))
        assertEquals("znaki", Validation.form(22, Validation.Texts.CHARS))
        assertEquals("znaków", Validation.form(12, Validation.Texts.CHARS))
    }

    @Test
    fun reducedMotionGivesZero() {
        assertEquals(0, Motion.time(240, reduced = true))
        assertEquals(240, Motion.time(240, reduced = false))
    }

    /** Komunikaty Androida są tymi samymi zdaniami co `contracts/schemas/text-pl.json` (spacje niełamliwe pominięte). */
    @Test
    fun messagesMatchTextPlJson() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "contracts/schemas/text-pl.json") }.firstOrNull { it.isFile }
        if (file == null) return // budowa poza monorepo
        val json = withoutNbsp(file.readText())
        for (sentence in listOf(
            Validation.Texts.REQUIRED, Validation.Texts.ONLY_SPACES, Validation.Texts.TOO_SHORT, Validation.Texts.TOO_LONG,
            Validation.Texts.PAIRING_CODE, Validation.Texts.PAIRING_CODE_CHARS, Validation.Texts.SERVER_ADDRESS,
            Validation.Texts.SUMMARY, Validation.Texts.SUMMARY_SINGLE,
        )) assertTrue("\"${withoutNbsp(sentence)}\"" in json!!, "brak w text-pl.json: $sentence")
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
