// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/notify/NotificationRouting.kt
// Responsibility:   Implements NotificationRouting.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.notify

import java.time.LocalTime

/** Klasa powiadomienia (makieta too-13): pilne, ważne, informacyjne; szum jest ukrywany. */
enum class NotificationClass(val channelId: String) {
    URGENT("urgent"),
    IMPORTANT("important"),
    INFO("info"),
    NOISE("noise"),
}

/** Co zrobić z powiadomieniem po uwzględnieniu ciszy. */
enum class Delivery {
    /** Dźwięk i przypomnienie głosowe. */
    SOUND_AND_VOICE,

    /** Sam dźwięk (kanał ważny albo pilny bez głosu). */
    SOUND,

    /** Bez dźwięku i bez wibracji, widoczne na liście. */
    SILENT,

    /** Nie pokazywać (szum). */
    HIDDEN,
}

/** Ustawienia „nie przeszkadzać” i godzin ciszy. */
data class QuietSettings(
    val doNotDisturb: Boolean = false,
    val quietHoursEnabled: Boolean = true,
    val quietStart: LocalTime = LocalTime.of(22, 0),
    val quietEnd: LocalTime = LocalTime.of(6, 0),
    val urgentPassesQuiet: Boolean = true,
    /** Przerwa „szybkiej ciszy” kończy się o tej godzinie (epoch ms), 0 = brak. */
    val quickQuietUntilEpochMs: Long = 0,
)

object NotificationRouting {
    /** Czy [now] mieści się w oknie [start, end), także przez północ. Start == end oznacza brak okna. */
    fun inWindow(now: LocalTime, start: LocalTime, end: LocalTime): Boolean = when {
        start == end -> false
        start < end -> now >= start && now < end
        else -> now >= start || now < end
    }

    fun isQuiet(settings: QuietSettings, now: LocalTime, nowEpochMs: Long): Boolean =
        settings.doNotDisturb ||
            nowEpochMs < settings.quickQuietUntilEpochMs ||
            (settings.quietHoursEnabled && inWindow(now, settings.quietStart, settings.quietEnd))

    /**
     * Pilne przechodzą przez ciszę (jeśli włączone) z dźwiękiem, ale bez głosu, gdy wyciszono ręcznie
     * („Wycisza dźwięk i głos teraz”). Poza ciszą pilne = dźwięk + głos.
     */
    fun deliveryFor(clazz: NotificationClass, settings: QuietSettings, now: LocalTime, nowEpochMs: Long): Delivery {
        if (clazz == NotificationClass.NOISE) return Delivery.HIDDEN
        val quiet = isQuiet(settings, now, nowEpochMs)
        return when (clazz) {
            NotificationClass.URGENT -> when {
                !quiet -> Delivery.SOUND_AND_VOICE
                settings.urgentPassesQuiet && !settings.doNotDisturb -> Delivery.SOUND
                else -> Delivery.SILENT
            }
            NotificationClass.IMPORTANT -> if (quiet) Delivery.SILENT else Delivery.SOUND
            else -> Delivery.SILENT
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
