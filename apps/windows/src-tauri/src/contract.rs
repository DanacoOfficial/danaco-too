// @generated: nie edytuj ręcznie, zmiany wprowadza się w contracts/schemas/contract.json i tools/contracts/generate.mjs.
// Źródło: contracts/schemas/contract.json, contractVersion 0.6.0, hash 295a38c210beb6be.
#![allow(dead_code)]

use serde::{Deserialize, Serialize};

pub const CONTRACT_VERSION: &str = "0.6.0";
pub const CONTRACT_HASH: &str = "295a38c210beb6be";

/// Stan koperty.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EnvelopeStatus {
    /// Komunikat poprawny.
    #[serde(rename = "ok")]
    Ok,
    /// Komunikat przyjęty, odpowiedź w toku.
    #[serde(rename = "pending")]
    Pending,
    /// Komunikat opisuje błąd; ładunek to ErrorPayload.
    #[serde(rename = "error")]
    Error,
}

/// Poziom autonomii odpowiedzi.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutonomyLevel {
    /// Wyłączone — tylko podsumowanie.
    Off = 0,
    /// Projekt do zatwierdzenia jednym dotknięciem (domyślny).
    Approve = 1,
    /// Automatycznie według reguł (kategoria, okno godzin, limity).
    Rules = 2,
    /// Pełna autonomia dla wskazanych kontaktów; zmiana na ten poziom jest działaniem krytycznym.
    Full = 3,
}

impl Serialize for AutonomyLevel {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_i64(*self as i64)
    }
}

impl<'de> Deserialize<'de> for AutonomyLevel {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = i64::deserialize(deserializer)?;
        match value {
            0 => Ok(AutonomyLevel::Off),
            1 => Ok(AutonomyLevel::Approve),
            2 => Ok(AutonomyLevel::Rules),
            3 => Ok(AutonomyLevel::Full),
            other => Err(serde::de::Error::custom(format!("nieznana wartość AutonomyLevel: {other}"))),
        }
    }
}

/// Stan zlecenia agenta w tle.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OrderState {
    /// W kolejce.
    #[serde(rename = "queued")]
    Queued,
    /// W toku.
    #[serde(rename = "running")]
    Running,
    /// Czeka na decyzję Danaco Official.
    #[serde(rename = "awaiting_decision")]
    AwaitingDecision,
    /// Zakończone powodzeniem.
    #[serde(rename = "completed")]
    Completed,
    /// Zakończone błędem.
    #[serde(rename = "failed")]
    Failed,
    /// Anulowane.
    #[serde(rename = "cancelled")]
    Cancelled,
}

/// Rodzaj urządzenia klienckiego.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeviceType {
    /// Telefon z Androidem.
    #[serde(rename = "android")]
    Android,
    /// Komputer z Windows.
    #[serde(rename = "windows")]
    Windows,
    /// Rozszerzenie przeglądarki.
    #[serde(rename = "browser")]
    Browser,
}

/// Poziom zaufania urządzenia (ADR-12).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeviceLevel {
    /// Telefon lub komputer.
    #[serde(rename = "full")]
    Full,
    /// Rozszerzenie przeglądarki — bez działań krytycznych.
    #[serde(rename = "browser")]
    Browser,
}

/// Powód zakończenia odpowiedzi strumieniowej.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ChatEndReason {
    /// Odpowiedź zakończona normalnie.
    #[serde(rename = "complete")]
    Complete,
    /// Przerwana przez użytkownika.
    #[serde(rename = "interrupted")]
    Interrupted,
    /// Przerwana błędem.
    #[serde(rename = "failed")]
    Failed,
}

/// Rodzaj wpisu pamięci (ADR-7).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MemoryKind {
    /// Pamięć krótkoterminowa.
    #[serde(rename = "short_term")]
    ShortTerm,
    /// Pamięć długoterminowa (przegląd co 90 dni).
    #[serde(rename = "long_term")]
    LongTerm,
    /// Pamięć procesowa (reguły i nawyki).
    #[serde(rename = "process")]
    Process,
}

/// Stan zadania w kolejce (ADR-8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum JobState {
    /// Czeka na zatwierdzenie Danaco Official.
    #[serde(rename = "pending_approval")]
    PendingApproval,
    /// W kolejce do wykonania (po opóźnieniu run_at).
    #[serde(rename = "queued")]
    Queued,
    /// Wykonywane przez workera.
    #[serde(rename = "running")]
    Running,
    /// Wykonane.
    #[serde(rename = "done")]
    Done,
    /// Zakończone błędem bez ponowień.
    #[serde(rename = "failed")]
    Failed,
    /// Wyczerpane próby — na liście odłożonych.
    #[serde(rename = "deferred")]
    Deferred,
    /// Odrzucone przez użytkownika.
    #[serde(rename = "rejected")]
    Rejected,
}

/// Rodzaj dostępu w magazynie poświadczeń (schemat rozszerzalny).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CredentialKind {
    /// Hasło aplikacji skrzynki Stalwart (JMAP).
    #[serde(rename = "mail_app_password")]
    MailAppPassword,
    /// Tunel SSH do komputera: adres, użytkownik, klucz albo hasło.
    #[serde(rename = "computer_tunnel")]
    ComputerTunnel,
    /// Hasło administratora serwera (polecenia z podwyższeniem uprawnień).
    #[serde(rename = "server_sudo")]
    ServerSudo,
    /// Hasło odblokowujące sesję Code CLI.
    #[serde(rename = "session_password")]
    SessionPassword,
}

/// Stan dostępu w magazynie poświadczeń.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CredentialState {
    /// Aktywny — asystent może go używać.
    #[serde(rename = "active")]
    Active,
    /// Odwołany — wartość usunięta z magazynu poświadczeń.
    #[serde(rename = "revoked")]
    Revoked,
}

/// Sposób potwierdzenia działania krytycznego na urządzeniu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ConfirmationMethod {
    /// Biometria urządzenia.
    #[serde(rename = "biometric")]
    Biometric,
    /// Hasło lub PIN urządzenia.
    #[serde(rename = "device_password")]
    DevicePassword,
}

/// Miejsce wykonania narzędzia modelu (ADR-15 pkt 1–2): rdzeń wykonuje narzędzia server od razu, pozostałe przekazuje kopertą device.action do wskazanego urządzenia.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ToolTarget {
    /// Rdzeń/serwer: poczta, kalendarz, pamięć, agenci, zlecenia, polecenia exec przez broker.
    #[serde(rename = "server")]
    Server,
    /// Telefon: SMS, połączenia, powiadomienia, aplikacje, ustawienia, kontakty.
    #[serde(rename = "android")]
    Android,
    /// Komputer: programy, pliki, schowek, wpisywanie, okna.
    #[serde(rename = "windows")]
    Windows,
    /// Przeglądarka: czytanie stron, klikanie, formularze, nawigacja, karty.
    #[serde(rename = "browser")]
    Browser,
}

/// Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Envelope {
    /// Typ zdarzenia w postaci obszar.czynnosc, np. chat.message.
    #[serde(rename = "type")]
    pub r#type: String,
    /// Unikalny identyfikator komunikatu (UUID); klucz idempotencji.
    #[serde(rename = "id")]
    pub id: String,
    /// Identyfikator sesji rozmowy lub połączenia; dla zdarzeń ogólnych: system.
    #[serde(rename = "sessionId")]
    pub session_id: String,
    /// Ładunek zależny od type; kształt opisuje sekcja events.
    #[serde(rename = "payload")]
    pub payload: serde_json::Value,
    /// Stan komunikatu.
    #[serde(rename = "status")]
    pub status: EnvelopeStatus,
    /// Czas nadania, RFC 3339 w UTC.
    #[serde(rename = "timestamp")]
    pub timestamp: String,
    /// Numer zdarzenia nadawany wyłącznie przez rdzeń; rosnący; podstawa wznowienia (lastEventId).
    #[serde(rename = "seq")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
    /// Identyfikator koperty polecenia, na które odpowiada zdarzenie.
    #[serde(rename = "correlationId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

/// Pusty ładunek (żądanie lub odpowiedź bez pól).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Empty {
}

/// Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). Żądanie musi być podpisane rejestrowanym kluczem (dowód posiadania).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceRegistration {
    /// Kod jednorazowy, 10 znaków.
    #[serde(rename = "pairingCode")]
    pub pairing_code: String,
    /// Nazwa urządzenia nadana przez użytkownika.
    #[serde(rename = "deviceName")]
    pub device_name: String,
    /// Rodzaj urządzenia.
    #[serde(rename = "deviceType")]
    pub device_type: DeviceType,
    /// Klucz publiczny Ed25519 urządzenia (32 bajty, Base64).
    #[serde(rename = "publicKey")]
    pub public_key: String,
    /// Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia.
    #[serde(rename = "attestation")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attestation: Option<Vec<String>>,
}

/// Odpowiedź rdzenia na udaną rejestrację lub odświeżenie klucza.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceRegistered {
    /// Identyfikator urządzenia nadany przez rdzeń.
    #[serde(rename = "deviceId")]
    pub device_id: String,
    /// Poziom zaufania urządzenia.
    #[serde(rename = "level")]
    pub level: DeviceLevel,
    /// Wersja kontraktu obowiązująca w rdzeniu.
    #[serde(rename = "contractVersion")]
    pub contract_version: String,
}

/// Kod rejestracji nowego urządzenia (wyświetlany raz; w bazie tylko skrót).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PairingCodeCreated {
    /// Kod jednorazowy, 10 znaków.
    #[serde(rename = "code")]
    pub code: String,
    /// Wygaśnięcie kodu (10 minut).
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
}

/// Odświeżenie klucza urządzenia: żądanie podpisane starym kluczem, dowód posiadania nowego w polu proof.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct KeyRotation {
    /// Nowy klucz publiczny Ed25519 (Base64).
    #[serde(rename = "newPublicKey")]
    pub new_public_key: String,
    /// Podpis nowym kluczem nad tekstem DANACO-TOO-KEY-V1, deviceId i newPublicKey rozdzielonymi znakiem nowego wiersza (Base64).
    #[serde(rename = "proof")]
    pub proof: String,
}

/// Wpis rejestru urządzeń (bez klucza publicznego).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceInfo {
    /// Identyfikator urządzenia.
    #[serde(rename = "deviceId")]
    pub device_id: String,
    /// Nazwa urządzenia.
    #[serde(rename = "name")]
    pub name: String,
    /// Rodzaj urządzenia.
    #[serde(rename = "deviceType")]
    pub device_type: DeviceType,
    /// Poziom zaufania.
    #[serde(rename = "level")]
    pub level: DeviceLevel,
    /// Czas rejestracji.
    #[serde(rename = "createdAt")]
    pub created_at: String,
    /// Ostatnie podpisane żądanie.
    #[serde(rename = "lastSeen")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen: Option<String>,
    /// Czas odwołania; brak = aktywne.
    #[serde(rename = "revokedAt")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revoked_at: Option<String>,
}

/// Lista urządzeń.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceList {
    /// Urządzenia.
    #[serde(rename = "items")]
    pub items: Vec<DeviceInfo>,
}

/// Założenie rozmowy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConversationCreate {
    /// Tytuł rozmowy.
    #[serde(rename = "title")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

/// Rozmowa.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConversationInfo {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Tytuł rozmowy.
    #[serde(rename = "title")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Czas założenia.
    #[serde(rename = "createdAt")]
    pub created_at: String,
    /// Czas ostatniej zmiany.
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

/// Lista rozmów (od najnowszej).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConversationList {
    /// Rozmowy.
    #[serde(rename = "items")]
    pub items: Vec<ConversationInfo>,
}

/// Wiadomość użytkownika w rozmowie.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatUserMessage {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).
    #[serde(rename = "text")]
    pub text: String,
}

/// Ciało POST /api/conversations/{id}/messages (identyfikator rozmowy jest w ścieżce).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SendMessage {
    /// Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).
    #[serde(rename = "text")]
    pub text: String,
    /// Klucz idempotencji klienta; ponowienie z tym samym kluczem nie uruchamia drugiej odpowiedzi.
    #[serde(rename = "clientId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
}

/// Potwierdzenie przyjęcia wiadomości; odpowiedź przychodzi strumieniem zdarzeń chat.chunk i chat.end.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MessageAccepted {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Identyfikator zapisanej wiadomości.
    #[serde(rename = "messageId")]
    pub message_id: String,
    /// Prawda, gdy ta sama koperta (id) była już przyjęta; odpowiedź nie jest generowana drugi raz.
    #[serde(rename = "duplicate")]
    pub duplicate: bool,
}

/// Wiadomość z historii rozmowy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MessageInfo {
    /// Identyfikator wiadomości.
    #[serde(rename = "messageId")]
    pub message_id: String,
    /// Kolejny numer wiadomości w bazie (rosnący); kursor stronicowania.
    #[serde(rename = "seq")]
    pub seq: i64,
    /// user, assistant lub system.
    #[serde(rename = "role")]
    pub role: String,
    /// Treść wiadomości.
    #[serde(rename = "text")]
    pub text: String,
    /// complete, interrupted lub failed.
    #[serde(rename = "status")]
    pub status: String,
    /// Czas zapisu.
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

/// Historia rozmowy (rosnąco po seq).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MessageList {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Wiadomości.
    #[serde(rename = "items")]
    pub items: Vec<MessageInfo>,
    /// Prawda, gdy są dalsze wiadomości po ostatniej zwróconej.
    #[serde(rename = "hasMore")]
    pub has_more: bool,
}

/// Fragment odpowiedzi strumieniowej.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatChunk {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Numer fragmentu od 0.
    #[serde(rename = "index")]
    pub index: i64,
    /// Fragment tekstu odpowiedzi.
    #[serde(rename = "text")]
    pub text: String,
}

/// Zakończenie odpowiedzi strumieniowej.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatEnd {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Powód zakończenia.
    #[serde(rename = "reason")]
    pub reason: ChatEndReason,
    /// Liczba wysłanych fragmentów.
    #[serde(rename = "chunks")]
    pub chunks: i64,
}

/// Zapis wpisu pamięci (osadzenie liczy rdzeń lokalnie).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryWrite {
    /// Rodzaj pamięci.
    #[serde(rename = "kind")]
    pub kind: MemoryKind,
    /// Treść wpisu.
    #[serde(rename = "text")]
    pub text: String,
    /// Źródło wpisu (domyślnie user).
    #[serde(rename = "source")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Pewność 0–1 (domyślnie 1).
    #[serde(rename = "confidence")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
    /// Klasa retencji (domyślnie zależna od rodzaju).
    #[serde(rename = "retentionClass")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retention_class: Option<String>,
}

/// Zmiana wpisu pamięci; pominięte pola zostają bez zmian.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryUpdate {
    /// Nowa treść (osadzenie jest liczone ponownie).
    #[serde(rename = "text")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Nowa pewność 0–1.
    #[serde(rename = "confidence")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
    /// Nowy rodzaj.
    #[serde(rename = "kind")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<MemoryKind>,
}

/// Wpis pamięci.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryItem {
    /// Identyfikator wpisu.
    #[serde(rename = "id")]
    pub id: String,
    /// Rodzaj pamięci.
    #[serde(rename = "kind")]
    pub kind: MemoryKind,
    /// Treść wpisu.
    #[serde(rename = "text")]
    pub text: String,
    /// Źródło wpisu.
    #[serde(rename = "source")]
    pub source: String,
    /// Pewność 0–1.
    #[serde(rename = "confidence")]
    pub confidence: f64,
    /// Czas zapisu.
    #[serde(rename = "createdAt")]
    pub created_at: String,
    /// Odległość kosinusowa od zapytania (tylko w wyszukiwaniu; mniejsza = bliżej).
    #[serde(rename = "distance")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance: Option<f64>,
}

/// Wynik wyszukiwania lub listy pamięci.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryList {
    /// Wpisy od najtrafniejszego.
    #[serde(rename = "items")]
    pub items: Vec<MemoryItem>,
    /// semantic (indeks pgvector) albo text (zapas bez osadzeń).
    #[serde(rename = "mode")]
    pub mode: String,
}

/// Wynik usunięcia wpisu pamięci.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryDeleted {
    /// Identyfikator wpisu.
    #[serde(rename = "id")]
    pub id: String,
    /// Prawda: usunięcie twarde (bez cofnięcia).
    #[serde(rename = "hard")]
    pub hard: bool,
    /// Identyfikator wpisu audytu do cofnięcia w ciągu 7 dni (audit.undo).
    #[serde(rename = "undoAuditId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undo_audit_id: Option<i64>,
}

/// Nowe zadanie kolejki.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JobCreate {
    /// Rodzaj zadania (obsługiwany przez workera).
    #[serde(rename = "kind")]
    pub kind: String,
    /// Krótki opis bez treści wiadomości.
    #[serde(rename = "title")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Prawda: zadanie czeka na zatwierdzenie (domyślnie fałsz).
    #[serde(rename = "requiresApproval")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requires_approval: Option<bool>,
    /// Opóźnienie wykonania (od zatwierdzenia lub od utworzenia).
    #[serde(rename = "delaySeconds")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delay_seconds: Option<i64>,
    /// Parametry zadania.
    #[serde(rename = "payload")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload: Option<serde_json::Value>,
    /// Liczba prób (domyślnie 5).
    #[serde(rename = "maxAttempts")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_attempts: Option<i64>,
}

/// Zadanie kolejki.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JobInfo {
    /// Numer zadania.
    #[serde(rename = "id")]
    pub id: i64,
    /// Rodzaj zadania.
    #[serde(rename = "kind")]
    pub kind: String,
    /// Krótki opis.
    #[serde(rename = "title")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Stan zadania.
    #[serde(rename = "state")]
    pub state: JobState,
    /// Najwcześniejszy czas wykonania.
    #[serde(rename = "runAt")]
    pub run_at: String,
    /// Liczba wykonanych prób.
    #[serde(rename = "attempts")]
    pub attempts: i64,
    /// Dozwolona liczba prób.
    #[serde(rename = "maxAttempts")]
    pub max_attempts: i64,
    /// Czas utworzenia.
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

/// Lista zadań kolejki (od najnowszego).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JobList {
    /// Zadania.
    #[serde(rename = "items")]
    pub items: Vec<JobInfo>,
}

/// Decyzja oczekująca lub rozstrzygnięta (mirror eksportu decyzji sesji administracyjnych).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DecisionInfo {
    /// Identyfikator w postaci konto-sesja8:id decyzji.
    #[serde(rename = "id")]
    pub id: String,
    /// Rodzaj decyzji z eksportu (np. plan, point-acceptance, limit).
    #[serde(rename = "kind")]
    pub kind: String,
    /// Tytuł.
    #[serde(rename = "title")]
    pub title: String,
    /// Streszczenie ≤ 300 znaków po redakcji sekretów.
    #[serde(rename = "summary")]
    pub summary: String,
    /// pending, resolved lub withdrawn.
    #[serde(rename = "state")]
    pub state: String,
    /// Numer punktu planu.
    #[serde(rename = "pointNr")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub point_nr: Option<i64>,
    /// Prawda: rozstrzygnięcie nieodwracalne (krytyczne).
    #[serde(rename = "irreversible")]
    pub irreversible: bool,
    /// Konto sesji administracyjnej.
    #[serde(rename = "account")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    /// Miejsce (konfiguracja) sesji.
    #[serde(rename = "place")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// Tytuł sesji.
    #[serde(rename = "sessionTitle")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_title: Option<String>,
    /// Kiedy rdzeń po raz pierwszy zobaczył decyzję.
    #[serde(rename = "firstSeenAt")]
    pub first_seen_at: String,
}

/// Lista decyzji (oczekujące najpierw).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DecisionList {
    /// Decyzje.
    #[serde(rename = "items")]
    pub items: Vec<DecisionInfo>,
}

/// Wskazanie sesji, w której rozstrzyga się decyzję (wersja 1 eksportu: rdzeń tylko powiadamia i pokazuje).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DecisionShown {
    /// Identyfikator decyzji.
    #[serde(rename = "id")]
    pub id: String,
    /// Konto sesji.
    #[serde(rename = "account")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    /// Identyfikator sesji.
    #[serde(rename = "sessionId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// Miejsce sesji.
    #[serde(rename = "place")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// Numer punktu.
    #[serde(rename = "pointNr")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub point_nr: Option<i64>,
    /// Polecenie do wpisania w oknie sesji (nadzor-akceptuj lub nadzor-odrzuc).
    #[serde(rename = "instruction")]
    pub instruction: String,
}

/// Zlecenie agenta w tle (z eksportu work-orders).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrderInfo {
    /// Identyfikator zlecenia.
    #[serde(rename = "id")]
    pub id: String,
    /// Sesja zlecająca.
    #[serde(rename = "sessionId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// Konto sesji.
    #[serde(rename = "account")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    /// Rola agenta.
    #[serde(rename = "role")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// Stan zlecenia (wartości OrderState lub z eksportu).
    #[serde(rename = "state")]
    pub state: String,
    /// Tytuł.
    #[serde(rename = "title")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Dotychczasowy koszt w USD.
    #[serde(rename = "costUsd")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
}

/// Lista zleceń.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrderList {
    /// Zlecenia.
    #[serde(rename = "items")]
    pub items: Vec<OrderInfo>,
}

/// Uruchomienie agenta w tle (jedna lista parametrów wg części A §A4.13).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentStart {
    /// Sesja zlecająca (domyślnie sesja rdzenia).
    #[serde(rename = "sessionId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// Typ agenta (ogolny, planowanie, rozpoznanie, weryfikator, wykonawca).
    #[serde(rename = "agentType")]
    pub agent_type: String,
    /// Pełne zadanie dla agenta (nie trafia do dziennika audytowego).
    #[serde(rename = "task")]
    pub task: String,
    /// Krótki opis.
    #[serde(rename = "description")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Etykieta modelu.
    #[serde(rename = "model")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Rola w zespole.
    #[serde(rename = "role")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// Effort modelu.
    #[serde(rename = "effort")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    /// Limit tur.
    #[serde(rename = "maxTurns")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_turns: Option<i64>,
    /// Budżet w USD.
    #[serde(rename = "budgetUsd")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub budget_usd: Option<f64>,
    /// Ścieżki dozwolone do zapisu.
    #[serde(rename = "writeScope")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub write_scope: Option<Vec<String>>,
    /// Drzewo robocze agenta.
    #[serde(rename = "worktree")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree: Option<String>,
}

/// Wiadomość do agenta w tle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentMessage {
    /// Treść wiadomości (nie trafia do dziennika audytowego).
    #[serde(rename = "text")]
    pub text: String,
}

/// Stan agenta w tle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentInfo {
    /// Sesja zlecająca.
    #[serde(rename = "sessionId")]
    pub session_id: String,
    /// Numer agenta w sesji.
    #[serde(rename = "number")]
    pub number: i64,
    /// Stan agenta.
    #[serde(rename = "state")]
    pub state: String,
    /// Typ agenta.
    #[serde(rename = "agentType")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_type: Option<String>,
    /// Dotychczasowy koszt.
    #[serde(rename = "costUsd")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
    /// Parametry pominięte, bo adapter agentów ich jeszcze nie obsługuje.
    #[serde(rename = "ignoredParams")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ignored_params: Option<Vec<String>>,
}

/// Ustawienie autonomii kategorii (kategoria * = poziom domyślny).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutonomySetting {
    /// Kategoria.
    #[serde(rename = "category")]
    pub category: String,
    /// Ustawiony poziom.
    #[serde(rename = "level")]
    pub level: AutonomyLevel,
    /// Najwyższy dozwolony poziom; 0 = kategoria wyłączona w kodzie.
    #[serde(rename = "lockedMaxLevel")]
    pub locked_max_level: i64,
    /// Opis kategorii.
    #[serde(rename = "description")]
    pub description: String,
}

/// Ustawienia autonomii.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutonomyList {
    /// Poziom domyślny.
    #[serde(rename = "defaultLevel")]
    pub default_level: AutonomyLevel,
    /// Ustawienia kategorii.
    #[serde(rename = "items")]
    pub items: Vec<AutonomySetting>,
}

/// Zmiana poziomu autonomii kategorii.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutonomyUpdate {
    /// Nowy poziom; 3 wymaga potwierdzenia biometrycznego (działanie krytyczne).
    #[serde(rename = "level")]
    pub level: AutonomyLevel,
}

/// Wpis dziennika audytowego (bez treści).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuditEntry {
    /// Numer wpisu.
    #[serde(rename = "id")]
    pub id: i64,
    /// Czas.
    #[serde(rename = "ts")]
    pub ts: String,
    /// device:id, admin:nazwa, rule:id lub system.
    #[serde(rename = "actor")]
    pub actor: String,
    /// command, content lub system.
    #[serde(rename = "plane")]
    pub plane: String,
    /// area.action.
    #[serde(rename = "action")]
    pub action: String,
    /// read, change lub critical.
    #[serde(rename = "level")]
    pub level: String,
    /// Skutek działania.
    #[serde(rename = "result")]
    pub result: String,
    /// Rozmowa, której dotyczy wpis.
    #[serde(rename = "conversationId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<String>,
    /// Prawda, gdy wpis ma token cofnięcia i nie został cofnięty.
    #[serde(rename = "undoable")]
    pub undoable: bool,
}

/// Wpisy dziennika audytowego (od najnowszego).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuditList {
    /// Wpisy.
    #[serde(rename = "items")]
    pub items: Vec<AuditEntry>,
}

/// Wyzwanie uwierzytelniające gniazdo WebSocket (ADR-12); odpowiedź to podpis nonce kluczem urządzenia.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuthChallenge {
    /// Jednorazowa wartość do podpisania.
    #[serde(rename = "nonce")]
    pub nonce: String,
    /// Czas na odpowiedź.
    #[serde(rename = "expiresInSeconds")]
    pub expires_in_seconds: i64,
}

/// Odpowiedź na wyzwanie: podpis Ed25519 nad tekstem DANACO-TOO-WS-V1, nonce i deviceId rozdzielonymi znakiem nowego wiersza.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuthResponse {
    /// Identyfikator urządzenia.
    #[serde(rename = "deviceId")]
    pub device_id: String,
    /// Podpis (Base64).
    #[serde(rename = "signature")]
    pub signature: String,
    /// Ostatni odebrany seq — rdzeń wznawia od następnego zdarzenia.
    #[serde(rename = "lastEventId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_event_id: Option<i64>,
}

/// Gniazdo uwierzytelnione; strumień zdarzeń rozpoczęty.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StreamReady {
    /// Identyfikator urządzenia.
    #[serde(rename = "deviceId")]
    pub device_id: String,
    /// Wersja kontraktu rdzenia.
    #[serde(rename = "contractVersion")]
    pub contract_version: String,
    /// Aktualny numer zdarzenia rdzenia.
    #[serde(rename = "lastSeq")]
    pub last_seq: i64,
    /// Prawda, gdy rdzeń odtwarza zaległe zdarzenia od lastEventId.
    #[serde(rename = "resumed")]
    pub resumed: bool,
}

/// Stan rdzenia: odpowiedź na brak możliwości wznowienia (E_RESUME_GAP) i na żądanie stanu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SystemSnapshot {
    /// Aktualny numer zdarzenia.
    #[serde(rename = "lastSeq")]
    pub last_seq: i64,
    /// Decyzje oczekujące.
    #[serde(rename = "pendingDecisions")]
    pub pending_decisions: i64,
    /// Zadania czekające na zatwierdzenie.
    #[serde(rename = "pendingJobs")]
    pub pending_jobs: i64,
    /// Agenci pracujący.
    #[serde(rename = "activeAgents")]
    pub active_agents: i64,
    /// Liczba rozmów.
    #[serde(rename = "conversations")]
    pub conversations: i64,
    /// Kolejka kont modelu i rotacja (bez sekretów): mode, available, total, queue, switches24h, recent.
    #[serde(rename = "modelAccounts")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_accounts: Option<serde_json::Value>,
}

/// Powiadomienie dla klientów (bez treści wiadomości osób trzecich).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Notification {
    /// decision, job, agent lub memory.
    #[serde(rename = "kind")]
    pub kind: String,
    /// Tytuł powiadomienia.
    #[serde(rename = "title")]
    pub title: String,
    /// Identyfikator powiązanego zasobu.
    #[serde(rename = "refId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ref_id: Option<String>,
}

/// Wiadomość pocztowa z klasyfikacją (bez pełnej treści; fragment ograniczony, dla kodów jednorazowych brak).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailMessageInfo {
    /// Numer wiadomości w rdzeniu.
    #[serde(rename = "id")]
    pub id: i64,
    /// Skrzynka (dnaharnowicz, dnaharnowicz-com, dnaharnowicz-nah).
    #[serde(rename = "account")]
    pub account: String,
    /// Identyfikator wątku JMAP.
    #[serde(rename = "threadId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_id: Option<String>,
    /// Adres nadawcy.
    #[serde(rename = "sender")]
    pub sender: String,
    /// Nazwa nadawcy.
    #[serde(rename = "senderName")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_name: Option<String>,
    /// Temat.
    #[serde(rename = "subject")]
    pub subject: String,
    /// Krótki fragment treści.
    #[serde(rename = "snippet")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    /// Czas odebrania.
    #[serde(rename = "receivedAt")]
    pub received_at: String,
    /// Nieprzeczytana.
    #[serde(rename = "unread")]
    pub unread: bool,
    /// urgent, important, info lub noise.
    #[serde(rename = "label")]
    pub label: String,
    /// Kategoria autonomii.
    #[serde(rename = "category")]
    pub category: String,
    /// Pewność klasyfikacji 0–1.
    #[serde(rename = "confidence")]
    pub confidence: f64,
    /// Powody klasyfikacji.
    #[serde(rename = "reasons")]
    pub reasons: Vec<String>,
}

/// Lista wiadomości (od najnowszej).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailList {
    /// Wiadomości.
    #[serde(rename = "items")]
    pub items: Vec<MailMessageInfo>,
}

/// Ciało POST /api/mail/{id}/draft.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailDraftRequest {
    /// Wskazówka dla szkicu (do 300 znaków).
    #[serde(rename = "instruction")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction: Option<String>,
}

/// Szkic odpowiedzi albo informacja, że dla kategorii przygotowano tylko podsumowanie (state summary_only).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailDraftInfo {
    /// Numer szkicu.
    #[serde(rename = "id")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    /// Numer wiadomości.
    #[serde(rename = "messageId")]
    pub message_id: i64,
    /// Skrzynka nadawcza.
    #[serde(rename = "account")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    /// Adresat.
    #[serde(rename = "recipient")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recipient: Option<String>,
    /// Temat odpowiedzi.
    #[serde(rename = "subject")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    /// Treść szkicu.
    #[serde(rename = "body")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// Kategoria autonomii.
    #[serde(rename = "category")]
    pub category: String,
    /// Poziom autonomii 0–3.
    #[serde(rename = "level")]
    pub level: i64,
    /// Oznaczenie asystenta (poziomy 2–3).
    #[serde(rename = "labeled")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub labeled: Option<bool>,
    /// pending_approval, scheduled, sent, cancelled, failed, blocked lub summary_only.
    #[serde(rename = "state")]
    pub state: String,
    /// Zadanie wysyłki w kolejce.
    #[serde(rename = "jobId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub job_id: Option<i64>,
    /// Czas utworzenia.
    #[serde(rename = "createdAt")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    /// Powód braku szkicu.
    #[serde(rename = "reason")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Lista szkiców (od najnowszego).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailDraftList {
    /// Szkice.
    #[serde(rename = "items")]
    pub items: Vec<MailDraftInfo>,
}

/// Streszczenie wątku wiadomości; treść pobiera rdzeń przez JMAP, klient podaje tylko numer wiadomości.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MailSummary {
    /// Numer wiadomości.
    #[serde(rename = "messageId")]
    pub message_id: i64,
    /// Temat wiadomości.
    #[serde(rename = "subject")]
    pub subject: String,
    /// Adres nadawcy.
    #[serde(rename = "sender")]
    pub sender: String,
    /// Streszczenie (najwyżej 3000 znaków) albo fragment wiadomości.
    #[serde(rename = "summary")]
    pub summary: String,
    /// model (streszczenie modelu) albo snippet (fragment wiadomości, gdy model jest niedostępny).
    #[serde(rename = "source")]
    pub source: String,
}

/// Wydarzenie kalendarza.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalendarEventInfo {
    /// UID wydarzenia.
    #[serde(rename = "uid")]
    pub uid: String,
    /// Początek.
    #[serde(rename = "start")]
    pub start: String,
    /// Koniec.
    #[serde(rename = "end")]
    pub end: String,
    /// Tytuł.
    #[serde(rename = "summary")]
    pub summary: String,
    /// Wydarzenie całodniowe.
    #[serde(rename = "allDay")]
    pub all_day: bool,
}

/// Wydarzenia kalendarza (parametry od, do, limit).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalendarEventList {
    /// Wydarzenia.
    #[serde(rename = "items")]
    pub items: Vec<CalendarEventInfo>,
}

/// Ciało POST /api/calendar/proposal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalendarProposalRequest {
    /// Temat spotkania.
    #[serde(rename = "subject")]
    pub subject: String,
    /// Czas trwania 5–480 minut.
    #[serde(rename = "durationMinutes")]
    pub duration_minutes: i64,
    /// Początek okna (domyślnie teraz).
    #[serde(rename = "windowStart")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_start: Option<String>,
    /// Koniec okna (domyślnie +7 dni).
    #[serde(rename = "windowEnd")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_end: Option<String>,
    /// Liczba propozycji (domyślnie 3).
    #[serde(rename = "count")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<i64>,
}

/// Wolne okno czasu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalendarSlot {
    /// Początek.
    #[serde(rename = "start")]
    pub start: String,
    /// Koniec.
    #[serde(rename = "end")]
    pub end: String,
}

/// Propozycja terminów z gotowym tekstem odpowiedzi.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalendarProposal {
    /// Temat.
    #[serde(rename = "subject")]
    pub subject: String,
    /// Wolne okna w godzinach pracy.
    #[serde(rename = "slots")]
    pub slots: Vec<CalendarSlot>,
    /// Tekst propozycji.
    #[serde(rename = "text")]
    pub text: String,
}

/// Kontekst „co dzieje się teraz”: kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ContextSnapshot {
    /// Czas wygenerowania.
    #[serde(rename = "generatedAt")]
    pub generated_at: String,
    /// Trwające i najbliższe 24 godziny wydarzenia.
    #[serde(rename = "calendar")]
    pub calendar: serde_json::Value,
    /// Liczby nieprzeczytanych (poczta, telefon) i pilne wiadomości.
    #[serde(rename = "unread")]
    pub unread: serde_json::Value,
    /// Decyzje czekające na Danaco Official.
    #[serde(rename = "openDecisions")]
    pub open_decisions: i64,
    /// Zadania czekające na zatwierdzenie.
    #[serde(rename = "pendingApprovals")]
    pub pending_approvals: i64,
}

/// Zdarzenie telefonu z Androida.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhoneEventIn {
    /// Identyfikator zdarzenia z telefonu (idempotencja).
    #[serde(rename = "externalId")]
    pub external_id: String,
    /// sms lub missed_call.
    #[serde(rename = "kind")]
    pub kind: String,
    /// Numer rozmówcy.
    #[serde(rename = "peer")]
    pub peer: String,
    /// Nazwa kontaktu.
    #[serde(rename = "peerName")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peer_name: Option<String>,
    /// Treść SMS (nie jest zapisywana w całości).
    #[serde(rename = "text")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Czas zdarzenia.
    #[serde(rename = "occurredAt")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occurred_at: Option<String>,
}

/// Ciało POST /api/phone/events (do 50 zdarzeń).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhoneEventsRequest {
    /// Zdarzenia.
    #[serde(rename = "events")]
    pub events: Vec<PhoneEventIn>,
}

/// Zdarzenie telefonu po klasyfikacji.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhoneEventInfo {
    /// Numer.
    #[serde(rename = "id")]
    pub id: i64,
    /// Identyfikator z telefonu.
    #[serde(rename = "externalId")]
    pub external_id: String,
    /// sms lub missed_call.
    #[serde(rename = "kind")]
    pub kind: String,
    /// Rozmówca.
    #[serde(rename = "peer")]
    pub peer: String,
    /// Krótki fragment SMS.
    #[serde(rename = "snippet")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    /// Czas zdarzenia.
    #[serde(rename = "occurredAt")]
    pub occurred_at: String,
    /// urgent, important, info lub noise.
    #[serde(rename = "label")]
    pub label: String,
    /// Kategoria autonomii.
    #[serde(rename = "category")]
    pub category: String,
    /// Pewność 0–1.
    #[serde(rename = "confidence")]
    pub confidence: f64,
    /// Wysłano powiadomienie.
    #[serde(rename = "notified")]
    pub notified: bool,
}

/// Wynik przyjęcia zdarzeń telefonu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhoneEventsResult {
    /// Przyjęte.
    #[serde(rename = "accepted")]
    pub accepted: i64,
    /// Pominięte duplikaty.
    #[serde(rename = "duplicates")]
    pub duplicates: i64,
    /// Przyjęte zdarzenia.
    #[serde(rename = "items")]
    pub items: Vec<PhoneEventInfo>,
}

/// Zmiana stanu zadania kolejki.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QueueChanged {
    /// Numer zadania.
    #[serde(rename = "jobId")]
    pub job_id: i64,
    /// Nowy stan.
    #[serde(rename = "state")]
    pub state: JobState,
}

/// Sygnał żywotności połączenia (co 10 s; nie jest buforowany do wznowienia).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Heartbeat {
    /// Czas rdzenia.
    #[serde(rename = "time")]
    pub time: String,
}

/// Odpowiedź punktu zdrowia (bez danych wrażliwych, dostępna bez podpisu).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HealthStatus {
    /// ok, gdy proces rdzenia działa.
    #[serde(rename = "status")]
    pub status: String,
    /// Wersja rdzenia.
    #[serde(rename = "version")]
    pub version: String,
    /// Skrót commita wydania.
    #[serde(rename = "sha")]
    pub sha: String,
}

/// Ładunek koperty o statusie error (bez danych treści).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ErrorPayload {
    /// Kod błędu z sekcji errors.
    #[serde(rename = "code")]
    pub code: String,
    /// Opis po polsku, bez danych treści wiadomości.
    #[serde(rename = "message")]
    pub message: String,
}

/// Wynik przerwania trwającej odpowiedzi modelu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatCancelled {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Prawda: odpowiedź trwała i została przerwana (koniec strumienia: chat.end z powodem interrupted).
    #[serde(rename = "cancelled")]
    pub cancelled: bool,
}

/// Zużycie i koszt modelu w okresie (z wyniku procesu modelu, bez treści).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UsageSummary {
    /// Długość okresu w dniach.
    #[serde(rename = "days")]
    pub days: i64,
    /// Liczba odpowiedzi modelu.
    #[serde(rename = "calls")]
    pub calls: i64,
    /// Tokeny wejścia.
    #[serde(rename = "inputTokens")]
    pub input_tokens: i64,
    /// Tokeny wyjścia.
    #[serde(rename = "outputTokens")]
    pub output_tokens: i64,
    /// Tokeny odczytane z pamięci podręcznej.
    #[serde(rename = "cacheReadTokens")]
    pub cache_read_tokens: i64,
    /// Tokeny zapisane do pamięci podręcznej.
    #[serde(rename = "cacheWriteTokens")]
    pub cache_write_tokens: i64,
    /// Łączny koszt w USD.
    #[serde(rename = "costUsd")]
    pub cost_usd: f64,
}

/// Agenci w tle wskazanej sesji.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentList {
    /// Agenci sesji.
    #[serde(rename = "items")]
    pub items: Vec<AgentInfo>,
}

/// Wynik rozpoznawania mowy (pl-PL).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceTranscript {
    /// Rozpoznany tekst.
    #[serde(rename = "text")]
    pub text: String,
    /// Język rozpoznawania.
    #[serde(rename = "language")]
    pub language: String,
    /// Liczba segmentów wyniku.
    #[serde(rename = "segments")]
    pub segments: i64,
    /// Pewność pierwszego segmentu 0–1.
    #[serde(rename = "confidence")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
}

/// Żądanie syntezy mowy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceSpeak {
    /// Tekst do odczytania (do 4800 bajtów).
    #[serde(rename = "text")]
    pub text: String,
    /// Tempo mowy 0,25–2,0 (domyślnie 1,0).
    #[serde(rename = "speakingRate")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaking_rate: Option<f64>,
    /// Nazwa głosu (domyślnie z konfiguracji rdzenia).
    #[serde(rename = "voice")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
}

/// Dźwięk z syntezy mowy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceAudio {
    /// Dźwięk Ogg/Opus zakodowany w base64.
    #[serde(rename = "audio")]
    pub audio: String,
    /// audio/ogg (kodek Opus).
    #[serde(rename = "mimeType")]
    pub mime_type: String,
    /// Rozmiar dźwięku w bajtach przed kodowaniem.
    #[serde(rename = "bytes")]
    pub bytes: i64,
}

/// Potwierdzenie działania krytycznego z urządzenia: podpis kluczem urządzenia składany po biometrii albo haśle urządzenia. Podpisywany tekst: DANACO-TOO-CONFIRM-V1, deviceId, działanie, SHA-256 kanonicznego ciała bez pola confirmation, signedAt (znaki nowego wiersza między polami).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CredentialConfirmation {
    /// Sposób potwierdzenia na urządzeniu.
    #[serde(rename = "method")]
    pub method: ConfirmationMethod,
    /// Czas Unix (sekundy) podpisania; okno ±120 s.
    #[serde(rename = "signedAt")]
    pub signed_at: i64,
    /// Podpis Ed25519 (Base64, 64 bajty) kluczem urządzenia.
    #[serde(rename = "signature")]
    pub signature: String,
}

/// Ciało żądania DELETE /api/memory/{id}. Przy usunięciu miękkim ciało jest puste. Usunięcie twarde (parametr hard=1) jest nieodwracalne i wymaga pola confirmation podpisanego nad kanonicznym ciałem {"id": <id wpisu>, "hard": true} (działanie podpisu: memory.delete_hard).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryDeleteRequest {
    /// Wymagane przy hard=1; podpis nad {id, hard:true}.
    #[serde(rename = "confirmation")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confirmation: Option<CredentialConfirmation>,
}

/// Żądanie dodania dostępu do magazynu poświadczeń. secret zależy od rodzaju: mail_app_password {password, user?}; computer_tunnel {host, user, port?, privateKey albo password}; server_sudo {server, password, sshTarget?}; session_password {password}.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CredentialCreate {
    /// Rodzaj dostępu.
    #[serde(rename = "kind")]
    pub kind: CredentialKind,
    /// Nazwa dostępu (skrzynka, komputer, serwer, sesja); unikalna wśród aktywnych danego rodzaju.
    #[serde(rename = "name")]
    pub name: String,
    /// Wartości sekretne wg rodzaju; nigdy nie wracają w odpowiedziach.
    #[serde(rename = "secret")]
    pub secret: serde_json::Value,
    /// Potwierdzenie krytyczne z urządzenia.
    #[serde(rename = "confirmation")]
    pub confirmation: CredentialConfirmation,
}

/// Opis dostępu w magazynie poświadczeń — bez wartości sekretów.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CredentialInfo {
    /// Identyfikator dostępu (UUID).
    #[serde(rename = "id")]
    pub id: String,
    /// Rodzaj dostępu.
    #[serde(rename = "kind")]
    pub kind: CredentialKind,
    /// Nazwa dostępu.
    #[serde(rename = "name")]
    pub name: String,
    /// Jawny zakres: np. {mailbox}, {host, user, port, auth}, {server}, {}.
    #[serde(rename = "scope")]
    pub scope: serde_json::Value,
    /// Stan dostępu.
    #[serde(rename = "state")]
    pub state: CredentialState,
    /// Czas dodania.
    #[serde(rename = "createdAt")]
    pub created_at: String,
    /// Czas odwołania.
    #[serde(rename = "revokedAt")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revoked_at: Option<String>,
    /// Czas ostatniego użycia przez asystenta.
    #[serde(rename = "lastUsedAt")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_used_at: Option<String>,
}

/// Lista dostępów (aktywne i odwołane, od najnowszych).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CredentialList {
    /// Dostępy.
    #[serde(rename = "items")]
    pub items: Vec<CredentialInfo>,
}

/// Wynik sprawdzenia dostępu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CredentialCheckResult {
    /// Identyfikator dostępu.
    #[serde(rename = "id")]
    pub id: String,
    /// Prawda: dostęp działa.
    #[serde(rename = "ok")]
    pub ok: bool,
    /// Sposób potwierdzenia działania (jmap, ssh, sudo_nopasswd, sudo_password, stored) albo failed.
    #[serde(rename = "mode")]
    pub mode: String,
    /// Kod przyczyny porażki (auth_failed, unreachable, ssh_failed, sudo_failed, timeout) — bez szczegółów poświadczeń.
    #[serde(rename = "reason")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// Czas sprawdzenia.
    #[serde(rename = "checkedAt")]
    pub checked_at: String,
}

/// Polecenie wykonania narzędzia na urządzeniu (rdzeń → urządzenie). Rdzeń wysyła je tylko w efekcie polecenia Danaco Official (tura Danaco Official); nigdy na skutek przychodzącej treści osób trzecich (ADR-15 pkt 5).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceAction {
    /// Identyfikator działania; urządzenie odsyła go w device.action.result.
    #[serde(rename = "actionId")]
    pub action_id: String,
    /// Nazwa narzędzia z rejestru (sekcja tools).
    #[serde(rename = "tool")]
    pub tool: String,
    /// Argumenty zgodne ze schematem narzędzia (argsSchema).
    #[serde(rename = "args")]
    pub args: serde_json::Value,
    /// Urządzenie docelowe; domyślnie urządzenie rozpoczynające turę.
    #[serde(rename = "deviceId")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
}

/// Wynik wykonania narzędzia na urządzeniu (urządzenie → rdzeń).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceActionResult {
    /// Identyfikator działania z device.action.
    #[serde(rename = "actionId")]
    pub action_id: String,
    /// Prawda: narzędzie wykonane pomyślnie.
    #[serde(rename = "ok")]
    pub ok: bool,
    /// Wynik narzędzia (kształt opisuje pole result rejestru).
    #[serde(rename = "result")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
    /// Opis błędu, gdy ok = false (bez danych wrażliwych).
    #[serde(rename = "error")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Zdarzenia kontraktu (typ zdarzenia).
pub mod events {
    pub const DEVICE_REGISTER: &str = "device.register";
    pub const DEVICE_REGISTERED: &str = "device.registered";
    pub const DEVICE_PAIR_START: &str = "device.pair_start";
    pub const DEVICE_LIST: &str = "device.list";
    pub const DEVICE_KEY_ROTATE: &str = "device.key_rotate";
    pub const DEVICE_REVOKE: &str = "device.revoke";
    pub const DEVICE_RESULT: &str = "device.result";
    pub const CONVERSATION_CREATE: &str = "conversation.create";
    pub const CONVERSATION_LIST: &str = "conversation.list";
    pub const CONVERSATION_HISTORY: &str = "conversation.history";
    pub const CONVERSATION_SEND: &str = "conversation.send";
    pub const CHAT_MESSAGE: &str = "chat.message";
    pub const CHAT_CHUNK: &str = "chat.chunk";
    pub const CHAT_END: &str = "chat.end";
    pub const MEMORY_WRITE: &str = "memory.write";
    pub const MEMORY_UPDATE: &str = "memory.update";
    pub const MEMORY_SEARCH: &str = "memory.search";
    pub const MEMORY_DELETE: &str = "memory.delete";
    pub const QUEUE_LIST: &str = "queue.list";
    pub const QUEUE_ENQUEUE: &str = "queue.enqueue";
    pub const QUEUE_APPROVE: &str = "queue.approve";
    pub const QUEUE_REJECT: &str = "queue.reject";
    pub const QUEUE_CHANGED: &str = "queue.changed";
    pub const DECISIONS_LIST: &str = "decisions.list";
    pub const DECISIONS_SHOW: &str = "decisions.show";
    pub const DECISIONS_REFRESH: &str = "decisions.refresh";
    pub const DECISIONS_PENDING: &str = "decisions.pending";
    pub const ORDERS_LIST: &str = "orders.list";
    pub const AGENTS_START: &str = "agents.start";
    pub const AGENTS_STATUS: &str = "agents.status";
    pub const AGENTS_MESSAGE: &str = "agents.message";
    pub const AGENTS_STOP: &str = "agents.stop";
    pub const AGENTS_STATE: &str = "agents.state";
    pub const NOTIFY_CREATED: &str = "notify.created";
    pub const AUTONOMY_LIST: &str = "autonomy.list";
    pub const AUTONOMY_UPDATE: &str = "autonomy.update";
    pub const MAIL_LIST: &str = "mail.list";
    pub const MAIL_SYNC: &str = "mail.sync";
    pub const MAIL_DRAFT: &str = "mail.draft";
    pub const MAIL_DRAFT_LIST: &str = "mail.draft_list";
    pub const MAIL_SUMMARY: &str = "mail.summary";
    pub const CALENDAR_LIST: &str = "calendar.list";
    pub const CALENDAR_SYNC: &str = "calendar.sync";
    pub const CALENDAR_PROPOSE: &str = "calendar.propose";
    pub const CONTEXT_GET: &str = "context.get";
    pub const PHONE_EVENT: &str = "phone.event";
    pub const AUDIT_LIST: &str = "audit.list";
    pub const AUDIT_UNDO: &str = "audit.undo";
    pub const SYSTEM_SNAPSHOT: &str = "system.snapshot";
    pub const SYSTEM_HEARTBEAT: &str = "system.heartbeat";
    pub const SYSTEM_HEALTH: &str = "system.health";
    pub const STREAM_OPEN: &str = "stream.open";
    pub const AUTH_CHALLENGE: &str = "auth.challenge";
    pub const AUTH_RESPONSE: &str = "auth.response";
    pub const STREAM_READY: &str = "stream.ready";
    pub const ERROR: &str = "error";
    pub const CHAT_CANCEL: &str = "chat.cancel";
    pub const USAGE_SUMMARY: &str = "usage.summary";
    pub const MEMORY_REVIEW_LIST: &str = "memory.review_list";
    pub const MEMORY_REVIEW_CONFIRM: &str = "memory.review_confirm";
    pub const AGENTS_LIST: &str = "agents.list";
    pub const VOICE_STT: &str = "voice.stt";
    pub const VOICE_TTS: &str = "voice.tts";
    pub const ACCESS_LIST: &str = "access.list";
    pub const ACCESS_ADD: &str = "access.add";
    pub const ACCESS_REVOKE: &str = "access.revoke";
    pub const ACCESS_CHECK: &str = "access.check";
    pub const ACCESS_CHANGED: &str = "access.changed";
    pub const DEVICE_ACTION: &str = "device.action";
    pub const DEVICE_ACTION_RESULT: &str = "device.action.result";
}

/// Błędy kontraktu: (kod, status HTTP, opis po polsku).
pub const ERRORS: &[(&str, u16, &str)] = &[
    ("E_BAD_REQUEST", 400, "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."),
    ("E_UNAUTHORIZED", 401, "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."),
    ("E_FORBIDDEN", 403, "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."),
    ("E_NOT_FOUND", 404, "Nie znaleziono żądanego zasobu."),
    ("E_CONFLICT", 409, "Działanie niemożliwe w obecnym stanie zasobu."),
    ("E_PAIRING_CODE_INVALID", 403, "Kod rejestracji jest nieprawidłowy lub został już użyty."),
    ("E_PAIRING_CODE_EXPIRED", 403, "Kod rejestracji wygasł (ważność 10 minut)."),
    ("E_DEVICE_REVOKED", 403, "Urządzenie zostało odwołane; zarejestruj je ponownie."),
    ("E_REPLAY", 409, "Powtórzony identyfikator lub nonce; żądanie odrzucone."),
    ("E_RESUME_GAP", 409, "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."),
    ("E_CONTRACT_VERSION", 426, "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."),
    ("E_RATE_LIMITED", 429, "Zbyt wiele żądań; spróbuj ponownie za chwilę."),
    ("E_EXTERNAL_ORIGIN_BLOCKED", 422, "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."),
    ("E_MODEL_UNAVAILABLE", 503, "Model jest chwilowo niedostępny."),
    ("E_AGENT_UNAVAILABLE", 503, "Agenci w tle są niedostępni lub odrzucili zlecenie."),
    ("E_INTEGRATION_UNAVAILABLE", 503, "Usługa zewnętrzna (poczta JMAP albo kalendarz CalDAV) jest niedostępna lub nieskonfigurowana."),
    ("E_VOICE_UNAVAILABLE", 503, "Usługa mowy jest niedostępna lub nie jest skonfigurowana."),
    ("E_DATABASE_UNAVAILABLE", 503, "Baza danych rdzenia jest niedostępna."),
    ("E_CONFIRMATION_REQUIRED", 403, "Działanie krytyczne wymaga potwierdzenia z urządzenia (biometria albo hasło urządzenia); brak lub zły podpis potwierdzenia."),
    ("E_CREDENTIAL_REVOKED", 409, "Dostęp został odwołany i nie może być użyty ani sprawdzony."),
    ("E_CREDENTIAL_KEY_UNAVAILABLE", 503, "Sejf dostępów jest niedostępny: brak lub nieprawidłowy klucz szyfrujący na serwerze."),
    ("E_INTERNAL", 500, "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym."),
];
