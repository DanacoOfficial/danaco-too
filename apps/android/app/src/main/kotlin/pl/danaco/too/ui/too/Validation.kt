// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.too

/**
 * Walidacja pól (jak `apps/web/src/ui/validation.ts`). Komunikaty = `contracts/schemas/text-pl.json` → `teksty.walidacja`
 * (spacje niełamliwe z eksportu zastąpione zwykłymi; zgodność pilnuje test `WalidacjaTest`).
 * Reguła zwraca komunikat błędu albo `null`, gdy wartość jest poprawna.
 */
object Walidacja {
    object Teksty {
        const val WYMAGANE = "Uzupełnij to pole."
        const val TYLKO_SPACJE = "Pole nie może zawierać samych spacji."
        const val ZA_KROTKIE = "Wpisz co najmniej {liczba}."
        const val ZA_DLUGIE = "Wpisz najwyżej {liczba} (teraz: {ile})."
        const val KOD_PAROWANIA = "Kod parowania ma 10 znaków: litery i cyfry. Myślniki i spacje nie mają znaczenia."
        const val KOD_PAROWANIA_ZNAKI = "Kod parowania zawiera tylko litery A–Z i cyfry."
        const val ADRES_SERWERA = "Adres serwera zaczyna się od https://, np. https://too.danaco-group.pl."
        const val PODSUMOWANIE = "Popraw zaznaczone pola."
        const val PODSUMOWANIE_JEDNO = "Popraw zaznaczone pole."
        val ZNAKI = listOf("znak", "znaki", "znaków")
    }

    /** Forma rzeczownika dla liczby (1 znak, 2 znaki, 5 znaków, 22 znaki) — jak `forma()` w kliencie web. */
    fun forma(n: Int, formy: List<String>): String {
        val b = kotlin.math.abs(n)
        if (b == 1) return formy[0]
        val j = b % 10
        val d = b % 100
        return if (j in 2..4 && (d < 12 || d > 14)) formy[1] else formy[2]
    }

    private fun liczebnik(n: Int) = "$n\u00A0${forma(n, Teksty.ZNAKI)}" // spacja niełamliwa jak typografia() w kliencie web

    fun wymagane(w: String): String? = when {
        w.isEmpty() -> Teksty.WYMAGANE
        w.isBlank() -> Teksty.TYLKO_SPACJE
        else -> null
    }

    fun dlugosc(w: String, min: Int, max: Int): String? {
        val ile = w.trim().codePointCount(0, w.trim().length)
        return when {
            ile == 0 -> null
            ile < min -> Teksty.ZA_KROTKIE.replace("{liczba}", liczebnik(min))
            ile > max -> Teksty.ZA_DLUGIE.replace("{liczba}", liczebnik(max)).replace("{ile}", ile.toString())
            else -> null
        }
    }

    /** Kod parowania po usunięciu spacji i myślników, wielkimi literami. */
    fun czystyKod(w: String): String = w.replace(Regex("[\\s-]"), "").uppercase()

    fun kodParowania(w: String): String? {
        wymagane(w)?.let { return it }
        val k = czystyKod(w)
        if (!k.matches(Regex("[A-Z0-9]+"))) return Teksty.KOD_PAROWANIA_ZNAKI
        return if (k.length == 10) null else Teksty.KOD_PAROWANIA
    }

    fun nazwaUrzadzenia(w: String): String? = wymagane(w) ?: dlugosc(w, 2, 60)

    /** Adres rdzenia: https:// z nazwą hosta; http:// dopuszczalne tylko dla adresów lokalnych (emulator, próby). */
    fun adresSerwera(w: String): String? {
        wymagane(w)?.let { return it }
        val s = w.trim()
        val lokalny = Regex("^http://(127\\.0\\.0\\.1|localhost|10\\.0\\.2\\.2)(:\\d+)?(/.*)?$").matches(s)
        val bezpieczny = Regex("^https://[A-Za-z0-9.-]+(:\\d+)?(/.*)?$").matches(s)
        return if (bezpieczny || lokalny) null else Teksty.ADRES_SERWERA
    }

    /** Błędy formularza parowania: pole → komunikat (tylko pola błędne), w kolejności pól na ekranie. */
    fun formularzParowania(kod: String, nazwa: String, adres: String): LinkedHashMap<String, String> {
        val wynik = LinkedHashMap<String, String>()
        kodParowania(kod)?.let { wynik["kod"] = it }
        nazwaUrzadzenia(nazwa)?.let { wynik["nazwa"] = it }
        adresSerwera(adres)?.let { wynik["adres"] = it }
        return wynik
    }
}
