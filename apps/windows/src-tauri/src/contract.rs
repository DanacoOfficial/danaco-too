// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/contract.json i generate.mjs).
// Źródło: contracts/contract.json, contractVersion 0.1.0, hash 021de346d018d97e.
#![allow(dead_code)]

use serde::{Deserialize, Serialize};

pub const CONTRACT_VERSION: &str = "0.1.0";
pub const CONTRACT_HASH: &str = "021de346d018d97e";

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

/// Poziom autonomii odpowiedzi (PC1 §5.3).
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
        let wartosc = i64::deserialize(deserializer)?;
        match wartosc {
            0 => Ok(AutonomyLevel::Off),
            1 => Ok(AutonomyLevel::Approve),
            2 => Ok(AutonomyLevel::Rules),
            3 => Ok(AutonomyLevel::Full),
            inna => Err(serde::de::Error::custom(format!("nieznana wartość AutonomyLevel: {inna}"))),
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

/// Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Envelope {
    /// Typ zdarzenia w postaci obszar.czynnosc, np. chat.message.
    #[serde(rename = "type")]
    pub r#type: String,
    /// Unikalny identyfikator komunikatu (UUID); klucz idempotencji.
    #[serde(rename = "id")]
    pub id: String,
    /// Identyfikator sesji rozmowy lub połączenia.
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
}

/// Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12).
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
    /// Klucz publiczny urządzenia (Base64).
    #[serde(rename = "publicKey")]
    pub public_key: String,
    /// Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia.
    #[serde(rename = "attestation")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attestation: Option<Vec<String>>,
}

/// Odpowiedź rdzenia na udaną rejestrację.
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

/// Wiadomość użytkownika w rozmowie.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatUserMessage {
    /// Identyfikator rozmowy.
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    /// Treść wiadomości (nie trafia do dziennika technicznego).
    #[serde(rename = "text")]
    pub text: String,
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

/// Zdarzenia kontraktu (typ zdarzenia).
pub mod events {
    pub const DEVICE_REGISTER: &str = "device.register";
    pub const DEVICE_REGISTERED: &str = "device.registered";
    pub const CHAT_MESSAGE: &str = "chat.message";
    pub const CHAT_CHUNK: &str = "chat.chunk";
    pub const CHAT_END: &str = "chat.end";
    pub const ERROR: &str = "error";
}

/// Błędy kontraktu: (kod, status HTTP, opis po polsku).
pub const ERRORS: &[(&str, u16, &str)] = &[
    ("E_BAD_REQUEST", 400, "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."),
    ("E_UNAUTHORIZED", 401, "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."),
    ("E_FORBIDDEN", 403, "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."),
    ("E_NOT_FOUND", 404, "Nie znaleziono żądanego zasobu."),
    ("E_PAIRING_CODE_INVALID", 403, "Kod rejestracji jest nieprawidłowy lub został już użyty."),
    ("E_PAIRING_CODE_EXPIRED", 403, "Kod rejestracji wygasł (ważność 10 minut)."),
    ("E_DEVICE_REVOKED", 403, "Urządzenie zostało odwołane; zarejestruj je ponownie."),
    ("E_REPLAY", 409, "Powtórzony identyfikator lub nonce; żądanie odrzucone."),
    ("E_RESUME_GAP", 409, "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."),
    ("E_CONTRACT_VERSION", 426, "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."),
    ("E_RATE_LIMITED", 429, "Zbyt wiele żądań; spróbuj ponownie za chwilę."),
    ("E_EXTERNAL_ORIGIN_BLOCKED", 422, "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."),
    ("E_MODEL_UNAVAILABLE", 503, "Model jest chwilowo niedostępny."),
    ("E_INTERNAL", 500, "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym."),
];
