// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import pl.danaco.too.tekst.Teksty

class AsystentZasadyTest {
    @Test
    fun przyBlokadzieRozmowaDzialaAKrytyczneWymagajaOdblokowania() {
        assertFalse(PolitykaBlokady.wymagaOdblokowania(Dzialanie.ROZMOWA, zablokowany = true))
        assertFalse(PolitykaBlokady.wymagaOdblokowania(Dzialanie.PRZERWANIE, zablokowany = true))
        assertTrue(PolitykaBlokady.wymagaOdblokowania(Dzialanie.OTWARCIE_APLIKACJI, zablokowany = true))
        assertTrue(PolitykaBlokady.wymagaOdblokowania(Dzialanie.POTWIERDZENIE, zablokowany = true))
        assertTrue(PolitykaBlokady.wymagaOdblokowania(Dzialanie.USTAWIENIA, zablokowany = true))
        for (d in Dzialanie.entries) assertFalse(PolitykaBlokady.wymagaOdblokowania(d, zablokowany = false))
        assertFalse(PolitykaBlokady.pokazHistorie(zablokowany = true))
    }

    @Test
    fun polozenieUchwytuIProgGestu() {
        assertEquals(0, UkladNakladki.y(0, 2400, 200))
        assertEquals(2200, UkladNakladki.y(100, 2400, 200))
        assertEquals(1100, UkladNakladki.y(50, 2400, 200))
        assertEquals(2200, UkladNakladki.y(150, 2400, 200), "procent przycinany do 100")
        // Prawa krawędź: wysuwa przeciągnięcie w lewo; lewa — w prawo.
        assertTrue(UkladNakladki.wysuwa(Strona.PRAWA, -30f, 24f))
        assertFalse(UkladNakladki.wysuwa(Strona.PRAWA, 30f, 24f))
        assertTrue(UkladNakladki.wysuwa(Strona.LEWA, 30f, 24f))
        assertTrue(UkladNakladki.chowa(Strona.PRAWA, 60f, 48f))
        assertTrue(UkladNakladki.chowa(Strona.LEWA, -60f, 48f))
    }

    @Test
    fun ustawieniaSaPrzycinane() {
        val m = PamiecAsystenta()
        m.zmien { it.copy(polozenie = 140, widocznosc = 5) }
        assertEquals(100, m.stan.value.polozenie)
        assertEquals(Asystent.MIN_WIDOCZNOSC, m.stan.value.widocznosc)
    }

    @Test
    fun detektorWypowiedziKonczyPoCiszyAlboBezMowy() {
        val glosno = ByteArray(3200) { if (it % 2 == 1) 0x10 else 0 } // próbki 0x1000 = 4096
        val cicho = ByteArray(3200)
        val d = DetektorWypowiedzi()
        assertFalse(d.ramka(glosno, 0))
        assertFalse(d.ramka(cicho, 100))
        assertFalse(d.ramka(cicho, 1_000))
        assertTrue(d.ramka(cicho, 1_400), "1,2 s ciszy po mowie")
        assertTrue(d.byla)
        val pusty = DetektorWypowiedzi()
        assertFalse(pusty.ramka(cicho, 0))
        assertTrue(pusty.ramka(cicho, 6_000), "6 s bez mowy")
        assertFalse(pusty.byla)
        val p = DetektorPrzerwania()
        assertFalse(p.ramka(glosno))
        assertFalse(p.ramka(glosno))
        assertTrue(p.ramka(glosno))
    }

    @Test
    fun kodyBledowSerweraNaProblemy() {
        assertEquals(Problem.MOWA_WYLACZONA, SerwerToo.problemZ("E_VOICE_UNAVAILABLE"))
        assertEquals(Problem.POLACZENIE, SerwerToo.problemZ("E_OFFLINE"))
        assertEquals(Problem.BRAK_ODPOWIEDZI, SerwerToo.problemZ("E_TIMEOUT"))
        assertEquals(Problem.BRAK_PAROWANIA, SerwerToo.problemZ("E_DEVICE_REVOKED"))
    }

    /** Wszystkie klucze tekstów używane w kodzie Androida istnieją w contracts/schemas/text-pl.json (blok teksty.android). */
    @Test
    fun kluczeTekstowIstniejaWTekstPlJson() {
        val korzen = generateSequence(File("").absoluteFile) { it.parentFile }.firstOrNull { File(it, "contracts/schemas/text-pl.json").isFile }
            ?: return // budowa poza monorepo
        Teksty.ustaw(File(korzen, "contracts/schemas/text-pl.json").readText())
        val zrodla = File(korzen, "apps/android/app/src/main/kotlin").walkTopDown().filter { it.extension == "kt" }.toList()
        val wzorzec = Regex("Teksty\\.t\\(\\s*\"([a-zA-Z.]+)\"")
        val klucze = zrodla.flatMap { f -> wzorzec.findAll(f.readText()).map { it.groupValues[1] }.toList() }.toSet() +
            Problem.entries.map { it.klucz } +
            listOf("asystent.gotowy", "asystent.slucha", "asystent.mysli", "asystent.mowi", "asystent.koniecWypowiedzi", "kreator.gotowe", "kreator.dalej")
        assertTrue(klucze.size > 30, "znaleziono ${klucze.size} kluczy")
        val brak = klucze.filterNot { Teksty.ma(it) }
        assertTrue(brak.isEmpty(), "brak w text-pl.json: $brak")
        assertEquals("Krok 2\u00A0z\u00A05", Teksty.t("kreator.krok", "n" to 2, "razem" to 5))
        assertEquals("40\u00A0%", Teksty.t("ustawienia.nakladka.procent", "n" to 40))
    }

    @Test
    fun tekstyBezNazwyProducentaModelu() {
        val korzen = generateSequence(File("").absoluteFile) { it.parentFile }.firstOrNull { File(it, "contracts/schemas/text-pl.json").isFile } ?: return
        val json = File(korzen, "contracts/schemas/text-pl.json").readText()
        val android = json.substringAfter("\"android\": {")
        for (zakazane in listOf("Claude", "Anthropic", "OpenAI", "GPT", "Gemini", "Danaco Official")) {
            assertFalse(zakazane in android, "zakazana nazwa w tekstach Androida: $zakazane")
        }
    }
}
