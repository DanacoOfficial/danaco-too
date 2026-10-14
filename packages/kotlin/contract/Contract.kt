// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/contract.json i generate.mjs).
// Źródło: contracts/contract.json, contractVersion 0.1.0, hash 021de346d018d97e.
package pl.danaco.too.contract

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonElement

const val CONTRACT_VERSION: String = "0.1.0"
const val CONTRACT_HASH: String = "021de346d018d97e"

/** Stan koperty. */
@Serializable
enum class EnvelopeStatus(val value: String) {
    /** Komunikat poprawny. */
    @SerialName("ok") OK("ok"),
    /** Komunikat przyjęty, odpowiedź w toku. */
    @SerialName("pending") PENDING("pending"),
    /** Komunikat opisuje błąd; ładunek to ErrorPayload. */
    @SerialName("error") ERROR("error");
}

/** Poziom autonomii odpowiedzi (PC1 §5.3). */
@Serializable(with = AutonomyLevelSerializer::class)
enum class AutonomyLevel(val value: Int) {
    /** Wyłączone — tylko podsumowanie. */
    OFF(0),
    /** Projekt do zatwierdzenia jednym dotknięciem (domyślny). */
    APPROVE(1),
    /** Automatycznie według reguł (kategoria, okno godzin, limity). */
    RULES(2),
    /** Pełna autonomia dla wskazanych kontaktów; zmiana na ten poziom jest działaniem krytycznym. */
    FULL(3);

    companion object {
        fun fromValue(value: Int): AutonomyLevel = entries.first { it.value == value }
    }
}

object AutonomyLevelSerializer : KSerializer<AutonomyLevel> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("AutonomyLevel", PrimitiveKind.INT)
    override fun serialize(encoder: Encoder, value: AutonomyLevel) = encoder.encodeInt(value.value)
    override fun deserialize(decoder: Decoder): AutonomyLevel = AutonomyLevel.fromValue(decoder.decodeInt())
}

/** Stan zlecenia agenta w tle. */
@Serializable
enum class OrderState(val value: String) {
    /** W kolejce. */
    @SerialName("queued") QUEUED("queued"),
    /** W toku. */
    @SerialName("running") RUNNING("running"),
    /** Czeka na decyzję Danaco Official. */
    @SerialName("awaiting_decision") AWAITING_DECISION("awaiting_decision"),
    /** Zakończone powodzeniem. */
    @SerialName("completed") COMPLETED("completed"),
    /** Zakończone błędem. */
    @SerialName("failed") FAILED("failed"),
    /** Anulowane. */
    @SerialName("cancelled") CANCELLED("cancelled");
}

/** Rodzaj urządzenia klienckiego. */
@Serializable
enum class DeviceType(val value: String) {
    /** Telefon z Androidem. */
    @SerialName("android") ANDROID("android"),
    /** Komputer z Windows. */
    @SerialName("windows") WINDOWS("windows"),
    /** Rozszerzenie przeglądarki. */
    @SerialName("browser") BROWSER("browser");
}

/** Poziom zaufania urządzenia (ADR-12). */
@Serializable
enum class DeviceLevel(val value: String) {
    /** Telefon lub komputer. */
    @SerialName("full") FULL("full"),
    /** Rozszerzenie przeglądarki — bez działań krytycznych. */
    @SerialName("browser") BROWSER("browser");
}

/** Powód zakończenia odpowiedzi strumieniowej. */
@Serializable
enum class ChatEndReason(val value: String) {
    /** Odpowiedź zakończona normalnie. */
    @SerialName("complete") COMPLETE("complete"),
    /** Przerwana przez użytkownika. */
    @SerialName("interrupted") INTERRUPTED("interrupted"),
    /** Przerwana błędem. */
    @SerialName("failed") FAILED("failed");
}

/** Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE). */
@Serializable
data class Envelope(
    /** Typ zdarzenia w postaci obszar.czynnosc, np. chat.message. */
    val type: String,
    /** Unikalny identyfikator komunikatu (UUID); klucz idempotencji. */
    val id: String,
    /** Identyfikator sesji rozmowy lub połączenia. */
    val sessionId: String,
    /** Ładunek zależny od type; kształt opisuje sekcja events. */
    val payload: JsonElement,
    /** Stan komunikatu. */
    val status: EnvelopeStatus,
    /** Czas nadania, RFC 3339 w UTC. */
    val timestamp: String
)

/** Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). */
@Serializable
data class DeviceRegistration(
    /** Kod jednorazowy, 10 znaków. */
    val pairingCode: String,
    /** Nazwa urządzenia nadana przez użytkownika. */
    val deviceName: String,
    /** Rodzaj urządzenia. */
    val deviceType: DeviceType,
    /** Klucz publiczny urządzenia (Base64). */
    val publicKey: String,
    /** Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia. */
    val attestation: List<String>? = null
)

/** Odpowiedź rdzenia na udaną rejestrację. */
@Serializable
data class DeviceRegistered(
    /** Identyfikator urządzenia nadany przez rdzeń. */
    val deviceId: String,
    /** Poziom zaufania urządzenia. */
    val level: DeviceLevel,
    /** Wersja kontraktu obowiązująca w rdzeniu. */
    val contractVersion: String
)

/** Wiadomość użytkownika w rozmowie. */
@Serializable
data class ChatUserMessage(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Treść wiadomości (nie trafia do dziennika technicznego). */
    val text: String
)

/** Fragment odpowiedzi strumieniowej. */
@Serializable
data class ChatChunk(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Numer fragmentu od 0. */
    val index: Long,
    /** Fragment tekstu odpowiedzi. */
    val text: String
)

/** Zakończenie odpowiedzi strumieniowej. */
@Serializable
data class ChatEnd(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Powód zakończenia. */
    val reason: ChatEndReason,
    /** Liczba wysłanych fragmentów. */
    val chunks: Long
)

/** Ładunek koperty o statusie error (bez danych treści). */
@Serializable
data class ErrorPayload(
    /** Kod błędu z sekcji errors. */
    val code: String,
    /** Opis po polsku, bez danych treści wiadomości. */
    val message: String
)

/** Zdarzenia kontraktu: typ → (kierunek, nazwa typu ładunku). */
object ContractEvents {
    const val DEVICE_REGISTER: String = "device.register"
    const val DEVICE_REGISTERED: String = "device.registered"
    const val CHAT_MESSAGE: String = "chat.message"
    const val CHAT_CHUNK: String = "chat.chunk"
    const val CHAT_END: String = "chat.end"
    const val ERROR: String = "error"
}

/** Opis błędu kontraktu. */
data class ContractError(val code: String, val httpStatus: Int, val message: String)

object ContractErrors {
    val all: List<ContractError> = listOf(
        ContractError("E_BAD_REQUEST", 400, "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."),
        ContractError("E_UNAUTHORIZED", 401, "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."),
        ContractError("E_FORBIDDEN", 403, "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."),
        ContractError("E_NOT_FOUND", 404, "Nie znaleziono żądanego zasobu."),
        ContractError("E_PAIRING_CODE_INVALID", 403, "Kod rejestracji jest nieprawidłowy lub został już użyty."),
        ContractError("E_PAIRING_CODE_EXPIRED", 403, "Kod rejestracji wygasł (ważność 10 minut)."),
        ContractError("E_DEVICE_REVOKED", 403, "Urządzenie zostało odwołane; zarejestruj je ponownie."),
        ContractError("E_REPLAY", 409, "Powtórzony identyfikator lub nonce; żądanie odrzucone."),
        ContractError("E_RESUME_GAP", 409, "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."),
        ContractError("E_CONTRACT_VERSION", 426, "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."),
        ContractError("E_RATE_LIMITED", 429, "Zbyt wiele żądań; spróbuj ponownie za chwilę."),
        ContractError("E_EXTERNAL_ORIGIN_BLOCKED", 422, "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."),
        ContractError("E_MODEL_UNAVAILABLE", 503, "Model jest chwilowo niedostępny."),
        ContractError("E_INTERNAL", 500, "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym.")
    )

    fun byCode(code: String): ContractError? = all.firstOrNull { it.code == code }
}
