// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Strona ekranu, przy której stoi uchwyt nakładki. */
enum class Strona { LEWA, PRAWA }

/** Ustawienia asystenta systemowego i nakładki krawędzi (bez sekretów). */
data class Asystent(
    /** Uchwyt nakładki przy krawędzi ekranu (wymaga zgody „Wyświetlanie nad innymi aplikacjami”). */
    val nakladka: Boolean = false,
    val strona: Strona = Strona.PRAWA,
    /** Położenie uchwytu w pionie: 0 — góra ekranu, 100 — dół. */
    val polozenie: Int = 40,
    /** Widoczność uchwytu w procentach (30–100). */
    val widocznosc: Int = 80,
    /** Po odpowiedzi głosowej Too od razu słucha dalej. */
    val rozmowaCiagla: Boolean = true,
    /** Wypowiedź w trakcie odpowiedzi przerywa odczytywanie. */
    val przerywanieMowa: Boolean = true,
    /** Kreator „Too jako asystent” został pokazany po sparowaniu. */
    val kreatorPokazany: Boolean = false,
) {
    fun poprawione(): Asystent = copy(polozenie = polozenie.coerceIn(0, 100), widocznosc = widocznosc.coerceIn(MIN_WIDOCZNOSC, 100))

    companion object {
        const val MIN_WIDOCZNOSC = 30
    }
}

interface MagazynAsystenta {
    val stan: StateFlow<Asystent>

    fun zmien(zmiana: (Asystent) -> Asystent)
}

class PamiecAsystenta(poczatek: Asystent = Asystent()) : MagazynAsystenta {
    private val _stan = MutableStateFlow(poczatek)
    override val stan: StateFlow<Asystent> = _stan.asStateFlow()

    override fun zmien(zmiana: (Asystent) -> Asystent) {
        _stan.value = zmiana(_stan.value).poprawione()
    }
}

class PrefsAsystenta(private val prefs: SharedPreferences) : MagazynAsystenta {
    private val _stan = MutableStateFlow(czytaj())
    override val stan: StateFlow<Asystent> = _stan.asStateFlow()

    override fun zmien(zmiana: (Asystent) -> Asystent) {
        synchronized(this) {
            val n = zmiana(_stan.value).poprawione()
            prefs.edit()
                .putBoolean("nakladka", n.nakladka)
                .putString("strona", n.strona.name)
                .putInt("polozenie", n.polozenie)
                .putInt("widocznosc", n.widocznosc)
                .putBoolean("rozmowa_ciagla", n.rozmowaCiagla)
                .putBoolean("przerywanie_mowa", n.przerywanieMowa)
                .putBoolean("kreator_pokazany", n.kreatorPokazany)
                .apply()
            _stan.value = n
        }
    }

    private fun czytaj(): Asystent {
        val d = Asystent()
        return Asystent(
            nakladka = prefs.getBoolean("nakladka", d.nakladka),
            strona = runCatching { Strona.valueOf(prefs.getString("strona", null) ?: d.strona.name) }.getOrDefault(d.strona),
            polozenie = prefs.getInt("polozenie", d.polozenie),
            widocznosc = prefs.getInt("widocznosc", d.widocznosc),
            rozmowaCiagla = prefs.getBoolean("rozmowa_ciagla", d.rozmowaCiagla),
            przerywanieMowa = prefs.getBoolean("przerywanie_mowa", d.przerywanieMowa),
            kreatorPokazany = prefs.getBoolean("kreator_pokazany", d.kreatorPokazany),
        ).poprawione()
    }
}
