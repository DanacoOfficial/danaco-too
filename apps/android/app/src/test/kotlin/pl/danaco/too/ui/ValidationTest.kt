// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pl.danaco.too.ui.too.Ruch
import pl.danaco.too.ui.too.Walidacja

/** Spacje niełamliwe (typografia) zamienione na zwykłe — porównanie treści zdań. */
private fun bezNbsp(s: String?): String? = s?.replace('\u00A0', ' ')

class WalidacjaTest {
    @Test
    fun kodParowania() {
        assertNull(Walidacja.kodParowania("k7m2-qx9pd4"))
        assertEquals(Walidacja.Teksty.KOD_PAROWANIA, Walidacja.kodParowania("K7M2"))
        assertEquals(Walidacja.Teksty.KOD_PAROWANIA_ZNAKI, Walidacja.kodParowania("K7M2-QX9PD!"))
        assertEquals(Walidacja.Teksty.WYMAGANE, Walidacja.kodParowania(""))
        assertEquals("K7M2QX9PD4", Walidacja.czystyKod("k7m2 qx9-pd4"))
    }

    @Test
    fun nazwaIAdres() {
        assertEquals(Walidacja.Teksty.TYLKO_SPACJE, Walidacja.nazwaUrzadzenia("   "))
        assertEquals(bezNbsp("Wpisz co najmniej 2 znaki."), bezNbsp(Walidacja.nazwaUrzadzenia("A")))
        assertEquals(bezNbsp("Wpisz najwyżej 60 znaków (teraz: 61)."), bezNbsp(Walidacja.nazwaUrzadzenia("x".repeat(61))))
        assertNull(Walidacja.adresSerwera("https://too.danaco-group.pl"))
        assertNull(Walidacja.adresSerwera("http://10.0.2.2:18481"))
        assertEquals(Walidacja.Teksty.ADRES_SERWERA, Walidacja.adresSerwera("http://too.danaco-group.pl"))
        assertEquals(listOf("kod", "adres"), Walidacja.formularzParowania("ABC", "Telefon", "ftp://x").keys.toList())
    }

    @Test
    fun formyLiczebnika() {
        assertEquals("znak", Walidacja.forma(1, Walidacja.Teksty.ZNAKI))
        assertEquals("znaki", Walidacja.forma(22, Walidacja.Teksty.ZNAKI))
        assertEquals("znaków", Walidacja.forma(12, Walidacja.Teksty.ZNAKI))
    }

    @Test
    fun ruchOgraniczonyDajeZero() {
        assertEquals(0, Ruch.czas(240, ograniczony = true))
        assertEquals(240, Ruch.czas(240, ograniczony = false))
    }

    /** Komunikaty Androida są tymi samymi zdaniami co `contracts/schemas/text-pl.json` (spacje niełamliwe pominięte). */
    @Test
    fun komunikatyZgodneZTekstPlJson() {
        val plik = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "contracts/schemas/text-pl.json") }.firstOrNull { it.isFile }
        if (plik == null) return // budowa poza monorepo
        val json = bezNbsp(plik.readText())
        for (zdanie in listOf(
            Walidacja.Teksty.WYMAGANE, Walidacja.Teksty.TYLKO_SPACJE, Walidacja.Teksty.ZA_KROTKIE, Walidacja.Teksty.ZA_DLUGIE,
            Walidacja.Teksty.KOD_PAROWANIA, Walidacja.Teksty.KOD_PAROWANIA_ZNAKI, Walidacja.Teksty.ADRES_SERWERA,
            Walidacja.Teksty.PODSUMOWANIE, Walidacja.Teksty.PODSUMOWANIE_JEDNO,
        )) assertTrue("\"${bezNbsp(zdanie)}\"" in json!!, "brak w text-pl.json: $zdanie")
    }
}
