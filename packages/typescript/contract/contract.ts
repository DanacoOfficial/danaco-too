// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/contract.json i generate.mjs).
// Źródło: contracts/contract.json, contractVersion 0.1.0, hash 021de346d018d97e.

export const CONTRACT_VERSION = '0.1.0';
export const CONTRACT_HASH = '021de346d018d97e';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [klucz: string]: JsonValue };

/** Stan koperty. */
export const EnvelopeStatus = {
  /** Komunikat poprawny. */
  OK: 'ok',
  /** Komunikat przyjęty, odpowiedź w toku. */
  PENDING: 'pending',
  /** Komunikat opisuje błąd; ładunek to ErrorPayload. */
  ERROR: 'error',
} as const;
export type EnvelopeStatus = (typeof EnvelopeStatus)[keyof typeof EnvelopeStatus];

/** Poziom autonomii odpowiedzi (PC1 §5.3). */
export const AutonomyLevel = {
  /** Wyłączone — tylko podsumowanie. */
  OFF: 0,
  /** Projekt do zatwierdzenia jednym dotknięciem (domyślny). */
  APPROVE: 1,
  /** Automatycznie według reguł (kategoria, okno godzin, limity). */
  RULES: 2,
  /** Pełna autonomia dla wskazanych kontaktów; zmiana na ten poziom jest działaniem krytycznym. */
  FULL: 3,
} as const;
export type AutonomyLevel = (typeof AutonomyLevel)[keyof typeof AutonomyLevel];

/** Stan zlecenia agenta w tle. */
export const OrderState = {
  /** W kolejce. */
  QUEUED: 'queued',
  /** W toku. */
  RUNNING: 'running',
  /** Czeka na decyzję Danaco Official. */
  AWAITING_DECISION: 'awaiting_decision',
  /** Zakończone powodzeniem. */
  COMPLETED: 'completed',
  /** Zakończone błędem. */
  FAILED: 'failed',
  /** Anulowane. */
  CANCELLED: 'cancelled',
} as const;
export type OrderState = (typeof OrderState)[keyof typeof OrderState];

/** Rodzaj urządzenia klienckiego. */
export const DeviceType = {
  /** Telefon z Androidem. */
  ANDROID: 'android',
  /** Komputer z Windows. */
  WINDOWS: 'windows',
  /** Rozszerzenie przeglądarki. */
  BROWSER: 'browser',
} as const;
export type DeviceType = (typeof DeviceType)[keyof typeof DeviceType];

/** Poziom zaufania urządzenia (ADR-12). */
export const DeviceLevel = {
  /** Telefon lub komputer. */
  FULL: 'full',
  /** Rozszerzenie przeglądarki — bez działań krytycznych. */
  BROWSER: 'browser',
} as const;
export type DeviceLevel = (typeof DeviceLevel)[keyof typeof DeviceLevel];

/** Powód zakończenia odpowiedzi strumieniowej. */
export const ChatEndReason = {
  /** Odpowiedź zakończona normalnie. */
  COMPLETE: 'complete',
  /** Przerwana przez użytkownika. */
  INTERRUPTED: 'interrupted',
  /** Przerwana błędem. */
  FAILED: 'failed',
} as const;
export type ChatEndReason = (typeof ChatEndReason)[keyof typeof ChatEndReason];

/** Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE). */
export interface Envelope {
  /** Typ zdarzenia w postaci obszar.czynnosc, np. chat.message. */
  type: string;
  /** Unikalny identyfikator komunikatu (UUID); klucz idempotencji. */
  id: string;
  /** Identyfikator sesji rozmowy lub połączenia. */
  sessionId: string;
  /** Ładunek zależny od type; kształt opisuje sekcja events. */
  payload: JsonValue;
  /** Stan komunikatu. */
  status: EnvelopeStatus;
  /** Czas nadania, RFC 3339 w UTC. */
  timestamp: string;
}

/** Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). */
export interface DeviceRegistration {
  /** Kod jednorazowy, 10 znaków. */
  pairingCode: string;
  /** Nazwa urządzenia nadana przez użytkownika. */
  deviceName: string;
  /** Rodzaj urządzenia. */
  deviceType: DeviceType;
  /** Klucz publiczny urządzenia (Base64). */
  publicKey: string;
  /** Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia. */
  attestation?: string[];
}

/** Odpowiedź rdzenia na udaną rejestrację. */
export interface DeviceRegistered {
  /** Identyfikator urządzenia nadany przez rdzeń. */
  deviceId: string;
  /** Poziom zaufania urządzenia. */
  level: DeviceLevel;
  /** Wersja kontraktu obowiązująca w rdzeniu. */
  contractVersion: string;
}

/** Wiadomość użytkownika w rozmowie. */
export interface ChatUserMessage {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Treść wiadomości (nie trafia do dziennika technicznego). */
  text: string;
}

/** Fragment odpowiedzi strumieniowej. */
export interface ChatChunk {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Numer fragmentu od 0. */
  index: number;
  /** Fragment tekstu odpowiedzi. */
  text: string;
}

/** Zakończenie odpowiedzi strumieniowej. */
export interface ChatEnd {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Powód zakończenia. */
  reason: ChatEndReason;
  /** Liczba wysłanych fragmentów. */
  chunks: number;
}

/** Ładunek koperty o statusie error (bez danych treści). */
export interface ErrorPayload {
  /** Kod błędu z sekcji errors. */
  code: string;
  /** Opis po polsku, bez danych treści wiadomości. */
  message: string;
}

/** Zdarzenia: typ → ładunek. */
export interface EventPayloads {
  'device.register': DeviceRegistration;
  'device.registered': DeviceRegistered;
  'chat.message': ChatUserMessage;
  'chat.chunk': ChatChunk;
  'chat.end': ChatEnd;
  'error': ErrorPayload;
}
export type EventType = keyof EventPayloads;

export const EVENT_DIRECTIONS: Record<EventType, 'client_to_core' | 'core_to_client'> = {
  'device.register': 'client_to_core',
  'device.registered': 'core_to_client',
  'chat.message': 'client_to_core',
  'chat.chunk': 'core_to_client',
  'chat.end': 'core_to_client',
  'error': 'core_to_client',
};

export const ERRORS = {
  E_BAD_REQUEST: { httpStatus: 400, message: "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format." },
  E_UNAUTHORIZED: { httpStatus: 401, message: "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane." },
  E_FORBIDDEN: { httpStatus: 403, message: "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia." },
  E_NOT_FOUND: { httpStatus: 404, message: "Nie znaleziono żądanego zasobu." },
  E_PAIRING_CODE_INVALID: { httpStatus: 403, message: "Kod rejestracji jest nieprawidłowy lub został już użyty." },
  E_PAIRING_CODE_EXPIRED: { httpStatus: 403, message: "Kod rejestracji wygasł (ważność 10 minut)." },
  E_DEVICE_REVOKED: { httpStatus: 403, message: "Urządzenie zostało odwołane; zarejestruj je ponownie." },
  E_REPLAY: { httpStatus: 409, message: "Powtórzony identyfikator lub nonce; żądanie odrzucone." },
  E_RESUME_GAP: { httpStatus: 409, message: "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa." },
  E_CONTRACT_VERSION: { httpStatus: 426, message: "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację." },
  E_RATE_LIMITED: { httpStatus: 429, message: "Zbyt wiele żądań; spróbuj ponownie za chwilę." },
  E_EXTERNAL_ORIGIN_BLOCKED: { httpStatus: 422, message: "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi." },
  E_MODEL_UNAVAILABLE: { httpStatus: 503, message: "Model jest chwilowo niedostępny." },
  E_INTERNAL: { httpStatus: 500, message: "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym." },
} as const;
export type ErrorCode = keyof typeof ERRORS;

