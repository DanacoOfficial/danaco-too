// @generated: nie edytuj ręcznie, zmiany wprowadza się w contracts/schemas/contract.json i tools/contracts/generate.mjs.
// Źródło: contracts/schemas/contract.json, contractVersion 0.6.0, hash 295a38c210beb6be.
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

const val CONTRACT_VERSION: String = "0.6.0"
const val CONTRACT_HASH: String = "295a38c210beb6be"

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

/** Poziom autonomii odpowiedzi. */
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

/** Rodzaj wpisu pamięci (ADR-7). */
@Serializable
enum class MemoryKind(val value: String) {
    /** Pamięć krótkoterminowa. */
    @SerialName("short_term") SHORT_TERM("short_term"),
    /** Pamięć długoterminowa (przegląd co 90 dni). */
    @SerialName("long_term") LONG_TERM("long_term"),
    /** Pamięć procesowa (reguły i nawyki). */
    @SerialName("process") PROCESS("process");
}

/** Stan zadania w kolejce (ADR-8). */
@Serializable
enum class JobState(val value: String) {
    /** Czeka na zatwierdzenie Danaco Official. */
    @SerialName("pending_approval") PENDING_APPROVAL("pending_approval"),
    /** W kolejce do wykonania (po opóźnieniu run_at). */
    @SerialName("queued") QUEUED("queued"),
    /** Wykonywane przez workera. */
    @SerialName("running") RUNNING("running"),
    /** Wykonane. */
    @SerialName("done") DONE("done"),
    /** Zakończone błędem bez ponowień. */
    @SerialName("failed") FAILED("failed"),
    /** Wyczerpane próby — na liście odłożonych. */
    @SerialName("deferred") DEFERRED("deferred"),
    /** Odrzucone przez użytkownika. */
    @SerialName("rejected") REJECTED("rejected");
}

/** Rodzaj dostępu w magazynie poświadczeń (schemat rozszerzalny). */
@Serializable
enum class CredentialKind(val value: String) {
    /** Hasło aplikacji skrzynki Stalwart (JMAP). */
    @SerialName("mail_app_password") MAIL_APP_PASSWORD("mail_app_password"),
    /** Tunel SSH do komputera: adres, użytkownik, klucz albo hasło. */
    @SerialName("computer_tunnel") COMPUTER_TUNNEL("computer_tunnel"),
    /** Hasło administratora serwera (polecenia z podwyższeniem uprawnień). */
    @SerialName("server_sudo") SERVER_SUDO("server_sudo"),
    /** Hasło odblokowujące sesję Code CLI. */
    @SerialName("session_password") SESSION_PASSWORD("session_password");
}

/** Stan dostępu w magazynie poświadczeń. */
@Serializable
enum class CredentialState(val value: String) {
    /** Aktywny — asystent może go używać. */
    @SerialName("active") ACTIVE("active"),
    /** Odwołany — wartość usunięta z magazynu poświadczeń. */
    @SerialName("revoked") REVOKED("revoked");
}

/** Sposób potwierdzenia działania krytycznego na urządzeniu. */
@Serializable
enum class ConfirmationMethod(val value: String) {
    /** Biometria urządzenia. */
    @SerialName("biometric") BIOMETRIC("biometric"),
    /** Hasło lub PIN urządzenia. */
    @SerialName("device_password") DEVICE_PASSWORD("device_password");
}

/** Miejsce wykonania narzędzia modelu (ADR-15 pkt 1–2): rdzeń wykonuje narzędzia server od razu, pozostałe przekazuje kopertą device.action do wskazanego urządzenia. */
@Serializable
enum class ToolTarget(val value: String) {
    /** Rdzeń/serwer: poczta, kalendarz, pamięć, agenci, zlecenia, polecenia exec przez broker. */
    @SerialName("server") SERVER("server"),
    /** Telefon: SMS, połączenia, powiadomienia, aplikacje, ustawienia, kontakty. */
    @SerialName("android") ANDROID("android"),
    /** Komputer: programy, pliki, schowek, wpisywanie, okna. */
    @SerialName("windows") WINDOWS("windows"),
    /** Przeglądarka: czytanie stron, klikanie, formularze, nawigacja, karty. */
    @SerialName("browser") BROWSER("browser");
}

/** Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE). */
@Serializable
data class Envelope(
    /** Typ zdarzenia w postaci obszar.czynnosc, np. chat.message. */
    val type: String,
    /** Unikalny identyfikator komunikatu (UUID); klucz idempotencji. */
    val id: String,
    /** Identyfikator sesji rozmowy lub połączenia; dla zdarzeń ogólnych: system. */
    val sessionId: String,
    /** Ładunek zależny od type; kształt opisuje sekcja events. */
    val payload: JsonElement,
    /** Stan komunikatu. */
    val status: EnvelopeStatus,
    /** Czas nadania, RFC 3339 w UTC. */
    val timestamp: String,
    /** Numer zdarzenia nadawany wyłącznie przez rdzeń; rosnący; podstawa wznowienia (lastEventId). */
    val seq: Long? = null,
    /** Identyfikator koperty polecenia, na które odpowiada zdarzenie. */
    val correlationId: String? = null
)

/** Pusty ładunek (żądanie lub odpowiedź bez pól). */
@Serializable
class Empty

/** Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). Żądanie musi być podpisane rejestrowanym kluczem (dowód posiadania). */
@Serializable
data class DeviceRegistration(
    /** Kod jednorazowy, 10 znaków. */
    val pairingCode: String,
    /** Nazwa urządzenia nadana przez użytkownika. */
    val deviceName: String,
    /** Rodzaj urządzenia. */
    val deviceType: DeviceType,
    /** Klucz publiczny Ed25519 urządzenia (32 bajty, Base64). */
    val publicKey: String,
    /** Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia. */
    val attestation: List<String>? = null
)

/** Odpowiedź rdzenia na udaną rejestrację lub odświeżenie klucza. */
@Serializable
data class DeviceRegistered(
    /** Identyfikator urządzenia nadany przez rdzeń. */
    val deviceId: String,
    /** Poziom zaufania urządzenia. */
    val level: DeviceLevel,
    /** Wersja kontraktu obowiązująca w rdzeniu. */
    val contractVersion: String
)

/** Kod rejestracji nowego urządzenia (wyświetlany raz; w bazie tylko skrót). */
@Serializable
data class PairingCodeCreated(
    /** Kod jednorazowy, 10 znaków. */
    val code: String,
    /** Wygaśnięcie kodu (10 minut). */
    val expiresAt: String
)

/** Odświeżenie klucza urządzenia: żądanie podpisane starym kluczem, dowód posiadania nowego w polu proof. */
@Serializable
data class KeyRotation(
    /** Nowy klucz publiczny Ed25519 (Base64). */
    val newPublicKey: String,
    /** Podpis nowym kluczem nad tekstem DANACO-TOO-KEY-V1, deviceId i newPublicKey rozdzielonymi znakiem nowego wiersza (Base64). */
    val proof: String
)

/** Wpis rejestru urządzeń (bez klucza publicznego). */
@Serializable
data class DeviceInfo(
    /** Identyfikator urządzenia. */
    val deviceId: String,
    /** Nazwa urządzenia. */
    val name: String,
    /** Rodzaj urządzenia. */
    val deviceType: DeviceType,
    /** Poziom zaufania. */
    val level: DeviceLevel,
    /** Czas rejestracji. */
    val createdAt: String,
    /** Ostatnie podpisane żądanie. */
    val lastSeen: String? = null,
    /** Czas odwołania; brak = aktywne. */
    val revokedAt: String? = null
)

/** Lista urządzeń. */
@Serializable
data class DeviceList(
    /** Urządzenia. */
    val items: List<DeviceInfo>
)

/** Założenie rozmowy. */
@Serializable
data class ConversationCreate(
    /** Tytuł rozmowy. */
    val title: String? = null
)

/** Rozmowa. */
@Serializable
data class ConversationInfo(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Tytuł rozmowy. */
    val title: String? = null,
    /** Czas założenia. */
    val createdAt: String,
    /** Czas ostatniej zmiany. */
    val updatedAt: String
)

/** Lista rozmów (od najnowszej). */
@Serializable
data class ConversationList(
    /** Rozmowy. */
    val items: List<ConversationInfo>
)

/** Wiadomość użytkownika w rozmowie. */
@Serializable
data class ChatUserMessage(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Treść wiadomości (nie trafia do dziennika technicznego ani audytowego). */
    val text: String
)

/** Ciało POST /api/conversations/{id}/messages (identyfikator rozmowy jest w ścieżce). */
@Serializable
data class SendMessage(
    /** Treść wiadomości (nie trafia do dziennika technicznego ani audytowego). */
    val text: String,
    /** Klucz idempotencji klienta; ponowienie z tym samym kluczem nie uruchamia drugiej odpowiedzi. */
    val clientId: String? = null
)

/** Potwierdzenie przyjęcia wiadomości; odpowiedź przychodzi strumieniem zdarzeń chat.chunk i chat.end. */
@Serializable
data class MessageAccepted(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Identyfikator zapisanej wiadomości. */
    val messageId: String,
    /** Prawda, gdy ta sama koperta (id) była już przyjęta; odpowiedź nie jest generowana drugi raz. */
    val duplicate: Boolean
)

/** Wiadomość z historii rozmowy. */
@Serializable
data class MessageInfo(
    /** Identyfikator wiadomości. */
    val messageId: String,
    /** Kolejny numer wiadomości w bazie (rosnący); kursor stronicowania. */
    val seq: Long,
    /** user, assistant lub system. */
    val role: String,
    /** Treść wiadomości. */
    val text: String,
    /** complete, interrupted lub failed. */
    val status: String,
    /** Czas zapisu. */
    val createdAt: String
)

/** Historia rozmowy (rosnąco po seq). */
@Serializable
data class MessageList(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Wiadomości. */
    val items: List<MessageInfo>,
    /** Prawda, gdy są dalsze wiadomości po ostatniej zwróconej. */
    val hasMore: Boolean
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

/** Zapis wpisu pamięci (osadzenie liczy rdzeń lokalnie). */
@Serializable
data class MemoryWrite(
    /** Rodzaj pamięci. */
    val kind: MemoryKind,
    /** Treść wpisu. */
    val text: String,
    /** Źródło wpisu (domyślnie user). */
    val source: String? = null,
    /** Pewność 0–1 (domyślnie 1). */
    val confidence: Double? = null,
    /** Klasa retencji (domyślnie zależna od rodzaju). */
    val retentionClass: String? = null
)

/** Zmiana wpisu pamięci; pominięte pola zostają bez zmian. */
@Serializable
data class MemoryUpdate(
    /** Nowa treść (osadzenie jest liczone ponownie). */
    val text: String? = null,
    /** Nowa pewność 0–1. */
    val confidence: Double? = null,
    /** Nowy rodzaj. */
    val kind: MemoryKind? = null
)

/** Wpis pamięci. */
@Serializable
data class MemoryItem(
    /** Identyfikator wpisu. */
    val id: String,
    /** Rodzaj pamięci. */
    val kind: MemoryKind,
    /** Treść wpisu. */
    val text: String,
    /** Źródło wpisu. */
    val source: String,
    /** Pewność 0–1. */
    val confidence: Double,
    /** Czas zapisu. */
    val createdAt: String,
    /** Odległość kosinusowa od zapytania (tylko w wyszukiwaniu; mniejsza = bliżej). */
    val distance: Double? = null
)

/** Wynik wyszukiwania lub listy pamięci. */
@Serializable
data class MemoryList(
    /** Wpisy od najtrafniejszego. */
    val items: List<MemoryItem>,
    /** semantic (indeks pgvector) albo text (zapas bez osadzeń). */
    val mode: String
)

/** Wynik usunięcia wpisu pamięci. */
@Serializable
data class MemoryDeleted(
    /** Identyfikator wpisu. */
    val id: String,
    /** Prawda: usunięcie twarde (bez cofnięcia). */
    val hard: Boolean,
    /** Identyfikator wpisu audytu do cofnięcia w ciągu 7 dni (audit.undo). */
    val undoAuditId: Long? = null
)

/** Nowe zadanie kolejki. */
@Serializable
data class JobCreate(
    /** Rodzaj zadania (obsługiwany przez workera). */
    val kind: String,
    /** Krótki opis bez treści wiadomości. */
    val title: String? = null,
    /** Prawda: zadanie czeka na zatwierdzenie (domyślnie fałsz). */
    val requiresApproval: Boolean? = null,
    /** Opóźnienie wykonania (od zatwierdzenia lub od utworzenia). */
    val delaySeconds: Long? = null,
    /** Parametry zadania. */
    val payload: JsonElement? = null,
    /** Liczba prób (domyślnie 5). */
    val maxAttempts: Long? = null
)

/** Zadanie kolejki. */
@Serializable
data class JobInfo(
    /** Numer zadania. */
    val id: Long,
    /** Rodzaj zadania. */
    val kind: String,
    /** Krótki opis. */
    val title: String? = null,
    /** Stan zadania. */
    val state: JobState,
    /** Najwcześniejszy czas wykonania. */
    val runAt: String,
    /** Liczba wykonanych prób. */
    val attempts: Long,
    /** Dozwolona liczba prób. */
    val maxAttempts: Long,
    /** Czas utworzenia. */
    val createdAt: String
)

/** Lista zadań kolejki (od najnowszego). */
@Serializable
data class JobList(
    /** Zadania. */
    val items: List<JobInfo>
)

/** Decyzja oczekująca lub rozstrzygnięta (mirror eksportu decyzji sesji administracyjnych). */
@Serializable
data class DecisionInfo(
    /** Identyfikator w postaci konto-sesja8:id decyzji. */
    val id: String,
    /** Rodzaj decyzji z eksportu (np. plan, point-acceptance, limit). */
    val kind: String,
    /** Tytuł. */
    val title: String,
    /** Streszczenie ≤ 300 znaków po redakcji sekretów. */
    val summary: String,
    /** pending, resolved lub withdrawn. */
    val state: String,
    /** Numer punktu planu. */
    val pointNr: Long? = null,
    /** Prawda: rozstrzygnięcie nieodwracalne (krytyczne). */
    val irreversible: Boolean,
    /** Konto sesji administracyjnej. */
    val account: String? = null,
    /** Miejsce (konfiguracja) sesji. */
    val place: String? = null,
    /** Tytuł sesji. */
    val sessionTitle: String? = null,
    /** Kiedy rdzeń po raz pierwszy zobaczył decyzję. */
    val firstSeenAt: String
)

/** Lista decyzji (oczekujące najpierw). */
@Serializable
data class DecisionList(
    /** Decyzje. */
    val items: List<DecisionInfo>
)

/** Wskazanie sesji, w której rozstrzyga się decyzję (wersja 1 eksportu: rdzeń tylko powiadamia i pokazuje). */
@Serializable
data class DecisionShown(
    /** Identyfikator decyzji. */
    val id: String,
    /** Konto sesji. */
    val account: String? = null,
    /** Identyfikator sesji. */
    val sessionId: String? = null,
    /** Miejsce sesji. */
    val place: String? = null,
    /** Numer punktu. */
    val pointNr: Long? = null,
    /** Polecenie do wpisania w oknie sesji (nadzor-akceptuj lub nadzor-odrzuc). */
    val instruction: String
)

/** Zlecenie agenta w tle (z eksportu work-orders). */
@Serializable
data class OrderInfo(
    /** Identyfikator zlecenia. */
    val id: String,
    /** Sesja zlecająca. */
    val sessionId: String? = null,
    /** Konto sesji. */
    val account: String? = null,
    /** Rola agenta. */
    val role: String? = null,
    /** Stan zlecenia (wartości OrderState lub z eksportu). */
    val state: String,
    /** Tytuł. */
    val title: String? = null,
    /** Dotychczasowy koszt w USD. */
    val costUsd: Double? = null
)

/** Lista zleceń. */
@Serializable
data class OrderList(
    /** Zlecenia. */
    val items: List<OrderInfo>
)

/** Uruchomienie agenta w tle (jedna lista parametrów wg części A §A4.13). */
@Serializable
data class AgentStart(
    /** Sesja zlecająca (domyślnie sesja rdzenia). */
    val sessionId: String? = null,
    /** Typ agenta (ogolny, planowanie, rozpoznanie, weryfikator, wykonawca). */
    val agentType: String,
    /** Pełne zadanie dla agenta (nie trafia do dziennika audytowego). */
    val task: String,
    /** Krótki opis. */
    val description: String? = null,
    /** Etykieta modelu. */
    val model: String? = null,
    /** Rola w zespole. */
    val role: String? = null,
    /** Effort modelu. */
    val effort: String? = null,
    /** Limit tur. */
    val maxTurns: Long? = null,
    /** Budżet w USD. */
    val budgetUsd: Double? = null,
    /** Ścieżki dozwolone do zapisu. */
    val writeScope: List<String>? = null,
    /** Drzewo robocze agenta. */
    val worktree: String? = null
)

/** Wiadomość do agenta w tle. */
@Serializable
data class AgentMessage(
    /** Treść wiadomości (nie trafia do dziennika audytowego). */
    val text: String
)

/** Stan agenta w tle. */
@Serializable
data class AgentInfo(
    /** Sesja zlecająca. */
    val sessionId: String,
    /** Numer agenta w sesji. */
    val number: Long,
    /** Stan agenta. */
    val state: String,
    /** Typ agenta. */
    val agentType: String? = null,
    /** Dotychczasowy koszt. */
    val costUsd: Double? = null,
    /** Parametry pominięte, bo adapter agentów ich jeszcze nie obsługuje. */
    val ignoredParams: List<String>? = null
)

/** Ustawienie autonomii kategorii (kategoria * = poziom domyślny). */
@Serializable
data class AutonomySetting(
    /** Kategoria. */
    val category: String,
    /** Ustawiony poziom. */
    val level: AutonomyLevel,
    /** Najwyższy dozwolony poziom; 0 = kategoria wyłączona w kodzie. */
    val lockedMaxLevel: Long,
    /** Opis kategorii. */
    val description: String
)

/** Ustawienia autonomii. */
@Serializable
data class AutonomyList(
    /** Poziom domyślny. */
    val defaultLevel: AutonomyLevel,
    /** Ustawienia kategorii. */
    val items: List<AutonomySetting>
)

/** Zmiana poziomu autonomii kategorii. */
@Serializable
data class AutonomyUpdate(
    /** Nowy poziom; 3 wymaga potwierdzenia biometrycznego (działanie krytyczne). */
    val level: AutonomyLevel
)

/** Wpis dziennika audytowego (bez treści). */
@Serializable
data class AuditEntry(
    /** Numer wpisu. */
    val id: Long,
    /** Czas. */
    val ts: String,
    /** device:id, admin:nazwa, rule:id lub system. */
    val actor: String,
    /** command, content lub system. */
    val plane: String,
    /** area.action. */
    val action: String,
    /** read, change lub critical. */
    val level: String,
    /** Skutek działania. */
    val result: String,
    /** Rozmowa, której dotyczy wpis. */
    val conversationId: String? = null,
    /** Prawda, gdy wpis ma token cofnięcia i nie został cofnięty. */
    val undoable: Boolean
)

/** Wpisy dziennika audytowego (od najnowszego). */
@Serializable
data class AuditList(
    /** Wpisy. */
    val items: List<AuditEntry>
)

/** Wyzwanie uwierzytelniające gniazdo WebSocket (ADR-12); odpowiedź to podpis nonce kluczem urządzenia. */
@Serializable
data class AuthChallenge(
    /** Jednorazowa wartość do podpisania. */
    val nonce: String,
    /** Czas na odpowiedź. */
    val expiresInSeconds: Long
)

/** Odpowiedź na wyzwanie: podpis Ed25519 nad tekstem DANACO-TOO-WS-V1, nonce i deviceId rozdzielonymi znakiem nowego wiersza. */
@Serializable
data class AuthResponse(
    /** Identyfikator urządzenia. */
    val deviceId: String,
    /** Podpis (Base64). */
    val signature: String,
    /** Ostatni odebrany seq — rdzeń wznawia od następnego zdarzenia. */
    val lastEventId: Long? = null
)

/** Gniazdo uwierzytelnione; strumień zdarzeń rozpoczęty. */
@Serializable
data class StreamReady(
    /** Identyfikator urządzenia. */
    val deviceId: String,
    /** Wersja kontraktu rdzenia. */
    val contractVersion: String,
    /** Aktualny numer zdarzenia rdzenia. */
    val lastSeq: Long,
    /** Prawda, gdy rdzeń odtwarza zaległe zdarzenia od lastEventId. */
    val resumed: Boolean
)

/** Stan rdzenia: odpowiedź na brak możliwości wznowienia (E_RESUME_GAP) i na żądanie stanu. */
@Serializable
data class SystemSnapshot(
    /** Aktualny numer zdarzenia. */
    val lastSeq: Long,
    /** Decyzje oczekujące. */
    val pendingDecisions: Long,
    /** Zadania czekające na zatwierdzenie. */
    val pendingJobs: Long,
    /** Agenci pracujący. */
    val activeAgents: Long,
    /** Liczba rozmów. */
    val conversations: Long,
    /** Kolejka kont modelu i rotacja (bez sekretów): mode, available, total, queue, switches24h, recent. */
    val modelAccounts: JsonElement? = null
)

/** Powiadomienie dla klientów (bez treści wiadomości osób trzecich). */
@Serializable
data class Notification(
    /** decision, job, agent lub memory. */
    val kind: String,
    /** Tytuł powiadomienia. */
    val title: String,
    /** Identyfikator powiązanego zasobu. */
    val refId: String? = null
)

/** Wiadomość pocztowa z klasyfikacją (bez pełnej treści; fragment ograniczony, dla kodów jednorazowych brak). */
@Serializable
data class MailMessageInfo(
    /** Numer wiadomości w rdzeniu. */
    val id: Long,
    /** Skrzynka (dnaharnowicz, dnaharnowicz-com, dnaharnowicz-nah). */
    val account: String,
    /** Identyfikator wątku JMAP. */
    val threadId: String? = null,
    /** Adres nadawcy. */
    val sender: String,
    /** Nazwa nadawcy. */
    val senderName: String? = null,
    /** Temat. */
    val subject: String,
    /** Krótki fragment treści. */
    val snippet: String? = null,
    /** Czas odebrania. */
    val receivedAt: String,
    /** Nieprzeczytana. */
    val unread: Boolean,
    /** urgent, important, info lub noise. */
    val label: String,
    /** Kategoria autonomii. */
    val category: String,
    /** Pewność klasyfikacji 0–1. */
    val confidence: Double,
    /** Powody klasyfikacji. */
    val reasons: List<String>
)

/** Lista wiadomości (od najnowszej). */
@Serializable
data class MailList(
    /** Wiadomości. */
    val items: List<MailMessageInfo>
)

/** Ciało POST /api/mail/{id}/draft. */
@Serializable
data class MailDraftRequest(
    /** Wskazówka dla szkicu (do 300 znaków). */
    val instruction: String? = null
)

/** Szkic odpowiedzi albo informacja, że dla kategorii przygotowano tylko podsumowanie (state summary_only). */
@Serializable
data class MailDraftInfo(
    /** Numer szkicu. */
    val id: Long? = null,
    /** Numer wiadomości. */
    val messageId: Long,
    /** Skrzynka nadawcza. */
    val account: String? = null,
    /** Adresat. */
    val recipient: String? = null,
    /** Temat odpowiedzi. */
    val subject: String? = null,
    /** Treść szkicu. */
    val body: String? = null,
    /** Kategoria autonomii. */
    val category: String,
    /** Poziom autonomii 0–3. */
    val level: Long,
    /** Oznaczenie asystenta (poziomy 2–3). */
    val labeled: Boolean? = null,
    /** pending_approval, scheduled, sent, cancelled, failed, blocked lub summary_only. */
    val state: String,
    /** Zadanie wysyłki w kolejce. */
    val jobId: Long? = null,
    /** Czas utworzenia. */
    val createdAt: String? = null,
    /** Powód braku szkicu. */
    val reason: String? = null
)

/** Lista szkiców (od najnowszego). */
@Serializable
data class MailDraftList(
    /** Szkice. */
    val items: List<MailDraftInfo>
)

/** Streszczenie wątku wiadomości; treść pobiera rdzeń przez JMAP, klient podaje tylko numer wiadomości. */
@Serializable
data class MailSummary(
    /** Numer wiadomości. */
    val messageId: Long,
    /** Temat wiadomości. */
    val subject: String,
    /** Adres nadawcy. */
    val sender: String,
    /** Streszczenie (najwyżej 3000 znaków) albo fragment wiadomości. */
    val summary: String,
    /** model (streszczenie modelu) albo snippet (fragment wiadomości, gdy model jest niedostępny). */
    val source: String
)

/** Wydarzenie kalendarza. */
@Serializable
data class CalendarEventInfo(
    /** UID wydarzenia. */
    val uid: String,
    /** Początek. */
    val start: String,
    /** Koniec. */
    val end: String,
    /** Tytuł. */
    val summary: String,
    /** Wydarzenie całodniowe. */
    val allDay: Boolean
)

/** Wydarzenia kalendarza (parametry od, do, limit). */
@Serializable
data class CalendarEventList(
    /** Wydarzenia. */
    val items: List<CalendarEventInfo>
)

/** Ciało POST /api/calendar/proposal. */
@Serializable
data class CalendarProposalRequest(
    /** Temat spotkania. */
    val subject: String,
    /** Czas trwania 5–480 minut. */
    val durationMinutes: Long,
    /** Początek okna (domyślnie teraz). */
    val windowStart: String? = null,
    /** Koniec okna (domyślnie +7 dni). */
    val windowEnd: String? = null,
    /** Liczba propozycji (domyślnie 3). */
    val count: Long? = null
)

/** Wolne okno czasu. */
@Serializable
data class CalendarSlot(
    /** Początek. */
    val start: String,
    /** Koniec. */
    val end: String
)

/** Propozycja terminów z gotowym tekstem odpowiedzi. */
@Serializable
data class CalendarProposal(
    /** Temat. */
    val subject: String,
    /** Wolne okna w godzinach pracy. */
    val slots: List<CalendarSlot>,
    /** Tekst propozycji. */
    val text: String
)

/** Kontekst „co dzieje się teraz”: kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia. */
@Serializable
data class ContextSnapshot(
    /** Czas wygenerowania. */
    val generatedAt: String,
    /** Trwające i najbliższe 24 godziny wydarzenia. */
    val calendar: JsonElement,
    /** Liczby nieprzeczytanych (poczta, telefon) i pilne wiadomości. */
    val unread: JsonElement,
    /** Decyzje czekające na Danaco Official. */
    val openDecisions: Long,
    /** Zadania czekające na zatwierdzenie. */
    val pendingApprovals: Long
)

/** Zdarzenie telefonu z Androida. */
@Serializable
data class PhoneEventIn(
    /** Identyfikator zdarzenia z telefonu (idempotencja). */
    val externalId: String,
    /** sms lub missed_call. */
    val kind: String,
    /** Numer rozmówcy. */
    val peer: String,
    /** Nazwa kontaktu. */
    val peerName: String? = null,
    /** Treść SMS (nie jest zapisywana w całości). */
    val text: String? = null,
    /** Czas zdarzenia. */
    val occurredAt: String? = null
)

/** Ciało POST /api/phone/events (do 50 zdarzeń). */
@Serializable
data class PhoneEventsRequest(
    /** Zdarzenia. */
    val events: List<PhoneEventIn>
)

/** Zdarzenie telefonu po klasyfikacji. */
@Serializable
data class PhoneEventInfo(
    /** Numer. */
    val id: Long,
    /** Identyfikator z telefonu. */
    val externalId: String,
    /** sms lub missed_call. */
    val kind: String,
    /** Rozmówca. */
    val peer: String,
    /** Krótki fragment SMS. */
    val snippet: String? = null,
    /** Czas zdarzenia. */
    val occurredAt: String,
    /** urgent, important, info lub noise. */
    val label: String,
    /** Kategoria autonomii. */
    val category: String,
    /** Pewność 0–1. */
    val confidence: Double,
    /** Wysłano powiadomienie. */
    val notified: Boolean
)

/** Wynik przyjęcia zdarzeń telefonu. */
@Serializable
data class PhoneEventsResult(
    /** Przyjęte. */
    val accepted: Long,
    /** Pominięte duplikaty. */
    val duplicates: Long,
    /** Przyjęte zdarzenia. */
    val items: List<PhoneEventInfo>
)

/** Zmiana stanu zadania kolejki. */
@Serializable
data class QueueChanged(
    /** Numer zadania. */
    val jobId: Long,
    /** Nowy stan. */
    val state: JobState
)

/** Sygnał żywotności połączenia (co 10 s; nie jest buforowany do wznowienia). */
@Serializable
data class Heartbeat(
    /** Czas rdzenia. */
    val time: String
)

/** Odpowiedź punktu zdrowia (bez danych wrażliwych, dostępna bez podpisu). */
@Serializable
data class HealthStatus(
    /** ok, gdy proces rdzenia działa. */
    val status: String,
    /** Wersja rdzenia. */
    val version: String,
    /** Skrót commita wydania. */
    val sha: String
)

/** Ładunek koperty o statusie error (bez danych treści). */
@Serializable
data class ErrorPayload(
    /** Kod błędu z sekcji errors. */
    val code: String,
    /** Opis po polsku, bez danych treści wiadomości. */
    val message: String
)

/** Wynik przerwania trwającej odpowiedzi modelu. */
@Serializable
data class ChatCancelled(
    /** Identyfikator rozmowy. */
    val conversationId: String,
    /** Prawda: odpowiedź trwała i została przerwana (koniec strumienia: chat.end z powodem interrupted). */
    val cancelled: Boolean
)

/** Zużycie i koszt modelu w okresie (z wyniku procesu modelu, bez treści). */
@Serializable
data class UsageSummary(
    /** Długość okresu w dniach. */
    val days: Long,
    /** Liczba odpowiedzi modelu. */
    val calls: Long,
    /** Tokeny wejścia. */
    val inputTokens: Long,
    /** Tokeny wyjścia. */
    val outputTokens: Long,
    /** Tokeny odczytane z pamięci podręcznej. */
    val cacheReadTokens: Long,
    /** Tokeny zapisane do pamięci podręcznej. */
    val cacheWriteTokens: Long,
    /** Łączny koszt w USD. */
    val costUsd: Double
)

/** Agenci w tle wskazanej sesji. */
@Serializable
data class AgentList(
    /** Agenci sesji. */
    val items: List<AgentInfo>
)

/** Wynik rozpoznawania mowy (pl-PL). */
@Serializable
data class VoiceTranscript(
    /** Rozpoznany tekst. */
    val text: String,
    /** Język rozpoznawania. */
    val language: String,
    /** Liczba segmentów wyniku. */
    val segments: Long,
    /** Pewność pierwszego segmentu 0–1. */
    val confidence: Double? = null
)

/** Żądanie syntezy mowy. */
@Serializable
data class VoiceSpeak(
    /** Tekst do odczytania (do 4800 bajtów). */
    val text: String,
    /** Tempo mowy 0,25–2,0 (domyślnie 1,0). */
    val speakingRate: Double? = null,
    /** Nazwa głosu (domyślnie z konfiguracji rdzenia). */
    val voice: String? = null
)

/** Dźwięk z syntezy mowy. */
@Serializable
data class VoiceAudio(
    /** Dźwięk Ogg/Opus zakodowany w base64. */
    val audio: String,
    /** audio/ogg (kodek Opus). */
    val mimeType: String,
    /** Rozmiar dźwięku w bajtach przed kodowaniem. */
    val bytes: Long
)

/** Potwierdzenie działania krytycznego z urządzenia: podpis kluczem urządzenia składany po biometrii albo haśle urządzenia. Podpisywany tekst: DANACO-TOO-CONFIRM-V1, deviceId, działanie, SHA-256 kanonicznego ciała bez pola confirmation, signedAt (znaki nowego wiersza między polami). */
@Serializable
data class CredentialConfirmation(
    /** Sposób potwierdzenia na urządzeniu. */
    val method: ConfirmationMethod,
    /** Czas Unix (sekundy) podpisania; okno ±120 s. */
    val signedAt: Long,
    /** Podpis Ed25519 (Base64, 64 bajty) kluczem urządzenia. */
    val signature: String
)

/** Ciało żądania DELETE /api/memory/{id}. Przy usunięciu miękkim ciało jest puste. Usunięcie twarde (parametr hard=1) jest nieodwracalne i wymaga pola confirmation podpisanego nad kanonicznym ciałem {"id": <id wpisu>, "hard": true} (działanie podpisu: memory.delete_hard). */
@Serializable
data class MemoryDeleteRequest(
    /** Wymagane przy hard=1; podpis nad {id, hard:true}. */
    val confirmation: CredentialConfirmation? = null
)

/** Żądanie dodania dostępu do magazynu poświadczeń. secret zależy od rodzaju: mail_app_password {password, user?}; computer_tunnel {host, user, port?, privateKey albo password}; server_sudo {server, password, sshTarget?}; session_password {password}. */
@Serializable
data class CredentialCreate(
    /** Rodzaj dostępu. */
    val kind: CredentialKind,
    /** Nazwa dostępu (skrzynka, komputer, serwer, sesja); unikalna wśród aktywnych danego rodzaju. */
    val name: String,
    /** Wartości sekretne wg rodzaju; nigdy nie wracają w odpowiedziach. */
    val secret: JsonElement,
    /** Potwierdzenie krytyczne z urządzenia. */
    val confirmation: CredentialConfirmation
)

/** Opis dostępu w magazynie poświadczeń — bez wartości sekretów. */
@Serializable
data class CredentialInfo(
    /** Identyfikator dostępu (UUID). */
    val id: String,
    /** Rodzaj dostępu. */
    val kind: CredentialKind,
    /** Nazwa dostępu. */
    val name: String,
    /** Jawny zakres: np. {mailbox}, {host, user, port, auth}, {server}, {}. */
    val scope: JsonElement,
    /** Stan dostępu. */
    val state: CredentialState,
    /** Czas dodania. */
    val createdAt: String,
    /** Czas odwołania. */
    val revokedAt: String? = null,
    /** Czas ostatniego użycia przez asystenta. */
    val lastUsedAt: String? = null
)

/** Lista dostępów (aktywne i odwołane, od najnowszych). */
@Serializable
data class CredentialList(
    /** Dostępy. */
    val items: List<CredentialInfo>
)

/** Wynik sprawdzenia dostępu. */
@Serializable
data class CredentialCheckResult(
    /** Identyfikator dostępu. */
    val id: String,
    /** Prawda: dostęp działa. */
    val ok: Boolean,
    /** Sposób potwierdzenia działania (jmap, ssh, sudo_nopasswd, sudo_password, stored) albo failed. */
    val mode: String,
    /** Kod przyczyny porażki (auth_failed, unreachable, ssh_failed, sudo_failed, timeout) — bez szczegółów poświadczeń. */
    val reason: String? = null,
    /** Czas sprawdzenia. */
    val checkedAt: String
)

/** Polecenie wykonania narzędzia na urządzeniu (rdzeń → urządzenie). Rdzeń wysyła je tylko w efekcie polecenia Danaco Official (tura Danaco Official); nigdy na skutek przychodzącej treści osób trzecich (ADR-15 pkt 5). */
@Serializable
data class DeviceAction(
    /** Identyfikator działania; urządzenie odsyła go w device.action.result. */
    val actionId: String,
    /** Nazwa narzędzia z rejestru (sekcja tools). */
    val tool: String,
    /** Argumenty zgodne ze schematem narzędzia (argsSchema). */
    val args: JsonElement,
    /** Urządzenie docelowe; domyślnie urządzenie rozpoczynające turę. */
    val deviceId: String? = null
)

/** Wynik wykonania narzędzia na urządzeniu (urządzenie → rdzeń). */
@Serializable
data class DeviceActionResult(
    /** Identyfikator działania z device.action. */
    val actionId: String,
    /** Prawda: narzędzie wykonane pomyślnie. */
    val ok: Boolean,
    /** Wynik narzędzia (kształt opisuje pole result rejestru). */
    val result: JsonElement? = null,
    /** Opis błędu, gdy ok = false (bez danych wrażliwych). */
    val error: String? = null
)

/** Zdarzenia kontraktu: typ → (kierunek, nazwa typu ładunku). */
object ContractEvents {
    const val DEVICE_REGISTER: String = "device.register"
    const val DEVICE_REGISTERED: String = "device.registered"
    const val DEVICE_PAIR_START: String = "device.pair_start"
    const val DEVICE_LIST: String = "device.list"
    const val DEVICE_KEY_ROTATE: String = "device.key_rotate"
    const val DEVICE_REVOKE: String = "device.revoke"
    const val DEVICE_RESULT: String = "device.result"
    const val CONVERSATION_CREATE: String = "conversation.create"
    const val CONVERSATION_LIST: String = "conversation.list"
    const val CONVERSATION_HISTORY: String = "conversation.history"
    const val CONVERSATION_SEND: String = "conversation.send"
    const val CHAT_MESSAGE: String = "chat.message"
    const val CHAT_CHUNK: String = "chat.chunk"
    const val CHAT_END: String = "chat.end"
    const val MEMORY_WRITE: String = "memory.write"
    const val MEMORY_UPDATE: String = "memory.update"
    const val MEMORY_SEARCH: String = "memory.search"
    const val MEMORY_DELETE: String = "memory.delete"
    const val QUEUE_LIST: String = "queue.list"
    const val QUEUE_ENQUEUE: String = "queue.enqueue"
    const val QUEUE_APPROVE: String = "queue.approve"
    const val QUEUE_REJECT: String = "queue.reject"
    const val QUEUE_CHANGED: String = "queue.changed"
    const val DECISIONS_LIST: String = "decisions.list"
    const val DECISIONS_SHOW: String = "decisions.show"
    const val DECISIONS_REFRESH: String = "decisions.refresh"
    const val DECISIONS_PENDING: String = "decisions.pending"
    const val ORDERS_LIST: String = "orders.list"
    const val AGENTS_START: String = "agents.start"
    const val AGENTS_STATUS: String = "agents.status"
    const val AGENTS_MESSAGE: String = "agents.message"
    const val AGENTS_STOP: String = "agents.stop"
    const val AGENTS_STATE: String = "agents.state"
    const val NOTIFY_CREATED: String = "notify.created"
    const val AUTONOMY_LIST: String = "autonomy.list"
    const val AUTONOMY_UPDATE: String = "autonomy.update"
    const val MAIL_LIST: String = "mail.list"
    const val MAIL_SYNC: String = "mail.sync"
    const val MAIL_DRAFT: String = "mail.draft"
    const val MAIL_DRAFT_LIST: String = "mail.draft_list"
    const val MAIL_SUMMARY: String = "mail.summary"
    const val CALENDAR_LIST: String = "calendar.list"
    const val CALENDAR_SYNC: String = "calendar.sync"
    const val CALENDAR_PROPOSE: String = "calendar.propose"
    const val CONTEXT_GET: String = "context.get"
    const val PHONE_EVENT: String = "phone.event"
    const val AUDIT_LIST: String = "audit.list"
    const val AUDIT_UNDO: String = "audit.undo"
    const val SYSTEM_SNAPSHOT: String = "system.snapshot"
    const val SYSTEM_HEARTBEAT: String = "system.heartbeat"
    const val SYSTEM_HEALTH: String = "system.health"
    const val STREAM_OPEN: String = "stream.open"
    const val AUTH_CHALLENGE: String = "auth.challenge"
    const val AUTH_RESPONSE: String = "auth.response"
    const val STREAM_READY: String = "stream.ready"
    const val ERROR: String = "error"
    const val CHAT_CANCEL: String = "chat.cancel"
    const val USAGE_SUMMARY: String = "usage.summary"
    const val MEMORY_REVIEW_LIST: String = "memory.review_list"
    const val MEMORY_REVIEW_CONFIRM: String = "memory.review_confirm"
    const val AGENTS_LIST: String = "agents.list"
    const val VOICE_STT: String = "voice.stt"
    const val VOICE_TTS: String = "voice.tts"
    const val ACCESS_LIST: String = "access.list"
    const val ACCESS_ADD: String = "access.add"
    const val ACCESS_REVOKE: String = "access.revoke"
    const val ACCESS_CHECK: String = "access.check"
    const val ACCESS_CHANGED: String = "access.changed"
    const val DEVICE_ACTION: String = "device.action"
    const val DEVICE_ACTION_RESULT: String = "device.action.result"
}

/** Opis błędu kontraktu. */
data class ContractError(val code: String, val httpStatus: Int, val message: String)

object ContractErrors {
    val all: List<ContractError> = listOf(
        ContractError("E_BAD_REQUEST", 400, "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."),
        ContractError("E_UNAUTHORIZED", 401, "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."),
        ContractError("E_FORBIDDEN", 403, "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."),
        ContractError("E_NOT_FOUND", 404, "Nie znaleziono żądanego zasobu."),
        ContractError("E_CONFLICT", 409, "Działanie niemożliwe w obecnym stanie zasobu."),
        ContractError("E_PAIRING_CODE_INVALID", 403, "Kod rejestracji jest nieprawidłowy lub został już użyty."),
        ContractError("E_PAIRING_CODE_EXPIRED", 403, "Kod rejestracji wygasł (ważność 10 minut)."),
        ContractError("E_DEVICE_REVOKED", 403, "Urządzenie zostało odwołane; zarejestruj je ponownie."),
        ContractError("E_REPLAY", 409, "Powtórzony identyfikator lub nonce; żądanie odrzucone."),
        ContractError("E_RESUME_GAP", 409, "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."),
        ContractError("E_CONTRACT_VERSION", 426, "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."),
        ContractError("E_RATE_LIMITED", 429, "Zbyt wiele żądań; spróbuj ponownie za chwilę."),
        ContractError("E_EXTERNAL_ORIGIN_BLOCKED", 422, "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."),
        ContractError("E_MODEL_UNAVAILABLE", 503, "Model jest chwilowo niedostępny."),
        ContractError("E_AGENT_UNAVAILABLE", 503, "Agenci w tle są niedostępni lub odrzucili zlecenie."),
        ContractError("E_INTEGRATION_UNAVAILABLE", 503, "Usługa zewnętrzna (poczta JMAP albo kalendarz CalDAV) jest niedostępna lub nieskonfigurowana."),
        ContractError("E_VOICE_UNAVAILABLE", 503, "Usługa mowy jest niedostępna lub nie jest skonfigurowana."),
        ContractError("E_DATABASE_UNAVAILABLE", 503, "Baza danych rdzenia jest niedostępna."),
        ContractError("E_CONFIRMATION_REQUIRED", 403, "Działanie krytyczne wymaga potwierdzenia z urządzenia (biometria albo hasło urządzenia); brak lub zły podpis potwierdzenia."),
        ContractError("E_CREDENTIAL_REVOKED", 409, "Dostęp został odwołany i nie może być użyty ani sprawdzony."),
        ContractError("E_CREDENTIAL_KEY_UNAVAILABLE", 503, "Sejf dostępów jest niedostępny: brak lub nieprawidłowy klucz szyfrujący na serwerze."),
        ContractError("E_INTERNAL", 500, "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym.")
    )

    fun byCode(code: String): ContractError? = all.firstOrNull { it.code == code }
}
