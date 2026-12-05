// WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs).
// Źródło: contracts/schemas/design-tokens.json, hash a7653ad656b93804.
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
    val szklo: Color,
    val liniaSzkla: Color,
    val tekst: Color,
    val tekst2: Color,
    val tekst3: Color,
    val linia: Color,
    val liniaMocna: Color,
    val akcent: Color,
    val akcentWyp: Color,
    val naAkcencie: Color,
    val akcentTlo: Color,
    val too: Color,
    val tooTlo: Color,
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
    naBankaUz = Color(0xFFFFFFFF)
)

/** Motyw ciemny. */
val TooDark = TooColors(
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
    naBankaUz = Color(0xFFFFFFFF)
)

/** Stałe typografii telefonu (odpowiednik Type.kt): rozmiar i wysokość wiersza w sp, waga 100–900. */
object TooText {
    const val ETYKIETA_SP: Int = 12
    const val ETYKIETA_LINE_SP: Int = 16
    const val ETYKIETA_WEIGHT: Int = 600
    const val MALY_SP: Int = 14
    const val MALY_LINE_SP: Int = 20
    const val MALY_WEIGHT: Int = 400
    const val BAZA_SP: Int = 16
    const val BAZA_LINE_SP: Int = 24
    const val BAZA_WEIGHT: Int = 400
    const val DUZY_SP: Int = 18
    const val DUZY_LINE_SP: Int = 26
    const val DUZY_WEIGHT: Int = 500
    const val TYTUL_SP: Int = 22
    const val TYTUL_LINE_SP: Int = 28
    const val TYTUL_WEIGHT: Int = 600
    const val EKRAN_SP: Int = 28
    const val EKRAN_LINE_SP: Int = 34
    const val EKRAN_WEIGHT: Int = 700
    const val WYSTAWA_SP: Int = 44
    const val WYSTAWA_LINE_SP: Int = 48
    const val WYSTAWA_WEIGHT: Int = 700
    const val MONO_SP: Int = 13
    const val MONO_LINE_SP: Int = 20
    const val MONO_WEIGHT: Int = 400
    const val FAMILY_UI: String = "Inter"
    const val FAMILY_HEADING: String = "Figtree"
    const val FAMILY_MONO: String = "Cascadia Code"
}

/** Gradienty marki: przystanki (położenie 0–1 to kolor) do Brush.linearGradient(*stops). */
object TooGradient {
    val zorza: List<Pair<Float, Color>> = listOf(0f to Color(0xFF8A72FE), 0.55f to Color(0xFF3BA7FF), 1f to Color(0xFF2EE6C8))
    val zorzaWyp: List<Pair<Float, Color>> = listOf(0f to Color(0xFF754DF7), 1f to Color(0xFF1F6FD1))
    val nexus: List<Pair<Float, Color>> = listOf(0f to Color(0xFFFF8A5B), 0.38f to Color(0xFFF2528F), 0.72f to Color(0xFF7B5CFF), 1f to Color(0xFF3BA7FF))
    val poswiata: List<Pair<Float, Color>> = listOf(0f to Color(0x337B5CFF), 1f to Color(0x1F2EE6C8))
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
    val pasekTelefon: Dp = 64.dp
    val pasekMonitor: Dp = 48.dp
    val panelRozszerzenia: Dp = 380.dp
    val dymek: Dp = 320.dp
    val oknoKrawedz: Dp = 420.dp
    val ikona: Dp = 20.dp
}

/** Promienie (radius). */
object TooRadius {
    val xs: Dp = 4.dp
    val sm: Dp = 6.dp
    val md: Dp = 10.dp
    val lg: Dp = 14.dp
    val xl: Dp = 20.dp
    val xxl: Dp = 28.dp
    val pelny: Dp = 9999.dp
}

/** Ruch: czasy w ms; przy ograniczonym ruchu aplikacja używa 0. */
object TooMotion {
    const val NATYCHMIAST_MS: Int = 80
    const val KROTKI_MS: Int = 140
    const val ZWYKLY_MS: Int = 200
    const val UMIARKOWANY_MS: Int = 280
    const val DLUGI_MS: Int = 420
    const val ZNAK_MS: Int = 640
    const val ODDECH_MS: Int = 2400
}
