// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/domain/Models.kt
// Responsibility:   Implements Models.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.domain

import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.contract.OrderState

/** Autor wiadomości w rozmowie. */
enum class MessageRole { USER, ASSISTANT }

/** Stan wiadomości w widoku rozmowy. */
enum class MessageStatus {
    /** Wiadomość użytkownika wysyłana. */
    SENDING,

    /** Wiadomość użytkownika czeka w kolejce offline. */
    QUEUED,

    /** Wiadomość użytkownika przyjęta przez transport. */
    SENT,

    /** Odpowiedź w toku (strumień). */
    STREAMING,

    /** Odpowiedź zakończona. */
    COMPLETE,

    /** Odpowiedź przerwana przez użytkownika. */
    INTERRUPTED,

    /** Wysyłka lub odpowiedź zakończona błędem. */
    FAILED,
}

data class ChatMessage(
    val id: String,
    val role: MessageRole,
    val text: String,
    val status: MessageStatus,
)

/** Wynik wysłania wiadomości przez repozytorium. */
sealed interface SendResult {
    data object Sent : SendResult

    data object Queued : SendResult

    data class Rejected(val reason: String) : SendResult
}

/** Opcja decyzji z eksportu. */
data class DecisionOption(val label: String, val note: String)

/** Sprawa czekająca na Danaco Official (eksport `watch`). */
data class Decision(
    val id: String,
    val title: String,
    val summary: String,
    val options: List<DecisionOption>,
    val state: OrderState,
)

/** Rodzaj wpisu pamięci (makieta too-04). */
enum class MemoryKind { SHORT, LONG, PROCESS }

data class MemoryEntry(
    val id: String,
    val title: String,
    val detail: String,
    val kind: MemoryKind,
    val source: String,
)

/** Ustawienia aplikacji. */
data class AppSettings(
    val coreUrl: String = DEFAULT_CORE_URL,
    val autonomy: AutonomyLevel = AutonomyLevel.APPROVE,
    val useMockCore: Boolean = false,
    /** Utrzymuj połączenie z rdzeniem w usłudze pierwszoplanowej. */
    val keepConnected: Boolean = true,
    /** Ten telefon jest bramką SMS (rola `sms_gateway`, decyzja „SMS: telefon jako jedyna bramka”). */
    val smsGatewayEnabled: Boolean = true,
    /** Kategorie wyłączone domyślnie, na które użytkownik udzielił osobnej zgody. */
    val smsConsentCategories: Set<String> = emptySet(),
    val doNotDisturb: Boolean = false,
    val quietHoursEnabled: Boolean = true,
    val quietStartMinutes: Int = 22 * 60,
    val quietEndMinutes: Int = 6 * 60,
    val urgentPassesQuiet: Boolean = true,
    val quickQuietUntilEpochMs: Long = 0,
    /** Przypomnienie o nieodebranym połączeniu (powiadomienie i głos) po tylu minutach; 0 = wyłączone. */
    val missedCallReminderMinutes: Int = 15,
    val speakReminders: Boolean = true,
) {
    companion object {
        /** Adres rdzenia: host too.danaco-group.pl. */
        const val DEFAULT_CORE_URL: String = "https://too.danaco-group.pl"
    }
}

/** Sprawdza, czy tekst jest poprawnym adresem rdzenia (http lub https, z hostem). */
fun isValidCoreUrl(text: String): Boolean {
    val trimmed = text.trim()
    val uri = runCatching { java.net.URI(trimmed) }.getOrNull() ?: return false
    val scheme = uri.scheme?.lowercase()
    return (scheme == "https" || scheme == "http") && !uri.host.isNullOrBlank() && uri.userInfo == null
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
