// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/Unlock.kt
// Responsibility:   Implements Unlock.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import android.app.Activity
import android.app.KeyguardManager

/** Działania dostępne z panelu asystenta. */
enum class Action(val critical: Boolean) {
    /** Nasłuch, pytanie i odczytanie odpowiedzi — dozwolone przy zablokowanym ekranie. */
    CONVERSATION(false),
    INTERRUPTION(false),
    CLOSING(false),

    /** Pełna aplikacja: pamięć, dostępy, dziennik, historia rozmów. */
    APP_OPENING(true),

    /** Ustawienia telefonu i asystenta. */
    SETTINGS(true),

    /** Działania z potwierdzeniem (zatwierdzenie SMS, autonomia, dostępy). */
    CONFIRMATION(true),
}

/**
 * Zasady pracy przy zablokowanym ekranie: rozmowa głosowa działa bez odblokowania, a działania krytyczne i wszystko,
 * co odsłania dane spoza bieżącej rozmowy (historia, pamięć, dostępy), wymaga odblokowania telefonu
 * (`KeyguardManager.requestDismissKeyguard`).
 */
object LockPolicy {
    fun requiresUnlock(action: Action, locked: Boolean): Boolean = locked && action.critical

    /** Wcześniejsze wiadomości (spoza bieżącej wymiany) pokazujemy tylko po odblokowaniu. */
    fun showHistory(locked: Boolean): Boolean = !locked
}

/** Wykonuje [dzialanie] od razu albo po odblokowaniu telefonu; [anulowano] gdy użytkownik nie odblokował. */
fun Activity.afterUnlock(action: Action, cancelled: () -> Unit = {}, execute: () -> Unit) {
    val keyguard = getSystemService(KeyguardManager::class.java)
    if (!LockPolicy.requiresUnlock(action, keyguard.isKeyguardLocked)) {
        execute()
        return
    }
    keyguard.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = execute()

            override fun onDismissCancelled() = cancelled()

            override fun onDismissError() = cancelled()
        },
    )
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
