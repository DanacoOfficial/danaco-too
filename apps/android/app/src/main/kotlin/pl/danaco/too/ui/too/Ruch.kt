// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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
object Ruch {
    val STANDARD = CubicBezierEasing(0.2f, 0.7f, 0.2f, 1f)
    val WYJSCIE = CubicBezierEasing(0.1f, 0.6f, 0.3f, 1f)

    /** Czas animacji z uwzględnieniem ograniczonego ruchu. */
    fun czas(ms: Int, ograniczony: Boolean): Int = if (ograniczony) 0 else ms
}

/** Prawda, gdy w systemie wyłączono animacje (skala animatora 0). */
@Composable
fun ruchOgraniczony(): Boolean {
    val kontekst = LocalContext.current
    return remember(kontekst) {
        runCatching { Settings.Global.getFloat(kontekst.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }
            .getOrDefault(1f) == 0f
    }
}

/** Przejście między ekranami: przenikanie z przesunięciem 8 dp (czas zwykły), wyjście krótkie. */
@Composable
fun <T> PrzejscieEkranu(stan: T, modifier: Modifier = Modifier, tresc: @Composable (T) -> Unit) {
    val ograniczony = ruchOgraniczony()
    AnimatedContent(
        targetState = stan,
        modifier = modifier,
        transitionSpec = {
            (fadeIn(tween(Ruch.czas(TooMotion.ZWYKLY_MS, ograniczony), easing = Ruch.STANDARD)) +
                slideInVertically(tween(Ruch.czas(TooMotion.ZWYKLY_MS, ograniczony), easing = Ruch.STANDARD)) { it / 40 })
                .togetherWith(fadeOut(tween(Ruch.czas(TooMotion.KROTKI_MS, ograniczony), easing = Ruch.WYJSCIE)))
        },
        label = "przejscie-ekranu",
    ) { tresc(it) }
}

/** Komunikat (np. błąd pola albo formularza) pojawiający się i znikający płynnie. */
@Composable
fun KomunikatZRuchem(widoczny: Boolean, tresc: @Composable () -> Unit) {
    val ograniczony = ruchOgraniczony()
    AnimatedVisibility(
        visible = widoczny,
        enter = fadeIn(tween(Ruch.czas(TooMotion.KROTKI_MS, ograniczony))) + expandVertically(tween(Ruch.czas(TooMotion.KROTKI_MS, ograniczony))),
        exit = fadeOut(tween(Ruch.czas(TooMotion.NATYCHMIAST_MS, ograniczony))) + shrinkVertically(tween(Ruch.czas(TooMotion.NATYCHMIAST_MS, ograniczony))),
    ) { tresc() }
}
