// WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs).
// Źródło: contracts/schemas/design-tokens.json, hash a8b34be089af6b59.
package pl.danaco.too.designtokens

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Role kolorów (semantic.color). */
data class TooColors(
    val background: Color,
    val surface: Color,
    val surface2: Color,
    val surfaceInset: Color,
    val glass: Color,
    val lineGlass: Color,
    val text: Color,
    val text2: Color,
    val text3: Color,
    val line: Color,
    val lineStrong: Color,
    val accent: Color,
    val accentFill: Color,
    val onAccent: Color,
    val accentBackground: Color,
    val too: Color,
    val tooBackground: Color,
    val decision: Color,
    val onDecision: Color,
    val decisionText: Color,
    val ok: Color,
    val okBackground: Color,
    val warning: Color,
    val warningBackground: Color,
    val error: Color,
    val errorBackground: Color,
    val focus: Color,
    val bubbleUser: Color,
    val onBubbleUser: Color
)

/** Motyw jasny. */
val TooLight = TooColors(
    background = Color(0xFFF9FAFE),
    surface = Color(0xFFFFFFFF),
    surface2 = Color(0xFFEFF2FB),
    surfaceInset = Color(0xFFE0E3EC),
    glass = Color(0xB8FFFFFF),
    lineGlass = Color(0x1A191B25),
    text = Color(0xFF191B25),
    text2 = Color(0xFF3F4350),
    text3 = Color(0xFF595D69),
    line = Color(0xFFE0E3EC),
    lineStrong = Color(0xFF787B87),
    accent = Color(0xFF5F3ACD),
    accentFill = Color(0xFF754DF7),
    onAccent = Color(0xFFFFFFFF),
    accentBackground = Color(0xFFEBEBFF),
    too = Color(0xFF0A7468),
    tooBackground = Color(0xFFD7FBF4),
    decision = Color(0xFFFFBE45),
    onDecision = Color(0xFF0D0F17),
    decisionText = Color(0xFF8A5300),
    ok = Color(0xFF037146),
    okBackground = Color(0xFFE3FFEE),
    warning = Color(0xFF825403),
    warningBackground = Color(0xFFFFF5EA),
    error = Color(0xFFD02A56),
    errorBackground = Color(0xFFFEF4F5),
    focus = Color(0xFF754DF7),
    bubbleUser = Color(0xFF754DF7),
    onBubbleUser = Color(0xFFFFFFFF)
)

/** Motyw ciemny. */
val TooDark = TooColors(
    background = Color(0xFF0D0F17),
    surface = Color(0xFF191B25),
    surface2 = Color(0xFF1F2230),
    surfaceInset = Color(0xFF08090F),
    glass = Color(0xB811131D),
    lineGlass = Color(0x14FFFFFF),
    text = Color(0xFFF9FAFE),
    text2 = Color(0xFFC8CCD6),
    text3 = Color(0xFF9A9EA9),
    line = Color(0xFF292C37),
    lineStrong = Color(0xFF787B87),
    accent = Color(0xFFA298FE),
    accentFill = Color(0xFF754DF7),
    onAccent = Color(0xFFFFFFFF),
    accentBackground = Color(0x297B5CFF),
    too = Color(0xFF2EE6C8),
    tooBackground = Color(0x242EE6C8),
    decision = Color(0xFFFFBE45),
    onDecision = Color(0xFF0D0F17),
    decisionText = Color(0xFFFFD27A),
    ok = Color(0xFF44C384),
    okBackground = Color(0xFF002816),
    warning = Color(0xFFDF9728),
    warningBackground = Color(0xFF2F1C01),
    error = Color(0xFFFE758B),
    errorBackground = Color(0xFF430014),
    focus = Color(0xFF2EE6C8),
    bubbleUser = Color(0xFF754DF7),
    onBubbleUser = Color(0xFFFFFFFF)
)

/** Stałe typografii telefonu (odpowiednik Type.kt): rozmiar i wysokość wiersza w sp, waga 100–900. */
object TooText {
    const val LABEL_SP: Int = 12
    const val LABEL_LINE_SP: Int = 16
    const val LABEL_WEIGHT: Int = 600
    const val SMALL_SP: Int = 14
    const val SMALL_LINE_SP: Int = 20
    const val SMALL_WEIGHT: Int = 400
    const val BASE_SP: Int = 16
    const val BASE_LINE_SP: Int = 24
    const val BASE_WEIGHT: Int = 400
    const val LARGE_SP: Int = 18
    const val LARGE_LINE_SP: Int = 26
    const val LARGE_WEIGHT: Int = 500
    const val TITLE_SP: Int = 22
    const val TITLE_LINE_SP: Int = 28
    const val TITLE_WEIGHT: Int = 600
    const val SCREEN_SP: Int = 28
    const val SCREEN_LINE_SP: Int = 34
    const val SCREEN_WEIGHT: Int = 700
    const val DISPLAY_SP: Int = 44
    const val DISPLAY_LINE_SP: Int = 48
    const val DISPLAY_WEIGHT: Int = 700
    const val MONO_SP: Int = 13
    const val MONO_LINE_SP: Int = 20
    const val MONO_WEIGHT: Int = 400
    const val FAMILY_UI: String = "Inter"
    const val FAMILY_HEADING: String = "Figtree"
    const val FAMILY_MONO: String = "Cascadia Code"
}

/** Gradienty marki: przystanki (położenie 0–1 to kolor) do Brush.linearGradient(*stops). */
object TooGradient {
    val aurora: List<Pair<Float, Color>> = listOf(0f to Color(0xFF8A72FE), 0.55f to Color(0xFF3BA7FF), 1f to Color(0xFF2EE6C8))
    val auroraFill: List<Pair<Float, Color>> = listOf(0f to Color(0xFF754DF7), 1f to Color(0xFF1F6FD1))
    val nexus: List<Pair<Float, Color>> = listOf(0f to Color(0xFFFF8A5B), 0.38f to Color(0xFFF2528F), 0.72f to Color(0xFF7B5CFF), 1f to Color(0xFF3BA7FF))
    val glow: List<Pair<Float, Color>> = listOf(0f to Color(0x337B5CFF), 1f to Color(0x1F2EE6C8))
}

/** Odstępy (space). */
object TooSpacing {
    val space0: Dp = 0.dp
    val space05: Dp = 2.dp
    val space1: Dp = 4.dp
    val space2: Dp = 8.dp
    val space3: Dp = 12.dp
    val space4: Dp = 16.dp
    val space5: Dp = 20.dp
    val space6: Dp = 24.dp
    val space8: Dp = 32.dp
    val space10: Dp = 40.dp
    val space12: Dp = 48.dp
    val space16: Dp = 64.dp
}

/** Rozmiary (size). */
object TooSize {
    val touchMin: Dp = 48.dp
    val pointerMin: Dp = 32.dp
    val barPhone: Dp = 64.dp
    val barMonitor: Dp = 48.dp
    val panelExtension: Dp = 380.dp
    val bubble: Dp = 320.dp
    val windowEdge: Dp = 420.dp
    val icon: Dp = 20.dp
}

/** Promienie (radius). */
object TooRadius {
    val xs: Dp = 4.dp
    val sm: Dp = 6.dp
    val md: Dp = 10.dp
    val lg: Dp = 14.dp
    val xl: Dp = 20.dp
    val xxl: Dp = 28.dp
    val full: Dp = 9999.dp
}

/** Ruch: czasy w ms; przy ograniczonym ruchu aplikacja używa 0. */
object TooMotion {
    const val INSTANT_MS: Int = 80
    const val SHORT_MS: Int = 140
    const val NORMAL_MS: Int = 200
    const val MODERATE_MS: Int = 280
    const val LONG_MS: Int = 420
    const val MARK_MS: Int = 640
    const val BREATH_MS: Int = 2400
}
