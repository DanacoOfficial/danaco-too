// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/Validation.kt
// Responsibility:   Implements Validation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

/**
 * Walidacja pól (jak `apps/web/src/ui/validation.ts`). Komunikaty = `contracts/schemas/text-pl.json` → `texts.validation`
 * (spacje niełamliwe z eksportu zastąpione zwykłymi; zgodność pilnuje test `ValidationTest`).
 * Reguła zwraca komunikat błędu albo `null`, gdy wartość jest poprawna.
 */
object Validation {
    object Texts {
        const val REQUIRED = "Uzupełnij to pole."
        const val ONLY_SPACES = "Pole nie może zawierać samych spacji."
        const val TOO_SHORT = "Wpisz co najmniej {count}."
        const val TOO_LONG = "Wpisz najwyżej {limitText} (teraz: {count})."
        const val PAIRING_CODE = "Kod parowania ma 10 znaków: litery i cyfry. Myślniki i spacje nie mają znaczenia."
        const val PAIRING_CODE_CHARS = "Kod parowania zawiera tylko litery A–Z i cyfry."
        const val SERVER_ADDRESS = "Adres serwera zaczyna się od https://, np. https://too.danaco-group.pl."
        const val SUMMARY = "Popraw zaznaczone pola."
        const val SUMMARY_SINGLE = "Popraw zaznaczone pole."
        val CHARS = listOf("znak", "znaki", "znaków")
    }

    /** Forma rzeczownika dla liczby (1 znak, 2 znaki, 5 znaków, 22 znaki) — jak `forma()` w kliencie web. */
    fun form(n: Int, forms: List<String>): String {
        val b = kotlin.math.abs(n)
        if (b == 1) return forms[0]
        val j = b % 10
        val d = b % 100
        return if (j in 2..4 && (d < 12 || d > 14)) forms[1] else forms[2]
    }

    private fun numeral(n: Int) = "$n\u00A0${form(n, Texts.CHARS)}" // spacja niełamliwa jak typografia() w kliencie web

    fun required(w: String): String? = when {
        w.isEmpty() -> Texts.REQUIRED
        w.isBlank() -> Texts.ONLY_SPACES
        else -> null
    }

    fun length(w: String, min: Int, max: Int): String? {
        val count = w.trim().codePointCount(0, w.trim().length)
        return when {
            count == 0 -> null
            count < min -> Texts.TOO_SHORT.replace("{count}", numeral(min))
            count > max -> Texts.TOO_LONG.replace("{limitText}", numeral(max)).replace("{count}", count.toString())
            else -> null
        }
    }

    /** Kod parowania po usunięciu spacji i myślników, wielkimi literami. */
    fun cleanCode(w: String): String = w.replace(Regex("[\\s-]"), "").uppercase()

    fun pairingCode(w: String): String? {
        required(w)?.let { return it }
        val k = cleanCode(w)
        if (!k.matches(Regex("[A-Z0-9]+"))) return Texts.PAIRING_CODE_CHARS
        return if (k.length == 10) null else Texts.PAIRING_CODE
    }

    fun deviceName(w: String): String? = required(w) ?: length(w, 2, 60)

    /** Adres rdzenia: https:// z nazwą hosta; http:// dopuszczalne tylko dla adresów lokalnych (emulator, próby). */
    fun serverAddress(w: String): String? {
        required(w)?.let { return it }
        val s = w.trim()
        val local = Regex("^http://(127\\.0\\.0\\.1|localhost|10\\.0\\.2\\.2)(:\\d+)?(/.*)?$").matches(s)
        val secure = Regex("^https://[A-Za-z0-9.-]+(:\\d+)?(/.*)?$").matches(s)
        return if (secure || local) null else Texts.SERVER_ADDRESS
    }

    /** Błędy formularza parowania: pole → komunikat (tylko pola błędne), w kolejności pól na ekranie. */
    fun pairingForm(code: String, name: String, address: String): LinkedHashMap<String, String> {
        val result = LinkedHashMap<String, String>()
        pairingCode(code)?.let { result["code"] = it }
        deviceName(name)?.let { result["name"] = it }
        serverAddress(address)?.let { result["address"] = it }
        return result
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
