// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import pl.danaco.too.designtokens.TooColors

/** Role kolorów z tokenów, także te, których nie ma w Material (decyzja, ok, uwaga). */
val LocalTooColors = staticCompositionLocalOf { TooTokens.dark }

private fun style(sizeSp: Int, lineSp: Int, weight: Int, family: FontFamily = FontFamily.SansSerif) = TextStyle(
    fontFamily = family,
    fontSize = sizeSp.sp,
    lineHeight = lineSp.sp,
    fontWeight = FontWeight(weight),
)

/** Typografia z tokenów. Kroje Manrope i IBM Plex Mono nie są dołączone — czcionka systemowa. */
fun tooTypography(): Typography {
    val label = style(TooTokens.Text.ETYKIETA_SP, TooTokens.Text.ETYKIETA_LINE_SP, TooTokens.Text.ETYKIETA_WEIGHT)
    val small = style(TooTokens.Text.MALY_SP, TooTokens.Text.MALY_LINE_SP, TooTokens.Text.MALY_WEIGHT)
    val base = style(TooTokens.Text.BAZA_SP, TooTokens.Text.BAZA_LINE_SP, TooTokens.Text.BAZA_WEIGHT)
    val large = style(TooTokens.Text.DUZY_SP, TooTokens.Text.DUZY_LINE_SP, TooTokens.Text.DUZY_WEIGHT)
    val title = style(TooTokens.Text.TYTUL_SP, TooTokens.Text.TYTUL_LINE_SP, TooTokens.Text.TYTUL_WEIGHT)
    val screen = style(TooTokens.Text.EKRAN_SP, TooTokens.Text.EKRAN_LINE_SP, TooTokens.Text.EKRAN_WEIGHT)
    return Typography(
        displaySmall = screen,
        headlineLarge = screen,
        headlineMedium = title,
        headlineSmall = title,
        titleLarge = title,
        titleMedium = large,
        titleSmall = small.copy(fontWeight = FontWeight(TooTokens.Text.DUZY_WEIGHT)),
        bodyLarge = base,
        bodyMedium = small,
        bodySmall = label.copy(fontWeight = FontWeight(TooTokens.Text.MALY_WEIGHT)),
        labelLarge = small.copy(fontWeight = FontWeight(TooTokens.Text.ETYKIETA_WEIGHT)),
        labelMedium = label,
        labelSmall = label,
    )
}

fun TooColors.toMaterial(dark: Boolean): ColorScheme =
    if (dark) {
        darkColorScheme(
            primary = akcent, onPrimary = naAkcencie, primaryContainer = akcentTlo, onPrimaryContainer = tekst,
            secondary = akcentWyp, onSecondary = naAkcencie, secondaryContainer = akcentTlo, onSecondaryContainer = tekst,
            tertiary = decyzja, onTertiary = naDecyzji, tertiaryContainer = uwagaTlo, onTertiaryContainer = decyzjaTekst,
            background = tlo, onBackground = tekst,
            surface = powierzchnia, onSurface = tekst, surfaceVariant = powierzchnia2, onSurfaceVariant = tekst2,
            surfaceContainerLowest = powierzchniaWglebiona, surfaceContainerLow = powierzchnia, surfaceContainer = powierzchnia,
            surfaceContainerHigh = powierzchnia2, surfaceContainerHighest = powierzchnia2,
            outline = liniaMocna, outlineVariant = linia,
            error = blad, onError = naAkcencie, errorContainer = bladTlo, onErrorContainer = tekst,
        )
    } else {
        lightColorScheme(
            primary = akcent, onPrimary = naAkcencie, primaryContainer = akcentTlo, onPrimaryContainer = tekst,
            secondary = akcentWyp, onSecondary = naAkcencie, secondaryContainer = akcentTlo, onSecondaryContainer = tekst,
            tertiary = decyzja, onTertiary = naDecyzji, tertiaryContainer = uwagaTlo, onTertiaryContainer = decyzjaTekst,
            background = tlo, onBackground = tekst,
            surface = powierzchnia, onSurface = tekst, surfaceVariant = powierzchnia2, onSurfaceVariant = tekst2,
            surfaceContainerLowest = powierzchniaWglebiona, surfaceContainerLow = powierzchnia, surfaceContainer = powierzchnia,
            surfaceContainerHigh = powierzchnia2, surfaceContainerHighest = powierzchnia2,
            outline = liniaMocna, outlineVariant = linia,
            error = blad, onError = naAkcencie, errorContainer = bladTlo, onErrorContainer = tekst,
        )
    }

/** Motyw Danaco Too: domyślnie ciemny jak klient web (jasny przez parametr), bez kolorów dynamicznych (decyzja 33). */
@Composable
fun TooTheme(darkTheme: Boolean = true, content: @Composable () -> Unit) {
    val colors = if (darkTheme) TooTokens.dark else TooTokens.light
    CompositionLocalProvider(LocalTooColors provides colors) {
        MaterialTheme(
            colorScheme = colors.toMaterial(darkTheme),
            typography = tooTypography(),
            content = content,
        )
    }
}

object TooThemeAccess {
    val colors: TooColors
        @Composable
        @ReadOnlyComposable
        get() = LocalTooColors.current
}
