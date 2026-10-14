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
) {
    companion object {
        /** Adres rdzenia z planu (C7: host too.danaco-group.pl, decyzja o hoście otwarta). */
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
