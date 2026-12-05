// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/Motion.kt
// Responsibility:   Implements Motion.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import pl.danaco.too.designtokens.TooMotion

/**
 * Ruch interfejsu: przejścia ekranów i pojawianie się komunikatów.
 * Ograniczony ruch: systemowa skala animacji 0 (Ustawienia → Ułatwienia dostępu → Usuń animacje) → czasy 0 ms.
 * Zasada „cichy, gdy nic się nie dzieje”: brak stałych animacji.
 */
object Motion {
    val STANDARD = CubicBezierEasing(0.2f, 0.7f, 0.2f, 1f)
    val OUTPUT = CubicBezierEasing(0.1f, 0.6f, 0.3f, 1f)

    /** Czas animacji z uwzględnieniem ograniczonego ruchu. */
    fun time(ms: Int, reduced: Boolean): Int = if (reduced) 0 else ms
}

/** Prawda, gdy w systemie wyłączono animacje (skala animatora 0). */
@Composable
fun reducedMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) {
        runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }
            .getOrDefault(1f) == 0f
    }
}

/** Przejście między ekranami: przenikanie z przesunięciem 8 dp (czas zwykły), wyjście krótkie. */
@Composable
fun <T> ScreenTransition(state: T, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    val reduced = reducedMotion()
    AnimatedContent(
        targetState = state,
        modifier = modifier,
        transitionSpec = {
            (fadeIn(tween(Motion.time(TooMotion.NORMAL_MS, reduced), easing = Motion.STANDARD)) +
                slideInVertically(tween(Motion.time(TooMotion.NORMAL_MS, reduced), easing = Motion.STANDARD)) { it / 40 })
                .togetherWith(fadeOut(tween(Motion.time(TooMotion.SHORT_MS, reduced), easing = Motion.OUTPUT)))
        },
        label = "transition-screen",
    ) { content(it) }
}

/** Komunikat (np. błąd pola albo formularza) pojawiający się i znikający płynnie. */
@Composable
fun MessageWithMotion(visible: Boolean, content: @Composable () -> Unit) {
    val reduced = reducedMotion()
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(tween(Motion.time(TooMotion.SHORT_MS, reduced))) + expandVertically(tween(Motion.time(TooMotion.SHORT_MS, reduced))),
        exit = fadeOut(tween(Motion.time(TooMotion.INSTANT_MS, reduced))) + shrinkVertically(tween(Motion.time(TooMotion.INSTANT_MS, reduced))),
    ) { content() }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
