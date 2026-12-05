// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/theme/TooTheme.kt
// Responsibility:   Implements TooTheme.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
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
    val label = style(TooTokens.Text.LABEL_SP, TooTokens.Text.LABEL_LINE_SP, TooTokens.Text.LABEL_WEIGHT)
    val small = style(TooTokens.Text.SMALL_SP, TooTokens.Text.SMALL_LINE_SP, TooTokens.Text.SMALL_WEIGHT)
    val base = style(TooTokens.Text.BASE_SP, TooTokens.Text.BASE_LINE_SP, TooTokens.Text.BASE_WEIGHT)
    val large = style(TooTokens.Text.LARGE_SP, TooTokens.Text.LARGE_LINE_SP, TooTokens.Text.LARGE_WEIGHT)
    val title = style(TooTokens.Text.TITLE_SP, TooTokens.Text.TITLE_LINE_SP, TooTokens.Text.TITLE_WEIGHT)
    val screen = style(TooTokens.Text.SCREEN_SP, TooTokens.Text.SCREEN_LINE_SP, TooTokens.Text.SCREEN_WEIGHT)
    return Typography(
        displaySmall = screen,
        headlineLarge = screen,
        headlineMedium = title,
        headlineSmall = title,
        titleLarge = title,
        titleMedium = large,
        titleSmall = small.copy(fontWeight = FontWeight(TooTokens.Text.LARGE_WEIGHT)),
        bodyLarge = base,
        bodyMedium = small,
        bodySmall = label.copy(fontWeight = FontWeight(TooTokens.Text.SMALL_WEIGHT)),
        labelLarge = small.copy(fontWeight = FontWeight(TooTokens.Text.LABEL_WEIGHT)),
        labelMedium = label,
        labelSmall = label,
    )
}

fun TooColors.toMaterial(dark: Boolean): ColorScheme =
    if (dark) {
        darkColorScheme(
            primary = accent, onPrimary = onAccent, primaryContainer = accentBackground, onPrimaryContainer = text,
            secondary = accentFill, onSecondary = onAccent, secondaryContainer = accentBackground, onSecondaryContainer = text,
            tertiary = decision, onTertiary = onDecision, tertiaryContainer = warningBackground, onTertiaryContainer = decisionText,
            background = background, onBackground = text,
            surface = surface, onSurface = text, surfaceVariant = surface2, onSurfaceVariant = text2,
            surfaceContainerLowest = surfaceInset, surfaceContainerLow = surface, surfaceContainer = surface,
            surfaceContainerHigh = surface2, surfaceContainerHighest = surface2,
            outline = lineStrong, outlineVariant = line,
            error = error, onError = onAccent, errorContainer = errorBackground, onErrorContainer = text,
        )
    } else {
        lightColorScheme(
            primary = accent, onPrimary = onAccent, primaryContainer = accentBackground, onPrimaryContainer = text,
            secondary = accentFill, onSecondary = onAccent, secondaryContainer = accentBackground, onSecondaryContainer = text,
            tertiary = decision, onTertiary = onDecision, tertiaryContainer = warningBackground, onTertiaryContainer = decisionText,
            background = background, onBackground = text,
            surface = surface, onSurface = text, surfaceVariant = surface2, onSurfaceVariant = text2,
            surfaceContainerLowest = surfaceInset, surfaceContainerLow = surface, surfaceContainer = surface,
            surfaceContainerHigh = surface2, surfaceContainerHighest = surface2,
            outline = lineStrong, outlineVariant = line,
            error = error, onError = onAccent, errorContainer = errorBackground, onErrorContainer = text,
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
