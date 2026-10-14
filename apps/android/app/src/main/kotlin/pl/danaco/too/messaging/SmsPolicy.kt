package pl.danaco.too.messaging

import pl.danaco.too.client.SmsSend
import pl.danaco.too.contract.AutonomyLevel

/**
 * Kategorie z PC1 §C5 (5.2). [lockedZero] = poziom 0 zablokowany w kodzie (nigdy wysyłki);
 * [needsConsent] = poziom domyślny 0, wysyłka możliwa tylko po osobnej zgodzie użytkownika na kategorię.
 */
enum class SmsCategory(val id: String, val defaultLevel: Int, val maxLevel: Int, val lockedZero: Boolean = false, val needsConsent: Boolean = false) {
    PERSONAL("osobiste", 1, 3),
    LOGISTICS("logistyka", 1, 3),
    RECEIPTS("potwierdzenia", 1, 3),
    WORK("praca", 1, 2),
    LEGAL("prawne", 0, 1, needsConsent = true),
    FINANCE("finanse", 0, 1, needsConsent = true),
    COMMITMENTS("zobowiazania", 0, 1, needsConsent = true),
    ONE_TIME_CODES("kody", 0, 0, lockedZero = true),
    SPAM("spam", 0, 0, lockedZero = true),
    UNKNOWN_SENDER("nieznany", 0, 0, lockedZero = true),
    UNCERTAIN("niepewne", 0, 0, lockedZero = true),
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

/** Filtr na urządzeniu: kody jednorazowe i hasła nie opuszczają telefonu (C5 5.2 pkt 1). */
object SensitiveSmsFilter {
    private val patterns = listOf(
        Regex("\\b\\d{4,8}\\b.{0,40}(kod|code|haslo|hasło|pin|autoryzac|potwierdz|weryfik)", RegexOption.IGNORE_CASE),
        Regex("(kod|code|haslo|hasło|pin|autoryzac|potwierdz|weryfik)[^\\n]{0,60}\\b\\d{4,8}\\b", RegexOption.IGNORE_CASE),
        Regex("(one[- ]time|jednorazow)", RegexOption.IGNORE_CASE),
    )

    fun isSensitive(body: String): Boolean = patterns.any { it.containsMatchIn(body) }
}
