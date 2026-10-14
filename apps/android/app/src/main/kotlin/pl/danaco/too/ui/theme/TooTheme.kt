package pl.danaco.too.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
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
import pl.danaco.too.designtokens.TooDark
import pl.danaco.too.designtokens.TooLight
import pl.danaco.too.designtokens.TooText

/** Role kolorów z tokenów, także te, których nie ma w Material (decyzja, ok, uwaga). */
val LocalTooColors = staticCompositionLocalOf { TooLight }

private fun style(sizeSp: Int, lineSp: Int, weight: Int, family: FontFamily = FontFamily.SansSerif) = TextStyle(
    fontFamily = family,
    fontSize = sizeSp.sp,
    lineHeight = lineSp.sp,
    fontWeight = FontWeight(weight),
)

/** Typografia z tokenów. Kroje Manrope i IBM Plex Mono nie są jeszcze dołączone — czcionka systemowa (C2 ciąg dalszy). */
fun tooTypography(): Typography {
    val label = style(TooText.ETYKIETA_SP, TooText.ETYKIETA_LINE_SP, TooText.ETYKIETA_WEIGHT)
    val small = style(TooText.MALY_SP, TooText.MALY_LINE_SP, TooText.MALY_WEIGHT)
    val base = style(TooText.BAZA_SP, TooText.BAZA_LINE_SP, TooText.BAZA_WEIGHT)
    val large = style(TooText.DUZY_SP, TooText.DUZY_LINE_SP, TooText.DUZY_WEIGHT)
    val title = style(TooText.TYTUL_SP, TooText.TYTUL_LINE_SP, TooText.TYTUL_WEIGHT)
    val screen = style(TooText.EKRAN_SP, TooText.EKRAN_LINE_SP, TooText.EKRAN_WEIGHT)
    return Typography(
        displaySmall = screen,
        headlineLarge = screen,
        headlineMedium = title,
        headlineSmall = title,
        titleLarge = title,
        titleMedium = large,
        titleSmall = small.copy(fontWeight = FontWeight(TooText.DUZY_WEIGHT)),
        bodyLarge = base,
        bodyMedium = small,
        bodySmall = label.copy(fontWeight = FontWeight(TooText.MALY_WEIGHT)),
        labelLarge = small.copy(fontWeight = FontWeight(TooText.ETYKIETA_WEIGHT)),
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

/** Motyw Danaco Too: jasny/ciemny według systemu, bez kolorów dynamicznych (decyzja 33). */
@Composable
fun TooTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val colors = if (darkTheme) TooDark else TooLight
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
