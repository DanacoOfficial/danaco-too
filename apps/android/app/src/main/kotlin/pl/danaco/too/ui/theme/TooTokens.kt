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
        tlo = Color(0xFFF9FAFE),
        powierzchnia = Color(0xFFFFFFFF),
        powierzchnia2 = Color(0xFFEFF2FB),
        powierzchniaWglebiona = Color(0xFFE0E3EC),
        szklo = Color(0xB8FFFFFF),
        liniaSzkla = Color(0x1A191B25),
        tekst = Color(0xFF191B25),
        tekst2 = Color(0xFF3F4350),
        tekst3 = Color(0xFF595D69),
        linia = Color(0xFFE0E3EC),
        liniaMocna = Color(0xFF787B87),
        akcent = Color(0xFF5F3ACD),
        akcentWyp = Color(0xFF754DF7),
        naAkcencie = Color(0xFFFFFFFF),
        akcentTlo = Color(0xFFEBEBFF),
        too = Color(0xFF0A7468),
        tooTlo = Color(0xFFD7FBF4),
        decyzja = Color(0xFFFFBE45),
        naDecyzji = Color(0xFF0D0F17),
        decyzjaTekst = Color(0xFF8A5300),
        ok = Color(0xFF037146),
        okTlo = Color(0xFFE3FFEE),
        uwaga = Color(0xFF825403),
        uwagaTlo = Color(0xFFFFF5EA),
        blad = Color(0xFFD02A56),
        bladTlo = Color(0xFFFEF4F5),
        ognisko = Color(0xFF754DF7),
        bankaUz = Color(0xFF754DF7),
        naBankaUz = Color(0xFFFFFFFF),
    )

    /** Motyw ciemny (`[data-theme=dark]`) — w kliencie web domyślny. */
    val dark = TooColors(
        tlo = Color(0xFF0D0F17),
        powierzchnia = Color(0xFF191B25),
        powierzchnia2 = Color(0xFF1F2230),
        powierzchniaWglebiona = Color(0xFF08090F),
        szklo = Color(0xB811131D),
        liniaSzkla = Color(0x14FFFFFF),
        tekst = Color(0xFFF9FAFE),
        tekst2 = Color(0xFFC8CCD6),
        tekst3 = Color(0xFF9A9EA9),
        linia = Color(0xFF292C37),
        liniaMocna = Color(0xFF787B87),
        akcent = Color(0xFFA298FE),
        akcentWyp = Color(0xFF754DF7),
        naAkcencie = Color(0xFFFFFFFF),
        akcentTlo = Color(0x297B5CFF),
        too = Color(0xFF2EE6C8),
        tooTlo = Color(0x242EE6C8),
        decyzja = Color(0xFFFFBE45),
        naDecyzji = Color(0xFF0D0F17),
        decyzjaTekst = Color(0xFFFFD27A),
        ok = Color(0xFF44C384),
        okTlo = Color(0xFF002816),
        uwaga = Color(0xFFDF9728),
        uwagaTlo = Color(0xFF2F1C01),
        blad = Color(0xFFFE758B),
        bladTlo = Color(0xFF430014),
        ognisko = Color(0xFF2EE6C8),
        bankaUz = Color(0xFF754DF7),
        naBankaUz = Color(0xFFFFFFFF),
    )

    /** Gradient „zorza” (`--too-g-zorza`): fiolet → błękit → morska zieleń. */
    val zorza = listOf(Color(0xFF8A72FE), Color(0xFF3BA7FF), Color(0xFF2EE6C8))

    /** Skala tekstu (`--too-fs-*` / `--too-lh-*` / `--too-fw-text-*`), w sp. */
    object Text {
        const val ETYKIETA_SP = 12; const val ETYKIETA_LINE_SP = 16; const val ETYKIETA_WEIGHT = 600
        const val MALY_SP = 13; const val MALY_LINE_SP = 20; const val MALY_WEIGHT = 400
        const val BAZA_SP = 14; const val BAZA_LINE_SP = 24; const val BAZA_WEIGHT = 400
        const val DUZY_SP = 16; const val DUZY_LINE_SP = 26; const val DUZY_WEIGHT = 500
        const val TYTUL_SP = 20; const val TYTUL_LINE_SP = 28; const val TYTUL_WEIGHT = 600
        const val EKRAN_SP = 28; const val EKRAN_LINE_SP = 34; const val EKRAN_WEIGHT = 700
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
    const val KROJE = "systemowy (Inter/Figtree po dołączeniu TTF)"
}
