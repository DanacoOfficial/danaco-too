// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/messaging/SmsPolicy.kt
// Responsibility:   Implements SmsPolicy.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.messaging

import pl.danaco.too.client.SmsSend
import pl.danaco.too.contract.AutonomyLevel

/**
 * Kategorie. [lockedZero] = poziom 0 zablokowany w kodzie (nigdy wysyłki);
 * [needsConsent] = poziom domyślny 0, wysyłka możliwa tylko po osobnej zgodzie użytkownika na kategorię.
 */
enum class SmsCategory(val id: String, val defaultLevel: Int, val maxLevel: Int, val lockedZero: Boolean = false, val needsConsent: Boolean = false) {
    PERSONAL("personal_family", 1, 3),
    LOGISTICS("scheduling", 1, 3),
    RECEIPTS("acknowledgements", 1, 3),
    WORK("work_admin", 1, 2),
    LEGAL("clients_legal", 0, 1, needsConsent = true),
    FINANCE("finance", 0, 1, needsConsent = true),
    COMMITMENTS("commitments", 0, 1, needsConsent = true),
    ONE_TIME_CODES("one_time_codes", 0, 0, lockedZero = true),
    SPAM("spam", 0, 0, lockedZero = true),
    UNKNOWN_SENDER("unknown_sender", 0, 0, lockedZero = true),
    UNCERTAIN("uncertain", 0, 0, lockedZero = true),
    ;

    companion object {
        /** Nieznany identyfikator oznacza kategorię najbardziej restrykcyjną ([UNCERTAIN]). */
        fun fromId(id: String): SmsCategory = entries.firstOrNull { it.id == id } ?: UNCERTAIN
    }
}

/** Decyzja o poleceniu wysyłki SMS. */
sealed interface SmsDecision {
    /** Brak wysyłki — urządzenie odpowiada `refused` z powodem. */
    data class Refuse(val reason: String) : SmsDecision

    /** Poziom 1: projekt czeka na zatwierdzenie jednym dotknięciem; po zatwierdzeniu wysyłka po [delayMs]. */
    data class RequireApproval(val delayMs: Long) : SmsDecision

    /** Poziom 2: wysyłka automatyczna po [delayMs] z możliwością cofnięcia. */
    data class AutoSchedule(val delayMs: Long) : SmsDecision
}

/** Ustawienia lokalne wpływające na decyzję (urządzenie nigdy nie podnosi poziomu ponad polecenie rdzenia). */
data class SmsPolicySettings(
    val autonomy: AutonomyLevel,
    val consentedCategories: Set<String> = emptySet(),
    val gatewayEnabled: Boolean = true,
)

object SmsPolicy {
    const val MAX_AUTO_LENGTH: Int = 400
    const val DELAY_LEVEL_1_MS: Long = 10_000
    const val DELAY_LEVEL_2_MS: Long = 120_000

    private val phone = Regex("^\\+?[0-9 ()-]{3,20}$")

    fun isValidNumber(number: String): Boolean = phone.matches(number.trim())

    /**
     * Poziom efektywny = najmniejszy z: polecenia rdzenia, ustawienia urządzenia, limitu kategorii.
     * Poziom 3 nie jest stosowany na telefonie (działanie krytyczne wymaga potwierdzenia poza telefonem) — traktowany jak 2.
     */
    fun decide(command: SmsSend, settings: SmsPolicySettings): SmsDecision {
        if (!settings.gatewayEnabled) return SmsDecision.Refuse("Ten telefon nie ma włączonej roli bramki SMS.")
        if (!isValidNumber(command.to)) return SmsDecision.Refuse("Nieprawidłowy numer odbiorcy.")
        if (command.body.isBlank()) return SmsDecision.Refuse("Pusta treść wiadomości.")
        val category = SmsCategory.fromId(command.category)
        if (category.lockedZero) return SmsDecision.Refuse("Kategoria „${category.id}” jest zablokowana — SMS nigdy nie jest wysyłany.")
        if (category.needsConsent && category.id !in settings.consentedCategories) {
            return SmsDecision.Refuse("Kategoria „${category.id}” jest wyłączona bez osobnej zgody.")
        }
        var level = minOf(command.level, settings.autonomy.value, category.maxLevel, 2)
        if (level >= 2 && command.body.length > MAX_AUTO_LENGTH) level = 1
        return when (level) {
            2 -> SmsDecision.AutoSchedule(DELAY_LEVEL_2_MS)
            1 -> SmsDecision.RequireApproval(DELAY_LEVEL_1_MS)
            else -> SmsDecision.Refuse("Autonomia wyłączona (poziom 0) — tylko podsumowanie.")
        }
    }
}

/**
 * Filtr na urządzeniu: kody jednorazowe (OTP) i hasła nie opuszczają telefonu.
 * Dopasowanie obejmuje słowo-klucz i kod w DOWOLNEJ kolejności, także gdy kod jest w nowej linii
 * („Twój kod to:\n482913”) oraz zwroty angielskie („Use 482913 to log in”, „verification code”).
 * Filtr świadomie woli nadmiarowo zatrzymać treść na telefonie niż wypuścić kod.
 */
object SensitiveSmsFilter {
    // Słowa-klucze po polsku i angielsku. `[\s\S]` zamiast `.` — przechodzi przez nowe linie.
    private const val KW =
        "kod|code|haslo|hasło|pin|otp|passcode|token|autoryzac|potwierdz|weryfik|uwierzytelni|zaloguj|logowani|" +
            "login|log\\s?in|sign\\s?in|verif|ver?yf|one[-\\s]?time|jednorazow|security\\s?code|access\\s?code|2fa"

    private val patterns = listOf(
        // kod (4–8 cyfr) blisko słowa-klucza, w obie strony, przez nowe linie:
        Regex("\\b\\d{4,8}\\b[\\s\\S]{0,40}($KW)", RegexOption.IGNORE_CASE),
        Regex("($KW)[\\s\\S]{0,40}\\b\\d{4,8}\\b", RegexOption.IGNORE_CASE),
        // token alfanumeryczny po słowie-kluczu (np. „token: aB3xZ9”, „code = 7Kf2P”):
        Regex("($KW)[\\s:=]{0,8}[A-Za-z0-9]{4,12}\\b", RegexOption.IGNORE_CASE),
        // same zwroty „hasło jednorazowe / one-time password” bez cyfr:
        Regex("(one[-\\s]?time\\s+(password|code|pin)|hasł?o\\s+jednorazow|kod\\s+jednorazow)", RegexOption.IGNORE_CASE),
    )

    fun isSensitive(body: String): Boolean = patterns.any { it.containsMatchIn(body) }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
