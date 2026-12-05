// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select

/** Faza rozmowy głosowej asystenta. */
enum class Faza { GOTOWY, SLUCHA, MYSLI, MOWI }

/** Problem do pokazania w panelu (klucz tekstu z `teksty.android.asystent`). */
enum class Problem(val klucz: String) {
    MIKROFON("asystent.brakMikrofonu"),
    BLAD_MIKROFONU("asystent.bladMikrofonu"),
    MOWA_WYLACZONA("asystent.mowaWylaczona"),
    POLACZENIE("asystent.bladPolaczenia"),
    NIE_USLYSZANO("asystent.nieUslyszano"),
    BRAK_ODPOWIEDZI("asystent.brakOdpowiedzi"),
    BRAK_PAROWANIA("asystent.brakParowania"),
}

/** Błąd usług głosu i rozmowy przetłumaczony na [Problem]. */
class BladGlosu(val problem: Problem, przyczyna: Throwable? = null) : Exception(problem.name, przyczyna)

/** Mikrofon: PCM 16-bit, mono, [CZESTOTLIWOSC] Hz. */
interface Mikrofon {
    fun maZgode(): Boolean

    /**
     * Nagrywa jedną wypowiedź: kończy po ciszy następującej po mowie, po [zakoncz] albo po limicie. Zwraca pustą tablicę,
     * gdy nikt nic nie powiedział; `null`, gdy mikrofonu nie udało się uruchomić.
     */
    suspend fun nagrajWypowiedz(zakoncz: () -> Boolean): ByteArray?

    /** Czeka, aż użytkownik zacznie mówić w trakcie odtwarzania odpowiedzi (przerwanie mową). */
    suspend fun czekajNaMowe()
}

/** Serwer Too: rozpoznawanie mowy, rozmowa z asystentem, synteza mowy. Błędy jako [BladGlosu]. */
interface SerwerGlosu {
    suspend fun rozpoznaj(pcm: ByteArray): String

    suspend fun zapytaj(tekst: String): String

    suspend fun syntezuj(tekst: String): ByteArray
}

/** Odtwarzanie odpowiedzi; [odtworz] wraca po końcu nagrania albo po [zatrzymaj]. */
interface Glosnik {
    suspend fun odtworz(audio: ByteArray)

    fun zatrzymaj()
}

/**
 * Rozmowa głosowa asystenta systemowego z serwerem Too (trasy `/api/voice/recognize`, `/api/conversations`, `/api/voice/synthesize`):
 * nasłuch → rozpoznanie → odpowiedź asystenta → odczytanie na głos. W trybie ciągłym po odczytaniu od razu kolejny
 * nasłuch (cisza kończy rozmowę bez komunikatu); przy przerywaniu mową wypowiedź w trakcie odczytu zatrzymuje głośnik
 * i rozpoczyna nasłuch.
 */
class RozmowaGlosowa(
    private val scope: CoroutineScope,
    private val mikrofon: Mikrofon,
    private val serwer: SerwerGlosu,
    private val glosnik: Glosnik,
    private val ustawienia: () -> Asystent,
) {
    private val _faza = MutableStateFlow(Faza.GOTOWY)
    val faza: StateFlow<Faza> = _faza.asStateFlow()

    private val _polecenie = MutableStateFlow("")
    val polecenie: StateFlow<String> = _polecenie.asStateFlow()

    private val _odpowiedz = MutableStateFlow("")
    val odpowiedz: StateFlow<String> = _odpowiedz.asStateFlow()

    private val _problem = MutableStateFlow<Problem?>(null)
    val problem: StateFlow<Problem?> = _problem.asStateFlow()

    /** Liczba zakończonych tur (polecenie + odpowiedź) — do testów i dziennika. */
    var tury: Int = 0
        private set

    @Volatile private var zakonczProsba = false
    private var praca: Job? = null

    val trwa: Boolean get() = praca?.isActive == true

    /** „Mów”: zaczyna nasłuch; w trakcie nasłuchu kończy wypowiedź; w trakcie odczytu przerywa go i słucha. */
    fun mow() {
        when (_faza.value) {
            Faza.SLUCHA -> zakonczProsba = true
            Faza.MOWI -> {
                glosnik.zatrzymaj()
                uruchom(null)
            }
            else -> uruchom(null)
        }
    }

    /** Wiadomość wpisana w panelu: ta sama ścieżka co po rozpoznaniu mowy. */
    fun napisz(tekst: String) {
        if (tekst.isBlank()) return
        uruchom(tekst.trim())
    }

    /** Zatrzymuje wszystko: nasłuch, oczekiwanie i odczyt. */
    fun przerwij() {
        praca?.cancel()
        praca = null
        glosnik.zatrzymaj()
        _faza.value = Faza.GOTOWY
    }

    private fun uruchom(tekst: String?) {
        praca?.cancel()
        glosnik.zatrzymaj()
        _problem.value = null
        praca = scope.launch {
            try {
                petla(tekst)
            } catch (e: CancellationException) {
                throw e
            } catch (e: BladGlosu) {
                _problem.value = e.problem
            } finally {
                if (praca == null || praca === kotlin.coroutines.coroutineContext[Job]) _faza.value = Faza.GOTOWY
            }
        }
    }

    private suspend fun petla(poczatkowyTekst: String?) {
        var tekst = poczatkowyTekst
        var automatyczna = false
        while (true) {
            if (tekst == null) {
                if (!mikrofon.maZgode()) throw BladGlosu(Problem.MIKROFON)
                zakonczProsba = false
                _faza.value = Faza.SLUCHA
                val pcm = mikrofon.nagrajWypowiedz { zakonczProsba } ?: throw BladGlosu(Problem.BLAD_MIKROFONU)
                if (pcm.size < MIN_BAJTOW) {
                    if (automatyczna) return
                    throw BladGlosu(Problem.NIE_USLYSZANO)
                }
                _faza.value = Faza.MYSLI
                val rozpoznany = serwer.rozpoznaj(pcm).trim()
                if (rozpoznany.isEmpty()) {
                    if (automatyczna) return
                    throw BladGlosu(Problem.NIE_USLYSZANO)
                }
                tekst = rozpoznany
            }
            _polecenie.value = tekst
            _odpowiedz.value = ""
            _faza.value = Faza.MYSLI
            val odp = serwer.zapytaj(tekst)
            _odpowiedz.value = odp
            tury++
            tekst = null
            when (odczytaj(odp)) {
                Odczyt.PRZERWANO -> automatyczna = false
                Odczyt.ODCZYTANO -> if (ustawienia().rozmowaCiagla) automatyczna = true else return
                Odczyt.BEZ_GLOSU -> return
            }
        }
    }

    private enum class Odczyt { ODCZYTANO, PRZERWANO, BEZ_GLOSU }

    /** Odczytuje odpowiedź na głos. Bez syntezy (wyłączona na serwerze, brak sieci) odpowiedź zostaje tylko na ekranie. */
    private suspend fun odczytaj(tekst: String): Odczyt {
        if (tekst.isBlank()) return Odczyt.BEZ_GLOSU
        val audio = try {
            serwer.syntezuj(tekst)
        } catch (e: BladGlosu) {
            if (e.problem != Problem.MOWA_WYLACZONA) _problem.value = e.problem
            return Odczyt.BEZ_GLOSU
        }
        _faza.value = Faza.MOWI
        if (!ustawienia().przerywanieMowa || !mikrofon.maZgode()) {
            glosnik.odtworz(audio)
            return Odczyt.ODCZYTANO
        }
        val przerwanoMowa = coroutineScope {
            val odczyt = async { glosnik.odtworz(audio) }
            val mowa = async { mikrofon.czekajNaMowe() }
            val przerwano = select {
                odczyt.onAwait { false }
                mowa.onAwait { true }
            }
            if (przerwano) {
                glosnik.zatrzymaj()
                odczyt.cancel()
            } else {
                mowa.cancel()
            }
            przerwano
        }
        return if (przerwanoMowa) Odczyt.PRZERWANO else Odczyt.ODCZYTANO
    }

    companion object {
        const val CZESTOTLIWOSC = 16_000

        /** Krótsze nagranie (poniżej 0,3 s) traktujemy jak brak wypowiedzi. */
        const val MIN_BAJTOW = CZESTOTLIWOSC * 2 * 3 / 10
    }
}

/**
 * Detektor końca wypowiedzi po energii: kończy po [ciszaMs] ciszy następującej po mowie, po [czekanieMs] bez żadnej
 * mowy (wynik „nic nie powiedziano”) albo po [maksMs].
 */
class DetektorWypowiedzi(
    private val prog: Double = 900.0,
    private val ciszaMs: Long = 1_200,
    private val czekanieMs: Long = 6_000,
    private val maksMs: Long = 20_000,
) {
    var byla: Boolean = false
        private set
    private var poczatek = -1L
    private var ciszaOd = -1L

    /** Zwraca true, gdy należy zakończyć nagrywanie. */
    fun ramka(pcm: ByteArray, terazMs: Long): Boolean {
        if (poczatek < 0) poczatek = terazMs
        if (energia(pcm) >= prog) {
            byla = true
            ciszaOd = -1
        } else if (ciszaOd < 0) {
            ciszaOd = terazMs
        }
        if (terazMs - poczatek >= maksMs) return true
        if (!byla) return terazMs - poczatek >= czekanieMs
        return ciszaOd >= 0 && terazMs - ciszaOd >= ciszaMs
    }

    companion object {
        fun energia(pcm: ByteArray): Double {
            val probki = pcm.size / 2
            if (probki == 0) return 0.0
            var suma = 0.0
            for (i in 0 until probki) {
                val v = ((pcm[2 * i + 1].toInt() shl 8) or (pcm[2 * i].toInt() and 0xFF)).toShort().toInt()
                suma += v.toDouble() * v
            }
            return Math.sqrt(suma / probki)
        }
    }
}

/** Wykrycie początku mowy w trakcie odczytu: [ramki] kolejnych głośnych ramek powyżej [prog]. */
class DetektorPrzerwania(private val prog: Double = 2_500.0, private val ramki: Int = 3) {
    private var kolejne = 0

    fun ramka(pcm: ByteArray): Boolean {
        kolejne = if (DetektorWypowiedzi.energia(pcm) >= prog) kolejne + 1 else 0
        return kolejne >= ramki
    }
}
