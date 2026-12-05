// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/theme/TooTokens.kt
// Responsibility:   Implements TooTokens.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import pl.danaco.too.designtokens.TooColors

/**
 * TOKENY WYGLĄDU.
 *
 * Jedyne miejsce, z którego aplikacja Android bierze kolory, kroje i promienie. Wartości przepisane z
 * `apps/web/src/styles/too.css` (źródło: `contracts/schemas/design-tokens.json`, generator `tools/generate-tokens.mjs`);
 * po zmianie tokenów trzeba przepisać tu wartości `--too-*` (CSS `#RRGGBBAA` → Compose `0xAARRGGBB`).
 * Ekrany nie znają wartości — korzystają z ról poniżej przez `TooTheme`.
 */
object TooTokens {
    /** Motyw jasny (`:root`). */
    val light = TooColors(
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
        onBubbleUser = Color(0xFFFFFFFF),
    )

    /** Motyw ciemny (`[data-theme=dark]`) — w kliencie web domyślny. */
    val dark = TooColors(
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
        onBubbleUser = Color(0xFFFFFFFF),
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
