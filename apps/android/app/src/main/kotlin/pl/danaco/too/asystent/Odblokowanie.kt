// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.app.Activity
import android.app.KeyguardManager

/** Działania dostępne z panelu asystenta. */
enum class Dzialanie(val krytyczne: Boolean) {
    /** Nasłuch, pytanie i odczytanie odpowiedzi — dozwolone przy zablokowanym ekranie. */
    ROZMOWA(false),
    PRZERWANIE(false),
    ZAMKNIECIE(false),

    /** Pełna aplikacja: pamięć, dostępy, dziennik, historia rozmów. */
    OTWARCIE_APLIKACJI(true),

    /** Ustawienia telefonu i asystenta. */
    USTAWIENIA(true),

    /** Działania z potwierdzeniem (zatwierdzenie SMS, autonomia, dostępy). */
    POTWIERDZENIE(true),
}

/**
 * Zasady pracy przy zablokowanym ekranie: rozmowa głosowa działa bez odblokowania, a działania krytyczne i wszystko,
 * co odsłania dane spoza bieżącej rozmowy (historia, pamięć, dostępy), wymaga odblokowania telefonu
 * (`KeyguardManager.requestDismissKeyguard`).
 */
object PolitykaBlokady {
    fun wymagaOdblokowania(dzialanie: Dzialanie, zablokowany: Boolean): Boolean = zablokowany && dzialanie.krytyczne

    /** Wcześniejsze wiadomości (spoza bieżącej wymiany) pokazujemy tylko po odblokowaniu. */
    fun pokazHistorie(zablokowany: Boolean): Boolean = !zablokowany
}

/** Wykonuje [dzialanie] od razu albo po odblokowaniu telefonu; [anulowano] gdy użytkownik nie odblokował. */
fun Activity.poOdblokowaniu(dzialanie: Dzialanie, anulowano: () -> Unit = {}, wykonaj: () -> Unit) {
    val keyguard = getSystemService(KeyguardManager::class.java)
    if (!PolitykaBlokady.wymagaOdblokowania(dzialanie, keyguard.isKeyguardLocked)) {
        wykonaj()
        return
    }
    keyguard.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = wykonaj()

            override fun onDismissCancelled() = anulowano()

            override fun onDismissError() = anulowano()
        },
    )
}
