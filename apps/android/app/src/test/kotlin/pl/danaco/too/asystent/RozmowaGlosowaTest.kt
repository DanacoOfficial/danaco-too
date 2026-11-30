// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class RozmowaGlosowaTest {
    private val mowa = ByteArray(RozmowaGlosowa.MIN_BAJTOW * 2) { 1 }

    private class FakeMikrofon(var zgoda: Boolean = true) : Mikrofon {
        val nagrania = ArrayDeque<ByteArray?>()
        var nasluchy = 0
        var przerwanie: CompletableDeferred<Unit>? = null

        override fun maZgode() = zgoda

        override suspend fun nagrajWypowiedz(zakoncz: () -> Boolean): ByteArray? {
            nasluchy++
            return if (nagrania.isEmpty()) ByteArray(0) else nagrania.removeFirst()
        }

        override suspend fun czekajNaMowe() {
            val p = przerwanie ?: awaitCancellation()
            p.await()
        }
    }

    private class FakeSerwer : SerwerGlosu {
        val rozpoznania = ArrayDeque<String>()
        val pytania = mutableListOf<String>()
        var bladRozpoznania: Problem? = null
        var bladSyntezy: Problem? = null

        override suspend fun rozpoznaj(pcm: ByteArray): String {
            bladRozpoznania?.let { throw BladGlosu(it) }
            return rozpoznania.removeFirstOrNull() ?: ""
        }

        override suspend fun zapytaj(tekst: String): String {
            pytania += tekst
            return "Odpowiedź na: $tekst"
        }

        override suspend fun syntezuj(tekst: String): ByteArray {
            bladSyntezy?.let { throw BladGlosu(it) }
            return byteArrayOf(9)
        }
    }

    private class FakeGlosnik(var bezKonca: Boolean = false) : Glosnik {
        var odtworzenia = 0
        var zatrzymania = 0

        override suspend fun odtworz(audio: ByteArray) {
            odtworzenia++
            if (bezKonca) awaitCancellation()
        }

        override fun zatrzymaj() {
            zatrzymania++
        }
    }

    private fun TestScope.rozmowa(
        mikrofon: FakeMikrofon,
        serwer: FakeSerwer,
        glosnik: FakeGlosnik,
        ustawienia: Asystent = Asystent(rozmowaCiagla = false, przerywanieMowa = false),
    ) = RozmowaGlosowa(this, mikrofon, serwer, glosnik) { ustawienia }

    @Test
    fun jednaTuraBezRozmowyCiaglej() = runTest(StandardTestDispatcher()) {
        val m = FakeMikrofon().apply { nagrania += mowa }
        val s = FakeSerwer().apply { rozpoznania += "która godzina" }
        val g = FakeGlosnik()
        val r = rozmowa(m, s, g)
        r.mow()
        advanceUntilIdle()
        assertEquals(listOf("która godzina"), s.pytania)
        assertEquals("która godzina", r.polecenie.value)
        assertEquals("Odpowiedź na: która godzina", r.odpowiedz.value)
        assertEquals(1, g.odtworzenia)
        assertEquals(1, m.nasluchy)
        assertEquals(Faza.GOTOWY, r.faza.value)
        assertNull(r.problem.value)
    }

    @Test
    fun rozmowaCiaglaSluchaPoOdpowiedziACiszaKonczyBezKomunikatu() = runTest(StandardTestDispatcher()) {
        val m = FakeMikrofon().apply { nagrania += mowa; nagrania += mowa; nagrania += ByteArray(0) }
        val s = FakeSerwer().apply { rozpoznania += "pierwsze"; rozpoznania += "drugie" }
        val g = FakeGlosnik()
        val r = rozmowa(m, s, g, Asystent(rozmowaCiagla = true, przerywanieMowa = false))
        r.mow()
        advanceUntilIdle()
        assertEquals(listOf("pierwsze", "drugie"), s.pytania)
        assertEquals(3, m.nasluchy)
        assertEquals(2, r.tury)
        assertEquals(Faza.GOTOWY, r.faza.value)
        assertNull(r.problem.value, "cisza po odpowiedzi kończy rozmowę bez błędu")
    }

    @Test
    fun przerwanieMowaZatrzymujeOdczytIOdRazuSlucha() = runTest(StandardTestDispatcher()) {
        val m = FakeMikrofon().apply {
            nagrania += mowa; nagrania += mowa
            przerwanie = CompletableDeferred(Unit)
        }
        val s = FakeSerwer().apply { rozpoznania += "opowiedz długo"; rozpoznania += "stop, inne pytanie" }
        val g = FakeGlosnik(bezKonca = true)
        val r = rozmowa(m, s, g, Asystent(rozmowaCiagla = false, przerywanieMowa = true))
        r.mow()
        advanceUntilIdle()
        assertTrue(g.zatrzymania >= 2, "głośnik zatrzymany po przerwaniu")
        assertEquals(listOf("opowiedz długo", "stop, inne pytanie"), s.pytania)
        assertEquals(Faza.GOTOWY, r.faza.value)
    }

    @Test
    fun brakZgodyNaMikrofon() = runTest(StandardTestDispatcher()) {
        val r = rozmowa(FakeMikrofon(zgoda = false), FakeSerwer(), FakeGlosnik())
        r.mow()
        advanceUntilIdle()
        assertEquals(Problem.MIKROFON, r.problem.value)
        assertEquals(Faza.GOTOWY, r.faza.value)
    }

    @Test
    fun nicNiePowiedzianoPrzyPierwszymNasluchu() = runTest(StandardTestDispatcher()) {
        val r = rozmowa(FakeMikrofon(), FakeSerwer(), FakeGlosnik())
        r.mow()
        advanceUntilIdle()
        assertEquals(Problem.NIE_USLYSZANO, r.problem.value)
    }

    @Test
    fun mowaWylaczonaNaSerwerze() = runTest(StandardTestDispatcher()) {
        val m = FakeMikrofon().apply { nagrania += mowa }
        val s = FakeSerwer().apply { bladRozpoznania = Problem.MOWA_WYLACZONA }
        val r = rozmowa(m, s, FakeGlosnik())
        r.mow()
        advanceUntilIdle()
        assertEquals(Problem.MOWA_WYLACZONA, r.problem.value)
        assertTrue(s.pytania.isEmpty())
    }

    @Test
    fun wiadomoscWpisanaBezSyntezyZostajeNaEkranie() = runTest(StandardTestDispatcher()) {
        val s = FakeSerwer().apply { bladSyntezy = Problem.MOWA_WYLACZONA }
        val g = FakeGlosnik()
        val m = FakeMikrofon()
        val r = rozmowa(m, s, g, Asystent(rozmowaCiagla = true))
        r.napisz("  co nowego  ")
        advanceUntilIdle()
        assertEquals(listOf("co nowego"), s.pytania)
        assertEquals("Odpowiedź na: co nowego", r.odpowiedz.value)
        assertEquals(0, g.odtworzenia)
        assertEquals(0, m.nasluchy, "bez głosu rozmowa ciągła nie zaczyna nasłuchu")
        assertNull(r.problem.value)
    }

    @Test
    fun przerwijZatrzymujeOdczyt() = runTest(StandardTestDispatcher()) {
        val m = FakeMikrofon().apply { nagrania += mowa }
        val s = FakeSerwer().apply { rozpoznania += "długa odpowiedź" }
        val g = FakeGlosnik(bezKonca = true)
        val r = rozmowa(m, s, g)
        r.mow()
        advanceUntilIdle()
        assertEquals(Faza.MOWI, r.faza.value)
        r.przerwij()
        advanceUntilIdle()
        assertEquals(Faza.GOTOWY, r.faza.value)
        assertTrue(g.zatrzymania >= 1)
    }
}
