// WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs).
// Źródło: contracts/design-tokens.json, hash 03e45cc084e2be8e.
package pl.danaco.too.designtokens

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Role kolorów (semantic.color). */
data class TooColors(
    val tlo: Color,
    val powierzchnia: Color,
    val powierzchnia2: Color,
    val powierzchniaWglebiona: Color,
    val tekst: Color,
    val tekst2: Color,
    val tekst3: Color,
    val linia: Color,
    val liniaMocna: Color,
    val akcent: Color,
    val akcentWyp: Color,
    val naAkcencie: Color,
    val akcentTlo: Color,
    val decyzja: Color,
    val naDecyzji: Color,
    val decyzjaTekst: Color,
    val ok: Color,
    val okTlo: Color,
    val uwaga: Color,
    val uwagaTlo: Color,
    val blad: Color,
    val bladTlo: Color,
    val ognisko: Color,
    val bankaUz: Color,
    val naBankaUz: Color
)

/** Motyw jasny. */
val TooLight = TooColors(
    tlo = Color(0xFFF6F3EC),
    powierzchnia = Color(0xFFFFFFFF),
    powierzchnia2 = Color(0xFFFBF9F4),
    powierzchniaWglebiona = Color(0xFFEFEADD),
    tekst = Color(0xFF18233B),
    tekst2 = Color(0xFF3B4658),
    tekst3 = Color(0xFF566071),
    linia = Color(0xFFDDD6C6),
    liniaMocna = Color(0xFF7C7867),
    akcent = Color(0xFF0A6486),
    akcentWyp = Color(0xFF22325C),
    naAkcencie = Color(0xFFFFFFFF),
    akcentTlo = Color(0xFFE4F3FA),
    decyzja = Color(0xFFFDD000),
    naDecyzji = Color(0xFF18233B),
    decyzjaTekst = Color(0xFF7A6100),
    ok = Color(0xFF17714A),
    okTlo = Color(0xFFE4F4EC),
    uwaga = Color(0xFF7A6100),
    uwagaTlo = Color(0xFFFFF6D6),
    blad = Color(0xFFB3362D),
    bladTlo = Color(0xFFFBE7E5),
    ognisko = Color(0xFF22325C),
    bankaUz = Color(0xFF22325C),
    naBankaUz = Color(0xFFFFFFFF)
)

/** Motyw ciemny. */
val TooDark = TooColors(
    tlo = Color(0xFF0E1524),
    powierzchnia = Color(0xFF18233B),
    powierzchnia2 = Color(0xFF1F2D4B),
    powierzchniaWglebiona = Color(0xFF131C30),
    tekst = Color(0xFFF6F3EC),
    tekst2 = Color(0xFFCAD2DD),
    tekst3 = Color(0xFF9BA8BB),
    linia = Color(0xFF1F2D4B),
    liniaMocna = Color(0xFF6E7F9F),
    akcent = Color(0xFF1AB4EA),
    akcentWyp = Color(0xFF1AB4EA),
    naAkcencie = Color(0xFF0E1524),
    akcentTlo = Color(0xFF1F2D4B),
    decyzja = Color(0xFFFDD000),
    naDecyzji = Color(0xFF0E1524),
    decyzjaTekst = Color(0xFFFEE45C),
    ok = Color(0xFF4FBD85),
    okTlo = Color(0xFF123826),
    uwaga = Color(0xFFE8B93A),
    uwagaTlo = Color(0xFF3F3410),
    blad = Color(0xFFEE7168),
    bladTlo = Color(0xFF4A1D1A),
    ognisko = Color(0xFFFDD000),
    bankaUz = Color(0xFF0B3A52),
    naBankaUz = Color(0xFFF6F3EC)
)

/** Stałe typografii telefonu (odpowiednik Type.kt): rozmiar i wysokość wiersza w sp, waga 100–900. */
object TooText {
    const val ETYKIETA_SP: Int = 12
    const val ETYKIETA_LINE_SP: Int = 16
    const val ETYKIETA_WEIGHT: Int = 600
    const val MALY_SP: Int = 14
    const val MALY_LINE_SP: Int = 20
    const val MALY_WEIGHT: Int = 500
    const val BAZA_SP: Int = 16
    const val BAZA_LINE_SP: Int = 24
    const val BAZA_WEIGHT: Int = 500
    const val DUZY_SP: Int = 18
    const val DUZY_LINE_SP: Int = 26
    const val DUZY_WEIGHT: Int = 600
    const val TYTUL_SP: Int = 22
    const val TYTUL_LINE_SP: Int = 28
    const val TYTUL_WEIGHT: Int = 700
    const val EKRAN_SP: Int = 28
    const val EKRAN_LINE_SP: Int = 34
    const val EKRAN_WEIGHT: Int = 800
    const val MONO_SP: Int = 13
    const val MONO_LINE_SP: Int = 20
    const val MONO_WEIGHT: Int = 500
    const val FAMILY_UI: String = "Manrope"
    const val FAMILY_MONO: String = "IBM Plex Mono"
}

/** Odstępy (space). */
object TooSpacing {
    val od0: Dp = 0.dp
    val od05: Dp = 2.dp
    val od1: Dp = 4.dp
    val od2: Dp = 8.dp
    val od3: Dp = 12.dp
    val od4: Dp = 16.dp
    val od5: Dp = 20.dp
    val od6: Dp = 24.dp
    val od8: Dp = 32.dp
    val od10: Dp = 40.dp
    val od12: Dp = 48.dp
    val od16: Dp = 64.dp
}

/** Rozmiary (size). */
object TooSize {
    val dotykMin: Dp = 48.dp
    val wskaznikMin: Dp = 32.dp
    val pasekTelefon: Dp = 56.dp
    val pasekMonitor: Dp = 48.dp
    val panelRozszerzenia: Dp = 360.dp
    val dymek: Dp = 320.dp
    val oknoKrawedz: Dp = 420.dp
    val ikona: Dp = 24.dp
}

/** Promienie (radius). */
object TooRadius {
    val xs: Dp = 6.dp
    val sm: Dp = 10.dp
    val md: Dp = 14.dp
    val lg: Dp = 20.dp
    val xl: Dp = 28.dp
    val pelny: Dp = 9999.dp
}

/** Ruch: czasy w ms; przy ograniczonym ruchu aplikacja używa 0. */
object TooMotion {
    const val NATYCHMIAST_MS: Int = 90
    const val KROTKI_MS: Int = 140
    const val ZWYKLY_MS: Int = 240
    const val DLUGI_MS: Int = 360
    const val ODDECH_MS: Int = 1800
}
