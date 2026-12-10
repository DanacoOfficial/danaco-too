// @generated: nie edytuj ręcznie, zmiany wprowadza się w contracts/schemas/contract.json i tools/contracts/generate.mjs.
// Źródło: contracts/schemas/contract.json, contractVersion 0.6.0, hash 295a38c210beb6be.

export const CONTRACT_VERSION = '0.6.0';
export const CONTRACT_HASH = '295a38c210beb6be';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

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

/** Poziom autonomii odpowiedzi. */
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

/** Rodzaj wpisu pamięci (ADR-7). */
export const MemoryKind = {
  /** Pamięć krótkoterminowa. */
  SHORT_TERM: 'short_term',
  /** Pamięć długoterminowa (przegląd co 90 dni). */
  LONG_TERM: 'long_term',
  /** Pamięć procesowa (reguły i nawyki). */
  PROCESS: 'process',
} as const;
export type MemoryKind = (typeof MemoryKind)[keyof typeof MemoryKind];

/** Stan zadania w kolejce (ADR-8). */
export const JobState = {
  /** Czeka na zatwierdzenie Danaco Official. */
  PENDING_APPROVAL: 'pending_approval',
  /** W kolejce do wykonania (po opóźnieniu run_at). */
  QUEUED: 'queued',
  /** Wykonywane przez workera. */
  RUNNING: 'running',
  /** Wykonane. */
  DONE: 'done',
  /** Zakończone błędem bez ponowień. */
  FAILED: 'failed',
  /** Wyczerpane próby — na liście odłożonych. */
  DEFERRED: 'deferred',
  /** Odrzucone przez użytkownika. */
  REJECTED: 'rejected',
} as const;
export type JobState = (typeof JobState)[keyof typeof JobState];

/** Rodzaj dostępu w magazynie poświadczeń (schemat rozszerzalny). */
export const CredentialKind = {
  /** Hasło aplikacji skrzynki Stalwart (JMAP). */
  MAIL_APP_PASSWORD: 'mail_app_password',
  /** Tunel SSH do komputera: adres, użytkownik, klucz albo hasło. */
  COMPUTER_TUNNEL: 'computer_tunnel',
  /** Hasło administratora serwera (polecenia z podwyższeniem uprawnień). */
  SERVER_SUDO: 'server_sudo',
  /** Hasło odblokowujące sesję Code CLI. */
  SESSION_PASSWORD: 'session_password',
} as const;
export type CredentialKind = (typeof CredentialKind)[keyof typeof CredentialKind];

/** Stan dostępu w magazynie poświadczeń. */
export const CredentialState = {
  /** Aktywny — asystent może go używać. */
  ACTIVE: 'active',
  /** Odwołany — wartość usunięta z magazynu poświadczeń. */
  REVOKED: 'revoked',
} as const;
export type CredentialState = (typeof CredentialState)[keyof typeof CredentialState];

/** Sposób potwierdzenia działania krytycznego na urządzeniu. */
export const ConfirmationMethod = {
  /** Biometria urządzenia. */
  BIOMETRIC: 'biometric',
  /** Hasło lub PIN urządzenia. */
  DEVICE_PASSWORD: 'device_password',
} as const;
export type ConfirmationMethod = (typeof ConfirmationMethod)[keyof typeof ConfirmationMethod];

/** Miejsce wykonania narzędzia modelu (ADR-15 pkt 1–2): rdzeń wykonuje narzędzia server od razu, pozostałe przekazuje kopertą device.action do wskazanego urządzenia. */
export const ToolTarget = {
  /** Rdzeń/serwer: poczta, kalendarz, pamięć, agenci, zlecenia, polecenia exec przez broker. */
  SERVER: 'server',
  /** Telefon: SMS, połączenia, powiadomienia, aplikacje, ustawienia, kontakty. */
  ANDROID: 'android',
  /** Komputer: programy, pliki, schowek, wpisywanie, okna. */
  WINDOWS: 'windows',
  /** Przeglądarka: czytanie stron, klikanie, formularze, nawigacja, karty. */
  BROWSER: 'browser',
} as const;
export type ToolTarget = (typeof ToolTarget)[keyof typeof ToolTarget];

/** Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE). */
export interface Envelope {
  /** Typ zdarzenia w postaci obszar.czynnosc, np. chat.message. */
  type: string;
  /** Unikalny identyfikator komunikatu (UUID); klucz idempotencji. */
  id: string;
  /** Identyfikator sesji rozmowy lub połączenia; dla zdarzeń ogólnych: system. */
  sessionId: string;
  /** Ładunek zależny od type; kształt opisuje sekcja events. */
  payload: JsonValue;
  /** Stan komunikatu. */
  status: EnvelopeStatus;
  /** Czas nadania, RFC 3339 w UTC. */
  timestamp: string;
  /** Numer zdarzenia nadawany wyłącznie przez rdzeń; rosnący; podstawa wznowienia (lastEventId). */
  seq?: number;
  /** Identyfikator koperty polecenia, na które odpowiada zdarzenie. */
  correlationId?: string;
}

/** Pusty ładunek (żądanie lub odpowiedź bez pól). */
export interface Empty {
}

/** Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). Żądanie musi być podpisane rejestrowanym kluczem (dowód posiadania). */
export interface DeviceRegistration {
  /** Kod jednorazowy, 10 znaków. */
  pairingCode: string;
  /** Nazwa urządzenia nadana przez użytkownika. */
  deviceName: string;
  /** Rodzaj urządzenia. */
  deviceType: DeviceType;
  /** Klucz publiczny Ed25519 urządzenia (32 bajty, Base64). */
  publicKey: string;
  /** Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia. */
  attestation?: string[];
}

/** Odpowiedź rdzenia na udaną rejestrację lub odświeżenie klucza. */
export interface DeviceRegistered {
  /** Identyfikator urządzenia nadany przez rdzeń. */
  deviceId: string;
  /** Poziom zaufania urządzenia. */
  level: DeviceLevel;
  /** Wersja kontraktu obowiązująca w rdzeniu. */
  contractVersion: string;
}

/** Kod rejestracji nowego urządzenia (wyświetlany raz; w bazie tylko skrót). */
export interface PairingCodeCreated {
  /** Kod jednorazowy, 10 znaków. */
  code: string;
  /** Wygaśnięcie kodu (10 minut). */
  expiresAt: string;
}

/** Odświeżenie klucza urządzenia: żądanie podpisane starym kluczem, dowód posiadania nowego w polu proof. */
export interface KeyRotation {
  /** Nowy klucz publiczny Ed25519 (Base64). */
  newPublicKey: string;
  /** Podpis nowym kluczem nad tekstem DANACO-TOO-KEY-V1, deviceId i newPublicKey rozdzielonymi znakiem nowego wiersza (Base64). */
  proof: string;
}

/** Wpis rejestru urządzeń (bez klucza publicznego). */
export interface DeviceInfo {
  /** Identyfikator urządzenia. */
  deviceId: string;
  /** Nazwa urządzenia. */
  name: string;
  /** Rodzaj urządzenia. */
  deviceType: DeviceType;
  /** Poziom zaufania. */
  level: DeviceLevel;
  /** Czas rejestracji. */
  createdAt: string;
  /** Ostatnie podpisane żądanie. */
  lastSeen?: string;
  /** Czas odwołania; brak = aktywne. */
  revokedAt?: string;
}

/** Lista urządzeń. */
export interface DeviceList {
  /** Urządzenia. */
  items: DeviceInfo[];
}

/** Założenie rozmowy. */
export interface ConversationCreate {
  /** Tytuł rozmowy. */
  title?: string;
}

/** Rozmowa. */
export interface ConversationInfo {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Tytuł rozmowy. */
  title?: string;
  /** Czas założenia. */
  createdAt: string;
  /** Czas ostatniej zmiany. */
  updatedAt: string;
}

/** Lista rozmów (od najnowszej). */
export interface ConversationList {
  /** Rozmowy. */
  items: ConversationInfo[];
}

/** Wiadomość użytkownika w rozmowie. */
export interface ChatUserMessage {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Treść wiadomości (nie trafia do dziennika technicznego ani audytowego). */
  text: string;
}

/** Ciało POST /api/conversations/{id}/messages (identyfikator rozmowy jest w ścieżce). */
export interface SendMessage {
  /** Treść wiadomości (nie trafia do dziennika technicznego ani audytowego). */
  text: string;
  /** Klucz idempotencji klienta; ponowienie z tym samym kluczem nie uruchamia drugiej odpowiedzi. */
  clientId?: string;
}

/** Potwierdzenie przyjęcia wiadomości; odpowiedź przychodzi strumieniem zdarzeń chat.chunk i chat.end. */
export interface MessageAccepted {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Identyfikator zapisanej wiadomości. */
  messageId: string;
  /** Prawda, gdy ta sama koperta (id) była już przyjęta; odpowiedź nie jest generowana drugi raz. */
  duplicate: boolean;
}

/** Wiadomość z historii rozmowy. */
export interface MessageInfo {
  /** Identyfikator wiadomości. */
  messageId: string;
  /** Kolejny numer wiadomości w bazie (rosnący); kursor stronicowania. */
  seq: number;
  /** user, assistant lub system. */
  role: string;
  /** Treść wiadomości. */
  text: string;
  /** complete, interrupted lub failed. */
  status: string;
  /** Czas zapisu. */
  createdAt: string;
}

/** Historia rozmowy (rosnąco po seq). */
export interface MessageList {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Wiadomości. */
  items: MessageInfo[];
  /** Prawda, gdy są dalsze wiadomości po ostatniej zwróconej. */
  hasMore: boolean;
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

/** Zapis wpisu pamięci (osadzenie liczy rdzeń lokalnie). */
export interface MemoryWrite {
  /** Rodzaj pamięci. */
  kind: MemoryKind;
  /** Treść wpisu. */
  text: string;
  /** Źródło wpisu (domyślnie user). */
  source?: string;
  /** Pewność 0–1 (domyślnie 1). */
  confidence?: number;
  /** Klasa retencji (domyślnie zależna od rodzaju). */
  retentionClass?: string;
}

/** Zmiana wpisu pamięci; pominięte pola zostają bez zmian. */
export interface MemoryUpdate {
  /** Nowa treść (osadzenie jest liczone ponownie). */
  text?: string;
  /** Nowa pewność 0–1. */
  confidence?: number;
  /** Nowy rodzaj. */
  kind?: MemoryKind;
}

/** Wpis pamięci. */
export interface MemoryItem {
  /** Identyfikator wpisu. */
  id: string;
  /** Rodzaj pamięci. */
  kind: MemoryKind;
  /** Treść wpisu. */
  text: string;
  /** Źródło wpisu. */
  source: string;
  /** Pewność 0–1. */
  confidence: number;
  /** Czas zapisu. */
  createdAt: string;
  /** Odległość kosinusowa od zapytania (tylko w wyszukiwaniu; mniejsza = bliżej). */
  distance?: number;
}

/** Wynik wyszukiwania lub listy pamięci. */
export interface MemoryList {
  /** Wpisy od najtrafniejszego. */
  items: MemoryItem[];
  /** semantic (indeks pgvector) albo text (zapas bez osadzeń). */
  mode: string;
}

/** Wynik usunięcia wpisu pamięci. */
export interface MemoryDeleted {
  /** Identyfikator wpisu. */
  id: string;
  /** Prawda: usunięcie twarde (bez cofnięcia). */
  hard: boolean;
  /** Identyfikator wpisu audytu do cofnięcia w ciągu 7 dni (audit.undo). */
  undoAuditId?: number;
}

/** Nowe zadanie kolejki. */
export interface JobCreate {
  /** Rodzaj zadania (obsługiwany przez workera). */
  kind: string;
  /** Krótki opis bez treści wiadomości. */
  title?: string;
  /** Prawda: zadanie czeka na zatwierdzenie (domyślnie fałsz). */
  requiresApproval?: boolean;
  /** Opóźnienie wykonania (od zatwierdzenia lub od utworzenia). */
  delaySeconds?: number;
  /** Parametry zadania. */
  payload?: JsonValue;
  /** Liczba prób (domyślnie 5). */
  maxAttempts?: number;
}

/** Zadanie kolejki. */
export interface JobInfo {
  /** Numer zadania. */
  id: number;
  /** Rodzaj zadania. */
  kind: string;
  /** Krótki opis. */
  title?: string;
  /** Stan zadania. */
  state: JobState;
  /** Najwcześniejszy czas wykonania. */
  runAt: string;
  /** Liczba wykonanych prób. */
  attempts: number;
  /** Dozwolona liczba prób. */
  maxAttempts: number;
  /** Czas utworzenia. */
  createdAt: string;
}

/** Lista zadań kolejki (od najnowszego). */
export interface JobList {
  /** Zadania. */
  items: JobInfo[];
}

/** Decyzja oczekująca lub rozstrzygnięta (mirror eksportu decyzji sesji administracyjnych). */
export interface DecisionInfo {
  /** Identyfikator w postaci konto-sesja8:id decyzji. */
  id: string;
  /** Rodzaj decyzji z eksportu (np. plan, point-acceptance, limit). */
  kind: string;
  /** Tytuł. */
  title: string;
  /** Streszczenie ≤ 300 znaków po redakcji sekretów. */
  summary: string;
  /** pending, resolved lub withdrawn. */
  state: string;
  /** Numer punktu planu. */
  pointNr?: number;
  /** Prawda: rozstrzygnięcie nieodwracalne (krytyczne). */
  irreversible: boolean;
  /** Konto sesji administracyjnej. */
  account?: string;
  /** Miejsce (konfiguracja) sesji. */
  place?: string;
  /** Tytuł sesji. */
  sessionTitle?: string;
  /** Kiedy rdzeń po raz pierwszy zobaczył decyzję. */
  firstSeenAt: string;
}

/** Lista decyzji (oczekujące najpierw). */
export interface DecisionList {
  /** Decyzje. */
  items: DecisionInfo[];
}

/** Wskazanie sesji, w której rozstrzyga się decyzję (wersja 1 eksportu: rdzeń tylko powiadamia i pokazuje). */
export interface DecisionShown {
  /** Identyfikator decyzji. */
  id: string;
  /** Konto sesji. */
  account?: string;
  /** Identyfikator sesji. */
  sessionId?: string;
  /** Miejsce sesji. */
  place?: string;
  /** Numer punktu. */
  pointNr?: number;
  /** Polecenie do wpisania w oknie sesji (nadzor-akceptuj lub nadzor-odrzuc). */
  instruction: string;
}

/** Zlecenie agenta w tle (z eksportu work-orders). */
export interface OrderInfo {
  /** Identyfikator zlecenia. */
  id: string;
  /** Sesja zlecająca. */
  sessionId?: string;
  /** Konto sesji. */
  account?: string;
  /** Rola agenta. */
  role?: string;
  /** Stan zlecenia (wartości OrderState lub z eksportu). */
  state: string;
  /** Tytuł. */
  title?: string;
  /** Dotychczasowy koszt w USD. */
  costUsd?: number;
}

/** Lista zleceń. */
export interface OrderList {
  /** Zlecenia. */
  items: OrderInfo[];
}

/** Uruchomienie agenta w tle (jedna lista parametrów wg części A §A4.13). */
export interface AgentStart {
  /** Sesja zlecająca (domyślnie sesja rdzenia). */
  sessionId?: string;
  /** Typ agenta (ogolny, planowanie, rozpoznanie, weryfikator, wykonawca). */
  agentType: string;
  /** Pełne zadanie dla agenta (nie trafia do dziennika audytowego). */
  task: string;
  /** Krótki opis. */
  description?: string;
  /** Etykieta modelu. */
  model?: string;
  /** Rola w zespole. */
  role?: string;
  /** Effort modelu. */
  effort?: string;
  /** Limit tur. */
  maxTurns?: number;
  /** Budżet w USD. */
  budgetUsd?: number;
  /** Ścieżki dozwolone do zapisu. */
  writeScope?: string[];
  /** Drzewo robocze agenta. */
  worktree?: string;
}

/** Wiadomość do agenta w tle. */
export interface AgentMessage {
  /** Treść wiadomości (nie trafia do dziennika audytowego). */
  text: string;
}

/** Stan agenta w tle. */
export interface AgentInfo {
  /** Sesja zlecająca. */
  sessionId: string;
  /** Numer agenta w sesji. */
  number: number;
  /** Stan agenta. */
  state: string;
  /** Typ agenta. */
  agentType?: string;
  /** Dotychczasowy koszt. */
  costUsd?: number;
  /** Parametry pominięte, bo adapter agentów ich jeszcze nie obsługuje. */
  ignoredParams?: string[];
}

/** Ustawienie autonomii kategorii (kategoria * = poziom domyślny). */
export interface AutonomySetting {
  /** Kategoria. */
  category: string;
  /** Ustawiony poziom. */
  level: AutonomyLevel;
  /** Najwyższy dozwolony poziom; 0 = kategoria wyłączona w kodzie. */
  lockedMaxLevel: number;
  /** Opis kategorii. */
  description: string;
}

/** Ustawienia autonomii. */
export interface AutonomyList {
  /** Poziom domyślny. */
  defaultLevel: AutonomyLevel;
  /** Ustawienia kategorii. */
  items: AutonomySetting[];
}

/** Zmiana poziomu autonomii kategorii. */
export interface AutonomyUpdate {
  /** Nowy poziom; 3 wymaga potwierdzenia biometrycznego (działanie krytyczne). */
  level: AutonomyLevel;
}

/** Wpis dziennika audytowego (bez treści). */
export interface AuditEntry {
  /** Numer wpisu. */
  id: number;
  /** Czas. */
  ts: string;
  /** device:id, admin:nazwa, rule:id lub system. */
  actor: string;
  /** command, content lub system. */
  plane: string;
  /** area.action. */
  action: string;
  /** read, change lub critical. */
  level: string;
  /** Skutek działania. */
  result: string;
  /** Rozmowa, której dotyczy wpis. */
  conversationId?: string;
  /** Prawda, gdy wpis ma token cofnięcia i nie został cofnięty. */
  undoable: boolean;
}

/** Wpisy dziennika audytowego (od najnowszego). */
export interface AuditList {
  /** Wpisy. */
  items: AuditEntry[];
}

/** Wyzwanie uwierzytelniające gniazdo WebSocket (ADR-12); odpowiedź to podpis nonce kluczem urządzenia. */
export interface AuthChallenge {
  /** Jednorazowa wartość do podpisania. */
  nonce: string;
  /** Czas na odpowiedź. */
  expiresInSeconds: number;
}

/** Odpowiedź na wyzwanie: podpis Ed25519 nad tekstem DANACO-TOO-WS-V1, nonce i deviceId rozdzielonymi znakiem nowego wiersza. */
export interface AuthResponse {
  /** Identyfikator urządzenia. */
  deviceId: string;
  /** Podpis (Base64). */
  signature: string;
  /** Ostatni odebrany seq — rdzeń wznawia od następnego zdarzenia. */
  lastEventId?: number;
}

/** Gniazdo uwierzytelnione; strumień zdarzeń rozpoczęty. */
export interface StreamReady {
  /** Identyfikator urządzenia. */
  deviceId: string;
  /** Wersja kontraktu rdzenia. */
  contractVersion: string;
  /** Aktualny numer zdarzenia rdzenia. */
  lastSeq: number;
  /** Prawda, gdy rdzeń odtwarza zaległe zdarzenia od lastEventId. */
  resumed: boolean;
}

/** Stan rdzenia: odpowiedź na brak możliwości wznowienia (E_RESUME_GAP) i na żądanie stanu. */
export interface SystemSnapshot {
  /** Aktualny numer zdarzenia. */
  lastSeq: number;
  /** Decyzje oczekujące. */
  pendingDecisions: number;
  /** Zadania czekające na zatwierdzenie. */
  pendingJobs: number;
  /** Agenci pracujący. */
  activeAgents: number;
  /** Liczba rozmów. */
  conversations: number;
  /** Kolejka kont modelu i rotacja (bez sekretów): mode, available, total, queue, switches24h, recent. */
  modelAccounts?: JsonValue;
}

/** Powiadomienie dla klientów (bez treści wiadomości osób trzecich). */
export interface Notification {
  /** decision, job, agent lub memory. */
  kind: string;
  /** Tytuł powiadomienia. */
  title: string;
  /** Identyfikator powiązanego zasobu. */
  refId?: string;
}

/** Wiadomość pocztowa z klasyfikacją (bez pełnej treści; fragment ograniczony, dla kodów jednorazowych brak). */
export interface MailMessageInfo {
  /** Numer wiadomości w rdzeniu. */
  id: number;
  /** Skrzynka (dnaharnowicz, dnaharnowicz-com, dnaharnowicz-nah). */
  account: string;
  /** Identyfikator wątku JMAP. */
  threadId?: string;
  /** Adres nadawcy. */
  sender: string;
  /** Nazwa nadawcy. */
  senderName?: string;
  /** Temat. */
  subject: string;
  /** Krótki fragment treści. */
  snippet?: string;
  /** Czas odebrania. */
  receivedAt: string;
  /** Nieprzeczytana. */
  unread: boolean;
  /** urgent, important, info lub noise. */
  label: string;
  /** Kategoria autonomii. */
  category: string;
  /** Pewność klasyfikacji 0–1. */
  confidence: number;
  /** Powody klasyfikacji. */
  reasons: string[];
}

/** Lista wiadomości (od najnowszej). */
export interface MailList {
  /** Wiadomości. */
  items: MailMessageInfo[];
}

/** Ciało POST /api/mail/{id}/draft. */
export interface MailDraftRequest {
  /** Wskazówka dla szkicu (do 300 znaków). */
  instruction?: string;
}

/** Szkic odpowiedzi albo informacja, że dla kategorii przygotowano tylko podsumowanie (state summary_only). */
export interface MailDraftInfo {
  /** Numer szkicu. */
  id?: number;
  /** Numer wiadomości. */
  messageId: number;
  /** Skrzynka nadawcza. */
  account?: string;
  /** Adresat. */
  recipient?: string;
  /** Temat odpowiedzi. */
  subject?: string;
  /** Treść szkicu. */
  body?: string;
  /** Kategoria autonomii. */
  category: string;
  /** Poziom autonomii 0–3. */
  level: number;
  /** Oznaczenie asystenta (poziomy 2–3). */
  labeled?: boolean;
  /** pending_approval, scheduled, sent, cancelled, failed, blocked lub summary_only. */
  state: string;
  /** Zadanie wysyłki w kolejce. */
  jobId?: number;
  /** Czas utworzenia. */
  createdAt?: string;
  /** Powód braku szkicu. */
  reason?: string;
}

/** Lista szkiców (od najnowszego). */
export interface MailDraftList {
  /** Szkice. */
  items: MailDraftInfo[];
}

/** Streszczenie wątku wiadomości; treść pobiera rdzeń przez JMAP, klient podaje tylko numer wiadomości. */
export interface MailSummary {
  /** Numer wiadomości. */
  messageId: number;
  /** Temat wiadomości. */
  subject: string;
  /** Adres nadawcy. */
  sender: string;
  /** Streszczenie (najwyżej 3000 znaków) albo fragment wiadomości. */
  summary: string;
  /** model (streszczenie modelu) albo snippet (fragment wiadomości, gdy model jest niedostępny). */
  source: string;
}

/** Wydarzenie kalendarza. */
export interface CalendarEventInfo {
  /** UID wydarzenia. */
  uid: string;
  /** Początek. */
  start: string;
  /** Koniec. */
  end: string;
  /** Tytuł. */
  summary: string;
  /** Wydarzenie całodniowe. */
  allDay: boolean;
}

/** Wydarzenia kalendarza (parametry od, do, limit). */
export interface CalendarEventList {
  /** Wydarzenia. */
  items: CalendarEventInfo[];
}

/** Ciało POST /api/calendar/proposal. */
export interface CalendarProposalRequest {
  /** Temat spotkania. */
  subject: string;
  /** Czas trwania 5–480 minut. */
  durationMinutes: number;
  /** Początek okna (domyślnie teraz). */
  windowStart?: string;
  /** Koniec okna (domyślnie +7 dni). */
  windowEnd?: string;
  /** Liczba propozycji (domyślnie 3). */
  count?: number;
}

/** Wolne okno czasu. */
export interface CalendarSlot {
  /** Początek. */
  start: string;
  /** Koniec. */
  end: string;
}

/** Propozycja terminów z gotowym tekstem odpowiedzi. */
export interface CalendarProposal {
  /** Temat. */
  subject: string;
  /** Wolne okna w godzinach pracy. */
  slots: CalendarSlot[];
  /** Tekst propozycji. */
  text: string;
}

/** Kontekst „co dzieje się teraz”: kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia. */
export interface ContextSnapshot {
  /** Czas wygenerowania. */
  generatedAt: string;
  /** Trwające i najbliższe 24 godziny wydarzenia. */
  calendar: JsonValue;
  /** Liczby nieprzeczytanych (poczta, telefon) i pilne wiadomości. */
  unread: JsonValue;
  /** Decyzje czekające na Danaco Official. */
  openDecisions: number;
  /** Zadania czekające na zatwierdzenie. */
  pendingApprovals: number;
}

/** Zdarzenie telefonu z Androida. */
export interface PhoneEventIn {
  /** Identyfikator zdarzenia z telefonu (idempotencja). */
  externalId: string;
  /** sms lub missed_call. */
  kind: string;
  /** Numer rozmówcy. */
  peer: string;
  /** Nazwa kontaktu. */
  peerName?: string;
  /** Treść SMS (nie jest zapisywana w całości). */
  text?: string;
  /** Czas zdarzenia. */
  occurredAt?: string;
}

/** Ciało POST /api/phone/events (do 50 zdarzeń). */
export interface PhoneEventsRequest {
  /** Zdarzenia. */
  events: PhoneEventIn[];
}

/** Zdarzenie telefonu po klasyfikacji. */
export interface PhoneEventInfo {
  /** Numer. */
  id: number;
  /** Identyfikator z telefonu. */
  externalId: string;
  /** sms lub missed_call. */
  kind: string;
  /** Rozmówca. */
  peer: string;
  /** Krótki fragment SMS. */
  snippet?: string;
  /** Czas zdarzenia. */
  occurredAt: string;
  /** urgent, important, info lub noise. */
  label: string;
  /** Kategoria autonomii. */
  category: string;
  /** Pewność 0–1. */
  confidence: number;
  /** Wysłano powiadomienie. */
  notified: boolean;
}

/** Wynik przyjęcia zdarzeń telefonu. */
export interface PhoneEventsResult {
  /** Przyjęte. */
  accepted: number;
  /** Pominięte duplikaty. */
  duplicates: number;
  /** Przyjęte zdarzenia. */
  items: PhoneEventInfo[];
}

/** Zmiana stanu zadania kolejki. */
export interface QueueChanged {
  /** Numer zadania. */
  jobId: number;
  /** Nowy stan. */
  state: JobState;
}

/** Sygnał żywotności połączenia (co 10 s; nie jest buforowany do wznowienia). */
export interface Heartbeat {
  /** Czas rdzenia. */
  time: string;
}

/** Odpowiedź punktu zdrowia (bez danych wrażliwych, dostępna bez podpisu). */
export interface HealthStatus {
  /** ok, gdy proces rdzenia działa. */
  status: string;
  /** Wersja rdzenia. */
  version: string;
  /** Skrót commita wydania. */
  sha: string;
}

/** Ładunek koperty o statusie error (bez danych treści). */
export interface ErrorPayload {
  /** Kod błędu z sekcji errors. */
  code: string;
  /** Opis po polsku, bez danych treści wiadomości. */
  message: string;
}

/** Wynik przerwania trwającej odpowiedzi modelu. */
export interface ChatCancelled {
  /** Identyfikator rozmowy. */
  conversationId: string;
  /** Prawda: odpowiedź trwała i została przerwana (koniec strumienia: chat.end z powodem interrupted). */
  cancelled: boolean;
}

/** Zużycie i koszt modelu w okresie (z wyniku procesu modelu, bez treści). */
export interface UsageSummary {
  /** Długość okresu w dniach. */
  days: number;
  /** Liczba odpowiedzi modelu. */
  calls: number;
  /** Tokeny wejścia. */
  inputTokens: number;
  /** Tokeny wyjścia. */
  outputTokens: number;
  /** Tokeny odczytane z pamięci podręcznej. */
  cacheReadTokens: number;
  /** Tokeny zapisane do pamięci podręcznej. */
  cacheWriteTokens: number;
  /** Łączny koszt w USD. */
  costUsd: number;
}

/** Agenci w tle wskazanej sesji. */
export interface AgentList {
  /** Agenci sesji. */
  items: AgentInfo[];
}

/** Wynik rozpoznawania mowy (pl-PL). */
export interface VoiceTranscript {
  /** Rozpoznany tekst. */
  text: string;
  /** Język rozpoznawania. */
  language: string;
  /** Liczba segmentów wyniku. */
  segments: number;
  /** Pewność pierwszego segmentu 0–1. */
  confidence?: number;
}

/** Żądanie syntezy mowy. */
export interface VoiceSpeak {
  /** Tekst do odczytania (do 4800 bajtów). */
  text: string;
  /** Tempo mowy 0,25–2,0 (domyślnie 1,0). */
  speakingRate?: number;
  /** Nazwa głosu (domyślnie z konfiguracji rdzenia). */
  voice?: string;
}

/** Dźwięk z syntezy mowy. */
export interface VoiceAudio {
  /** Dźwięk Ogg/Opus zakodowany w base64. */
  audio: string;
  /** audio/ogg (kodek Opus). */
  mimeType: string;
  /** Rozmiar dźwięku w bajtach przed kodowaniem. */
  bytes: number;
}

/** Potwierdzenie działania krytycznego z urządzenia: podpis kluczem urządzenia składany po biometrii albo haśle urządzenia. Podpisywany tekst: DANACO-TOO-CONFIRM-V1, deviceId, działanie, SHA-256 kanonicznego ciała bez pola confirmation, signedAt (znaki nowego wiersza między polami). */
export interface CredentialConfirmation {
  /** Sposób potwierdzenia na urządzeniu. */
  method: ConfirmationMethod;
  /** Czas Unix (sekundy) podpisania; okno ±120 s. */
  signedAt: number;
  /** Podpis Ed25519 (Base64, 64 bajty) kluczem urządzenia. */
  signature: string;
}

/** Ciało żądania DELETE /api/memory/{id}. Przy usunięciu miękkim ciało jest puste. Usunięcie twarde (parametr hard=1) jest nieodwracalne i wymaga pola confirmation podpisanego nad kanonicznym ciałem {"id": <id wpisu>, "hard": true} (działanie podpisu: memory.delete_hard). */
export interface MemoryDeleteRequest {
  /** Wymagane przy hard=1; podpis nad {id, hard:true}. */
  confirmation?: CredentialConfirmation;
}

/** Żądanie dodania dostępu do magazynu poświadczeń. secret zależy od rodzaju: mail_app_password {password, user?}; computer_tunnel {host, user, port?, privateKey albo password}; server_sudo {server, password, sshTarget?}; session_password {password}. */
export interface CredentialCreate {
  /** Rodzaj dostępu. */
  kind: CredentialKind;
  /** Nazwa dostępu (skrzynka, komputer, serwer, sesja); unikalna wśród aktywnych danego rodzaju. */
  name: string;
  /** Wartości sekretne wg rodzaju; nigdy nie wracają w odpowiedziach. */
  secret: JsonValue;
  /** Potwierdzenie krytyczne z urządzenia. */
  confirmation: CredentialConfirmation;
}

/** Opis dostępu w magazynie poświadczeń — bez wartości sekretów. */
export interface CredentialInfo {
  /** Identyfikator dostępu (UUID). */
  id: string;
  /** Rodzaj dostępu. */
  kind: CredentialKind;
  /** Nazwa dostępu. */
  name: string;
  /** Jawny zakres: np. {mailbox}, {host, user, port, auth}, {server}, {}. */
  scope: JsonValue;
  /** Stan dostępu. */
  state: CredentialState;
  /** Czas dodania. */
  createdAt: string;
  /** Czas odwołania. */
  revokedAt?: string;
  /** Czas ostatniego użycia przez asystenta. */
  lastUsedAt?: string;
}

/** Lista dostępów (aktywne i odwołane, od najnowszych). */
export interface CredentialList {
  /** Dostępy. */
  items: CredentialInfo[];
}

/** Wynik sprawdzenia dostępu. */
export interface CredentialCheckResult {
  /** Identyfikator dostępu. */
  id: string;
  /** Prawda: dostęp działa. */
  ok: boolean;
  /** Sposób potwierdzenia działania (jmap, ssh, sudo_nopasswd, sudo_password, stored) albo failed. */
  mode: string;
  /** Kod przyczyny porażki (auth_failed, unreachable, ssh_failed, sudo_failed, timeout) — bez szczegółów poświadczeń. */
  reason?: string;
  /** Czas sprawdzenia. */
  checkedAt: string;
}

/** Polecenie wykonania narzędzia na urządzeniu (rdzeń → urządzenie). Rdzeń wysyła je tylko w efekcie polecenia Danaco Official (tura Danaco Official); nigdy na skutek przychodzącej treści osób trzecich (ADR-15 pkt 5). */
export interface DeviceAction {
  /** Identyfikator działania; urządzenie odsyła go w device.action.result. */
  actionId: string;
  /** Nazwa narzędzia z rejestru (sekcja tools). */
  tool: string;
  /** Argumenty zgodne ze schematem narzędzia (argsSchema). */
  args: JsonValue;
  /** Urządzenie docelowe; domyślnie urządzenie rozpoczynające turę. */
  deviceId?: string;
}

/** Wynik wykonania narzędzia na urządzeniu (urządzenie → rdzeń). */
export interface DeviceActionResult {
  /** Identyfikator działania z device.action. */
  actionId: string;
  /** Prawda: narzędzie wykonane pomyślnie. */
  ok: boolean;
  /** Wynik narzędzia (kształt opisuje pole result rejestru). */
  result?: JsonValue;
  /** Opis błędu, gdy ok = false (bez danych wrażliwych). */
  error?: string;
}

/** Zdarzenia: typ → ładunek. */
export interface EventPayloads {
  'device.register': DeviceRegistration;
  'device.registered': DeviceRegistered;
  'device.pair_start': Empty;
  'device.list': Empty;
  'device.key_rotate': KeyRotation;
  'device.revoke': Empty;
  'device.result': DeviceActionResult;
  'conversation.create': ConversationCreate;
  'conversation.list': Empty;
  'conversation.history': Empty;
  'conversation.send': SendMessage;
  'chat.message': ChatUserMessage;
  'chat.chunk': ChatChunk;
  'chat.end': ChatEnd;
  'memory.write': MemoryWrite;
  'memory.update': MemoryUpdate;
  'memory.search': Empty;
  'memory.delete': MemoryDeleteRequest;
  'queue.list': Empty;
  'queue.enqueue': JobCreate;
  'queue.approve': Empty;
  'queue.reject': Empty;
  'queue.changed': QueueChanged;
  'decisions.list': Empty;
  'decisions.show': Empty;
  'decisions.refresh': Empty;
  'decisions.pending': DecisionInfo;
  'orders.list': Empty;
  'agents.start': AgentStart;
  'agents.status': Empty;
  'agents.message': AgentMessage;
  'agents.stop': Empty;
  'agents.state': OrderList;
  'notify.created': Notification;
  'autonomy.list': Empty;
  'autonomy.update': AutonomyUpdate;
  'mail.list': Empty;
  'mail.sync': Empty;
  'mail.draft': MailDraftRequest;
  'mail.draft_list': Empty;
  'mail.summary': Empty;
  'calendar.list': Empty;
  'calendar.sync': Empty;
  'calendar.propose': CalendarProposalRequest;
  'context.get': Empty;
  'phone.event': PhoneEventsRequest;
  'audit.list': Empty;
  'audit.undo': Empty;
  'system.snapshot': SystemSnapshot;
  'system.heartbeat': Heartbeat;
  'system.health': Empty;
  'stream.open': Empty;
  'auth.challenge': AuthChallenge;
  'auth.response': AuthResponse;
  'stream.ready': StreamReady;
  'error': ErrorPayload;
  'chat.cancel': Empty;
  'usage.summary': Empty;
  'memory.review_list': Empty;
  'memory.review_confirm': Empty;
  'agents.list': Empty;
  'voice.stt': Empty;
  'voice.tts': VoiceSpeak;
  'access.list': Empty;
  'access.add': CredentialCreate;
  'access.revoke': Empty;
  'access.check': Empty;
  'access.changed': CredentialInfo;
  'device.action': DeviceAction;
  'device.action.result': DeviceActionResult;
}
export type EventType = keyof EventPayloads;

export const EVENT_DIRECTIONS: Record<EventType, 'client_to_core' | 'core_to_client'> = {
  'device.register': 'client_to_core',
  'device.registered': 'core_to_client',
  'device.pair_start': 'client_to_core',
  'device.list': 'client_to_core',
  'device.key_rotate': 'client_to_core',
  'device.revoke': 'client_to_core',
  'device.result': 'client_to_core',
  'conversation.create': 'client_to_core',
  'conversation.list': 'client_to_core',
  'conversation.history': 'client_to_core',
  'conversation.send': 'client_to_core',
  'chat.message': 'client_to_core',
  'chat.chunk': 'core_to_client',
  'chat.end': 'core_to_client',
  'memory.write': 'client_to_core',
  'memory.update': 'client_to_core',
  'memory.search': 'client_to_core',
  'memory.delete': 'client_to_core',
  'queue.list': 'client_to_core',
  'queue.enqueue': 'client_to_core',
  'queue.approve': 'client_to_core',
  'queue.reject': 'client_to_core',
  'queue.changed': 'core_to_client',
  'decisions.list': 'client_to_core',
  'decisions.show': 'client_to_core',
  'decisions.refresh': 'client_to_core',
  'decisions.pending': 'core_to_client',
  'orders.list': 'client_to_core',
  'agents.start': 'client_to_core',
  'agents.status': 'client_to_core',
  'agents.message': 'client_to_core',
  'agents.stop': 'client_to_core',
  'agents.state': 'core_to_client',
  'notify.created': 'core_to_client',
  'autonomy.list': 'client_to_core',
  'autonomy.update': 'client_to_core',
  'mail.list': 'client_to_core',
  'mail.sync': 'client_to_core',
  'mail.draft': 'client_to_core',
  'mail.draft_list': 'client_to_core',
  'mail.summary': 'client_to_core',
  'calendar.list': 'client_to_core',
  'calendar.sync': 'client_to_core',
  'calendar.propose': 'client_to_core',
  'context.get': 'client_to_core',
  'phone.event': 'client_to_core',
  'audit.list': 'client_to_core',
  'audit.undo': 'client_to_core',
  'system.snapshot': 'core_to_client',
  'system.heartbeat': 'core_to_client',
  'system.health': 'client_to_core',
  'stream.open': 'client_to_core',
  'auth.challenge': 'core_to_client',
  'auth.response': 'client_to_core',
  'stream.ready': 'core_to_client',
  'error': 'core_to_client',
  'chat.cancel': 'client_to_core',
  'usage.summary': 'client_to_core',
  'memory.review_list': 'client_to_core',
  'memory.review_confirm': 'client_to_core',
  'agents.list': 'client_to_core',
  'voice.stt': 'client_to_core',
  'voice.tts': 'client_to_core',
  'access.list': 'client_to_core',
  'access.add': 'client_to_core',
  'access.revoke': 'client_to_core',
  'access.check': 'client_to_core',
  'access.changed': 'core_to_client',
  'device.action': 'core_to_client',
  'device.action.result': 'client_to_core',
};

export const ERRORS = {
  E_BAD_REQUEST: { httpStatus: 400, message: "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format." },
  E_UNAUTHORIZED: { httpStatus: 401, message: "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane." },
  E_FORBIDDEN: { httpStatus: 403, message: "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia." },
  E_NOT_FOUND: { httpStatus: 404, message: "Nie znaleziono żądanego zasobu." },
  E_CONFLICT: { httpStatus: 409, message: "Działanie niemożliwe w obecnym stanie zasobu." },
  E_PAIRING_CODE_INVALID: { httpStatus: 403, message: "Kod rejestracji jest nieprawidłowy lub został już użyty." },
  E_PAIRING_CODE_EXPIRED: { httpStatus: 403, message: "Kod rejestracji wygasł (ważność 10 minut)." },
  E_DEVICE_REVOKED: { httpStatus: 403, message: "Urządzenie zostało odwołane; zarejestruj je ponownie." },
  E_REPLAY: { httpStatus: 409, message: "Powtórzony identyfikator lub nonce; żądanie odrzucone." },
  E_RESUME_GAP: { httpStatus: 409, message: "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa." },
  E_CONTRACT_VERSION: { httpStatus: 426, message: "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację." },
  E_RATE_LIMITED: { httpStatus: 429, message: "Zbyt wiele żądań; spróbuj ponownie za chwilę." },
  E_EXTERNAL_ORIGIN_BLOCKED: { httpStatus: 422, message: "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi." },
  E_MODEL_UNAVAILABLE: { httpStatus: 503, message: "Model jest chwilowo niedostępny." },
  E_AGENT_UNAVAILABLE: { httpStatus: 503, message: "Agenci w tle są niedostępni lub odrzucili zlecenie." },
  E_INTEGRATION_UNAVAILABLE: { httpStatus: 503, message: "Usługa zewnętrzna (poczta JMAP albo kalendarz CalDAV) jest niedostępna lub nieskonfigurowana." },
  E_VOICE_UNAVAILABLE: { httpStatus: 503, message: "Usługa mowy jest niedostępna lub nie jest skonfigurowana." },
  E_DATABASE_UNAVAILABLE: { httpStatus: 503, message: "Baza danych rdzenia jest niedostępna." },
  E_CONFIRMATION_REQUIRED: { httpStatus: 403, message: "Działanie krytyczne wymaga potwierdzenia z urządzenia (biometria albo hasło urządzenia); brak lub zły podpis potwierdzenia." },
  E_CREDENTIAL_REVOKED: { httpStatus: 409, message: "Dostęp został odwołany i nie może być użyty ani sprawdzony." },
  E_CREDENTIAL_KEY_UNAVAILABLE: { httpStatus: 503, message: "Sejf dostępów jest niedostępny: brak lub nieprawidłowy klucz szyfrujący na serwerze." },
  E_INTERNAL: { httpStatus: 500, message: "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym." },
} as const;
export type ErrorCode = keyof typeof ERRORS;

