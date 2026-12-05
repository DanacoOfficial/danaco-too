// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import pl.danaco.too.designtokens.TooColors

/**
 * TOKENY WYGLĄDU — PLIK DO PODMIANY.
 *
 * Jedyne miejsce, z którego aplikacja Android bierze kolory, kroje i promienie. Wartości przepisane z
 * `apps/web/src/styles/too.css` (gałąź main, hash źródła a7653ad656b93804). Wygląd Too dopracowuje gałąź
 * `web-client-3`; po jej scaleniu wystarczy przepisać tu wartości `--too-*` z nowego `too.css`
 * (CSS `#RRGGBBAA` → Compose `0xAARRGGBB`). Ekrany nie znają wartości — korzystają z ról poniżej przez `TooTheme`.
 */
object TooTokens {
    /** Motyw jasny (`:root`). */
    val light = TooColors(
        background = Color(0xFFF9FAFE),
        surface = Color(0xFFFFFFFF),
        powierzchnia2 = Color(0xFFEFF2FB),
        surfaceInset = Color(0xFFE0E3EC),
        glass = Color(0xB8FFFFFF),
        glassLine = Color(0x1A191B25),
        text = Color(0xFF191B25),
        tekst2 = Color(0xFF3F4350),
        tekst3 = Color(0xFF595D69),
        line = Color(0xFFE0E3EC),
        strongLine = Color(0xFF787B87),
        accent = Color(0xFF5F3ACD),
        accentFilled = Color(0xFF754DF7),
        onAccent = Color(0xFFFFFFFF),
        accentBackground = Color(0xFFEBEBFF),
        too = Color(0xFF0A7468),
        tooBackground = Color(0xFFD7FBF4),
        decision = Color(0xFFFFBE45),
        onDecision = Color(0xFF0D0F17),
        decisionText = Color(0xFF8A5300),
        ok = Color(0xFF037146),
        okBackground = Color(0xFFE3FFEE),
        attention = Color(0xFF825403),
        attentionBackground = Color(0xFFFFF5EA),
        error = Color(0xFFD02A56),
        errorBackground = Color(0xFFFEF4F5),
        focus = Color(0xFF754DF7),
        userBubble = Color(0xFF754DF7),
        onUserBubble = Color(0xFFFFFFFF),
    )

    /** Motyw ciemny (`[data-theme=dark]`) — w kliencie web domyślny. */
    val dark = TooColors(
        background = Color(0xFF0D0F17),
        surface = Color(0xFF191B25),
        powierzchnia2 = Color(0xFF1F2230),
        surfaceInset = Color(0xFF08090F),
        glass = Color(0xB811131D),
        glassLine = Color(0x14FFFFFF),
        text = Color(0xFFF9FAFE),
        tekst2 = Color(0xFFC8CCD6),
        tekst3 = Color(0xFF9A9EA9),
        line = Color(0xFF292C37),
        strongLine = Color(0xFF787B87),
        accent = Color(0xFFA298FE),
        accentFilled = Color(0xFF754DF7),
        onAccent = Color(0xFFFFFFFF),
        accentBackground = Color(0x297B5CFF),
        too = Color(0xFF2EE6C8),
        tooBackground = Color(0x242EE6C8),
        decision = Color(0xFFFFBE45),
        onDecision = Color(0xFF0D0F17),
        decisionText = Color(0xFFFFD27A),
        ok = Color(0xFF44C384),
        okBackground = Color(0xFF002816),
        attention = Color(0xFFDF9728),
        attentionBackground = Color(0xFF2F1C01),
        error = Color(0xFFFE758B),
        errorBackground = Color(0xFF430014),
        focus = Color(0xFF2EE6C8),
        userBubble = Color(0xFF754DF7),
        onUserBubble = Color(0xFFFFFFFF),
    )

    /** Gradient „zorza” (`--too-g-aurora`): fiolet → błękit → morska zieleń. */
    val aurora = listOf(Color(0xFF8A72FE), Color(0xFF3BA7FF), Color(0xFF2EE6C8))

    /** Skala tekstu (`--too-fs-*` / `--too-lh-*` / `--too-fw-text-*`), w sp. */
    object Text {
        const val LABEL_SP = 12; const val LABEL_LINE_SP = 16; const val LABEL_WEIGHT = 600
        const val SMALL_SP = 13; const val SMALL_LINE_SP = 20; const val SMALL_WEIGHT = 400
        const val BASE_SP = 14; const val BASE_LINE_SP = 24; const val BASE_WEIGHT = 400
        const val LARGE_SP = 16; const val LARGE_LINE_SP = 26; const val LARGE_WEIGHT = 500
        const val TITLE_SP = 20; const val TITLE_LINE_SP = 28; const val TITLE_WEIGHT = 600
        const val SCREEN_SP = 28; const val SCREEN_LINE_SP = 34; const val SCREEN_WEIGHT = 700
    }

    /** Promienie (`--too-r-*`). */
    object Radius {
        val sm = 6.dp
        val md = 10.dp
        val lg = 14.dp
        val xl = 20.dp
        val xxl = 28.dp
    }

    /**
     * Kroje: web używa Inter (UI), Figtree (nagłówki) i Cascadia Code (mono) w WOFF2, którego Android nie wczyta.
     * Do czasu dołączenia plików TTF do `res/font` aplikacja używa kroju systemowego.
     */
    const val TYPEFACES = "systemowy (Inter/Figtree po dołączeniu TTF)"
}
