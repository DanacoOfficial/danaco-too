// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/client.ts
// Responsibility:   Implements client.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Klient HTTP rdzenia: podpisane żądania (decyzja „Uwierzytelnienie urządzeń”), błędy typowane, strumień zdarzeń SSE przez fetch.
import type {
  AutonomyList, AutonomySetting, AuditList, CalendarEventList, ContextSnapshot, ConversationInfo, ConversationList,
  CredentialCheckResult, CredentialCreate, CredentialInfo, CredentialList, DecisionList, DecisionShown, DeviceActionResult, DeviceList,
  DeviceRegistered, Envelope, HealthStatus, JobInfo, MailDraftInfo, MailDraftList, MailList, MailSummary, MemoryDeleted, MemoryItem,
  MemoryList, MemoryUpdate, MemoryWrite, MessageAccepted, MessageInfo, MessageList, OrderList, SystemSnapshot, UsageSummary,
} from '@danaco-too/contract';
import { clockOffset, setFromHeaderDate } from './time.ts';
import { REGISTRATION_IDENTIFIER, signatureHeaders } from './signature.ts';
import { collectHistory, type HistoryPage } from './conversation.ts';
import { ParserSse } from './sse.ts';
import { SILENCE_LIMIT_MS, LIMIT_READINESS_MS } from './ws.ts';
import { codeMessage, titleError } from '../text/errors.ts';
import { t, TEXT } from '../text/pl.ts';
import { CALENDAR_PAGE_SIZE, HISTORY_PAGE_SIZE, PAGE_SIZE, SEARCH_PAGE_SIZE } from './config.ts';

/** Błąd rdzenia: `message` to komunikat dla użytkownika (co się stało), `description` — co zrobić, `details` — kod i komunikat serwera. */
export class CoreError extends Error {
  readonly code: string;
  readonly status: number;
  readonly description: string;
  readonly details: string;
  constructor(code: string, serverMessage: string | undefined, status: number) {
    super(titleError(code, serverMessage));
    this.name = 'CoreError';
    this.code = code;
    this.status = status;
    this.description = codeMessage(code).description;
    this.details = serverMessage && serverMessage !== this.message ? `${code}: ${serverMessage}` : t(TEXT.general.errorCode, { code });
  }
  /** Getter zwraca true, gdy brakuje połączenia z rdzeniem (sieć, DNS, przekroczony czas). */
  get offline(): boolean {
    return this.code === 'E_OFFLINE';
  }
  /** Rdzeń odwołał to urządzenie (E_DEVICE_REVOKED / WS 4403) — jedyny powód, dla którego klient kasuje tożsamość. */
  get revoked(): boolean {
    return this.code === 'E_DEVICE_REVOKED';
  }
  /** Rdzeń nie przyjął podpisu (401): zły znacznik czasu, nonce albo klucz. Tożsamości NIE kasujemy. */
  get unauthorized(): boolean {
    return this.status === 401 || this.code === 'E_UNAUTHORIZED';
  }
}

/**
 * Błąd rdzenia odpowiadający zamknięciu kanału WebSocket kodem uwierzytelnienia albo null, gdy to zwykłe rozłączenie:
 * 4403 (urządzenie odwołane) zawsze; 4401 tylko przed gotowością strumienia — po gotowości oznacza na przykład brak odpowiedzi na
 * okresowe wyzwanie (uśpienie komputera), więc traktujemy je jak zwykłe rozłączenie i łączymy się ponownie.
 */
export function channelAuthorizationError(error: { code: number; beforeReady: boolean }): CoreError | null {
  if (error.code === 4403) return new CoreError('E_DEVICE_REVOKED', undefined, 403);
  if (error.code === 4401 && error.beforeReady) return new CoreError('E_UNAUTHORIZED', undefined, 401);
  return null;
}

/** Jak klient reaguje na błąd połączenia: kasuje tożsamość tylko po odwołaniu urządzenia. */
export type ErrorReaction = 'revoked' | 'denial-signature' | 'other';

export function errorReaction(error: unknown): ErrorReaction {
  if (!(error instanceof CoreError)) return 'other';
  if (error.revoked) return 'revoked';
  if (error.unauthorized) return 'denial-signature';
  return 'other';
}

/**
 * Klasa liczy kolejne odmowy podpisu (401 / 4401 przed gotowością). Odmowa, po której zegar urządzenia został skorygowany
 * z nagłówka Date, jest wyjaśniona przesunięciem i zeruje licznik; dopiero seria odmów przy poprawnym zegarze oznacza
 * problem z kluczem — wtedy (co `prog` odmów) zwraca true: pora zaproponować ponowne parowanie. Tożsamości nie kasuje.
 */
export class SignatureRefusalCounter {
  private refusals = 0;
  private readonly prog: number;
  constructor(prog: number = 3) {
    this.prog = prog;
  }
  /** Połączenie doszło do gotowości — odmowy ustają. */
  reset(): void {
    this.refusals = 0;
  }
  refusal(correctedClock: boolean): boolean {
    this.refusals = correctedClock ? 0 : this.refusals + 1;
    return this.refusals > 0 && this.refusals % this.prog === 0;
  }
}

/** Pomiar czasu odpowiedzi dłuższy niż to nie nadaje się do korekty zegara z nagłówka Date. */
const MAX_RTT_CORRECTION_MS = 5_000;

export type Fetcher = (address: string, options?: RequestInit) => Promise<Response>;

export interface ConfirmationIdentity {
  deviceId: string;
  privateKey: CryptoKey;
}

export class CoreClient {
  private identity: ConfirmationIdentity | null = null;
  private readonly base: string;
  private readonly fetcher: Fetcher;
  private readonly timeLimitMs: number;
  private readonly limitReadinessMs: number;
  private readonly silenceLimitMs: number;
  constructor(base: string = '', fetcher: Fetcher = (a, o) => fetch(a, o), timeLimitMs: number = 20_000,
    limits: { readinessMs?: number; silenceMs?: number } = {}) {
    this.base = base;
    this.fetcher = fetcher;
    this.timeLimitMs = timeLimitMs;
    this.limitReadinessMs = limits.readinessMs ?? LIMIT_READINESS_MS;
    this.silenceLimitMs = limits.silenceMs ?? SILENCE_LIMIT_MS;
  }

  setIdentity(identity: ConfirmationIdentity | null): void {
    this.identity = identity;
  }

  private async execute(method: string, path: string, body: string | undefined, headers: Record<string, string>,
    signal?: AbortSignal): Promise<Response> {
    const options: RequestInit = { method: method, headers: headers };
    if (body !== undefined) options.body = body;
    options.signal = signal ?? AbortSignal.timeout(this.timeLimitMs);
    const sent = Date.now();
    let answer: Response;
    try {
      answer = await this.fetcher(this.base + path, options);
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreError('E_OFFLINE', undefined, 0);
    }
    // Korekta zegara z nagłówka Date każdej odpowiedzi (także 401): kolejny podpis dostaje poprawiony znacznik czasu.
    const received = Date.now();
    if (received - sent < MAX_RTT_CORRECTION_MS) {
      try { setFromHeaderDate(answer.headers?.get('date') ?? null, sent, received); } catch { /* Mocki w testach nie mają nagłówków. */ }
    }
    return answer;
  }

  /**
   * Wysyła podpisane żądanie. Gdy rdzeń odpowie 401, a z jego nagłówka Date wynika inna korekta zegara niż użyta w podpisie,
   * ponawia je raz z poprawionym znacznikiem czasu (okno znacznika rdzenia to ±120 s).
   */
  private async executeSigned(method: string, path: string, body: string | undefined,
    headers: () => Promise<Record<string, string>>): Promise<Response> {
    const before = clockOffset();
    const reply = await this.execute(method, path, body, await headers());
    if (reply.status === 401 && clockOffset() !== before) {
      return this.execute(method, path, body, await headers());
    }
    return reply;
  }

  private async buildError(answer: Response): Promise<CoreError> {
    let code = `HTTP_${answer.status}`;
    let message: string | undefined;
    try {
      const data = (await answer.json()) as { code?: string; message?: string; payload?: { code?: string; message?: string } };
      const payload = data.payload ?? data;
      if (payload.code) code = payload.code;
      if (payload.message) message = payload.message;
    } catch {
      /* Ciało nie jest JSON — zostaje komunikat ogólny. */
    }
    return new CoreError(code, message, answer.status);
  }

  async health(): Promise<HealthStatus> {
    const reply = await this.execute('GET', '/api/health', undefined, {});
    if (!reply.ok) throw await this.buildError(reply);
    return (await reply.json()) as HealthStatus;
  }

  /** Metoda rejestruje urządzenie kodem jednorazowym, a żądanie podpisuje rejestrowanym kluczem (dowód posiadania). */
  async register(code: string, name: string, publicKey: string, privateKey: CryptoKey): Promise<DeviceRegistered> {
    const path = '/api/devices/registration';
    const body = JSON.stringify({ pairingCode: code, deviceName: name, deviceType: 'browser', publicKey: publicKey });
    const reply = await this.executeSigned('POST', path, body, async () =>
      ({ 'Content-Type': 'application/json', ...(await signatureHeaders(privateKey, 'POST', path, body, REGISTRATION_IDENTIFIER)) }));
    if (!reply.ok) throw await this.buildError(reply);
    return (await reply.json()) as DeviceRegistered;
  }

  private async signed(method: string, path: string, body: string | undefined): Promise<Record<string, string>> {
    if (!this.identity) throw new CoreError('E_UNAUTHORIZED', undefined, 401);
    const signature = await signatureHeaders(this.identity.privateKey, method, path, body ?? '', this.identity.deviceId);
    const headers: Record<string, string> = { ...signature };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return headers;
  }

  async task<T>(method: string, path: string, body?: unknown): Promise<T> {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const reply = await this.executeSigned(method, path, text, () => this.signed(method, path, text));
    if (!reply.ok) throw await this.buildError(reply);
    return (await reply.json()) as T;
  }

  // Ta sekcja dotyczy tematu: trasy.
  state = () => this.task<SystemSnapshot>('GET', '/api/status');
  conversations = (limit = PAGE_SIZE) => this.task<ConversationList>('GET', `/api/conversations?limit=${limit}`);
  createConversation = (title?: string) => this.task<ConversationInfo>('POST', '/api/conversations', title ? { title: title } : {});
  historyItems = (id: string, after = 0, limit = HISTORY_PAGE_SIZE) =>
    this.task<MessageList>('GET', `/api/conversations/${encodeURIComponent(id)}/messages?after=${after}&limit=${limit}`);
  /** Metoda pobiera całą rozmowę: kolejne strony (po = seq ostatniej wiadomości), dopóki hasMore; w wyniku jest koniec rozmowy (do 2000 wiadomości). */
  fullHistory = (id: string, max?: number): Promise<HistoryPage<MessageInfo>> =>
    collectHistory<MessageInfo>((after) => this.historyItems(id, after), max);
  send = (id: string, text: string, clientId: string) =>
    this.task<MessageAccepted>('POST', `/api/conversations/${encodeURIComponent(id)}/messages`, { text: text, clientId });
  decisions = (state?: string) => this.task<DecisionList>('GET', `/api/decisions${state ? `?status=${state}` : ''}`);
  refreshDecisions = () => this.task<DecisionList>('POST', '/api/decisions/refresh', {});
  showInSession = (id: string) => this.task<DecisionShown>('POST', `/api/decisions/${encodeURIComponent(id)}/show-in-session`, {});
  orders = () => this.task<OrderList>('GET', '/api/work-orders');
  autonomy = () => this.task<AutonomyList>('GET', '/api/autonomy');
  setAutonomy = (category: string, level: number) =>
    this.task<AutonomySetting>('PUT', `/api/autonomy/${encodeURIComponent(category)}`, { level: level });
  audit = (limit = PAGE_SIZE) => this.task<AuditList>('GET', `/api/audit?limit=${limit}`);
  undo = (auditId: number) => this.task<Record<string, unknown>>('POST', `/api/audit/${auditId}/undo`, {});
  devices = () => this.task<DeviceList>('GET', '/api/devices');
  /** Metoda odsyła wynik narzędzia urządzenia (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”) trasą HTTP, dla klientów na kanale SSE (rozszerzenie). Żądanie jest podpisane jak każde inne. */
  sendActionResult = (result: DeviceActionResult) =>
    this.task<Record<string, never>>('POST', '/api/devices/action-result', result);

  // Pamięć.
  memorySearch = (q: string, limit = SEARCH_PAGE_SIZE) => this.task<MemoryList>('GET', `/api/memory/search?q=${encodeURIComponent(q)}&limit=${limit}`);
  memoryOverview = (limit = PAGE_SIZE) => this.task<MemoryList>('GET', `/api/memory/review?limit=${limit}`);
  memorySave = (entry: MemoryWrite) => this.task<MemoryItem>('POST', '/api/memory', entry);
  memoryChange = (id: string, change: MemoryUpdate) => this.task<MemoryItem>('PUT', `/api/memory/${encodeURIComponent(id)}`, change);
  memoryRemove = (id: string) => this.task<MemoryDeleted>('DELETE', `/api/memory/${encodeURIComponent(id)}`);
  memoryConfirm = (id: string) => this.task<MemoryItem>('POST', `/api/memory/${encodeURIComponent(id)}/confirm`, {});

  // Poniższe metody pobierają kontekst, kalendarz i koszt.
  context = () => this.task<ContextSnapshot>('GET', '/api/context');
  calendar = (limit = CALENDAR_PAGE_SIZE) => this.task<CalendarEventList>('GET', `/api/calendar?limit=${limit}`);
  cost = (days = 1) => this.task<UsageSummary>('GET', `/api/cost?days=${days}`);

  // Poniższe metody obsługują wiadomości (poczta).
  mail = (label?: string, unread = false, limit = PAGE_SIZE) =>
    this.task<MailList>('GET', `/api/mail?limit=${limit}${label ? `&label=${encodeURIComponent(label)}` : ''}${unread ? '&unread=1' : ''}`);
  refreshMail = () => this.task<JobInfo>('POST', '/api/mail/refresh', {});
  mailDrafts = (limit = PAGE_SIZE) => this.task<MailDraftList>('GET', `/api/mail/drafts?limit=${limit}`);
  replyDraft = (id: number, instruction?: string) =>
    this.task<MailDraftInfo>('POST', `/api/mail/${id}/draft`, instruction ? { instruction: instruction } : {});
  /** Streszczenie wątku: klient podaje tylko numer wiadomości, treść pobiera rdzeń przez JMAP (ADR-0003). */
  mailSummary = (id: number) => this.task<MailSummary>('POST', `/api/mail/${id}/summary`, {});
  approveTask = (id: number) => this.task<JobInfo>('POST', `/api/queue/${id}/approve`, {});
  rejectTask = (id: number) => this.task<JobInfo>('POST', `/api/queue/${id}/reject`, {});

  // Poniższe metody obsługują dostępy (magazyn poświadczeń).
  accesses = () => this.task<CredentialList>('GET', '/api/credentials');
  addAccess = (task: CredentialCreate) => this.task<CredentialInfo>('POST', '/api/credentials', task);
  revokeAccess = (id: string) => this.task<CredentialInfo>('DELETE', `/api/credentials/${encodeURIComponent(id)}`);
  checkAccess = (id: string) => this.task<CredentialCheckResult>('POST', `/api/credentials/${encodeURIComponent(id)}/verify`, {});

  /** Metoda zwraca tożsamość do składania potwierdzeń działań krytycznych (null przed zalogowaniem). */
  identityForConfirmations(): ConfirmationIdentity | null {
    return this.identity;
  }

  /**
   * Otwiera strumień zdarzeń SSE (GET /api/events, podpisane nagłówki) i wywołuje `onEvent` dla każdej koperty.
   * Zwraca, gdy strumień się zakończy; błędy HTTP i sieci jako BladRdzenia. Nagłówki muszą dojść w ciągu 15 s, a w otwartym
   * strumieniu każda cisza dłuższa niż 35 s (rdzeń wysyła heartbeat) kończy się E_OFFLINE — wywołujący łączy się ponownie.
   */
  async stream(lastId: number | null, onEvent: (envelope: Envelope) => void, signal: AbortSignal,
    onOpen?: () => void, toBytes?: () => void): Promise<void> {
    if (signal.aborted) return;
    const path = '/api/events';
    const before = clockOffset();
    let headers = await this.signed('GET', path, undefined);
    headers['Accept'] = 'text/event-stream';
    if (lastId !== null) headers['Last-Event-ID'] = String(lastId);

    const internal = new AbortController();
    const interrupt = (): void => internal.abort();
    signal.addEventListener('abort', interrupt, { once: true });
    // Okno wyścigu: sygnał mógł zostać przerwany między sprawdzeniem na wejściu a podpięciem słuchacza — zdarzenie „abort”
    // wtedy już nie nadejdzie, więc sprawdzamy ponownie i kończymy, zanim ruszy żądanie.
    if (signal.aborted) { signal.removeEventListener('abort', interrupt); return; }
    let elapsed = false;
    let clock: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number): void => {
      if (clock !== undefined) clearTimeout(clock);
      clock = setTimeout(() => { elapsed = true; internal.abort(); }, ms);
    };
    try {
      arm(this.limitReadinessMs);
      let reply: Response;
      try {
        reply = await this.execute('GET', path, undefined, headers, internal.signal);
        if (reply.status === 401 && clockOffset() !== before) {
          // Zegar urządzenia różnił się od zegara rdzenia: jeden powtórzony podpis ze skorygowanym znacznikiem czasu.
          headers = { ...(await this.signed('GET', path, undefined)), Accept: 'text/event-stream' };
          if (lastId !== null) headers['Last-Event-ID'] = String(lastId);
          reply = await this.execute('GET', path, undefined, headers, internal.signal);
        }
      } catch (error) {
        if (elapsed && !signal.aborted) throw new CoreError('E_OFFLINE', undefined, 0);
        throw error;
      }
      if (!reply.ok || !reply.body) throw await this.buildError(reply);
      arm(this.silenceLimitMs);
      onOpen?.();
      const reader = reply.body.getReader();
      const decoder = new TextDecoder();
      const parser = new ParserSse();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          arm(this.silenceLimitMs);
          toBytes?.();
          for (const z of parser.load(decoder.decode(value, { stream: true }))) {
            try {
              onEvent(JSON.parse(z.data) as Envelope);
            } catch {
              /* Uszkodzona ramka — pomijamy, strumień trwa. */
            }
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        throw new CoreError('E_OFFLINE', undefined, 0);
      }
    } finally {
      if (clock !== undefined) clearTimeout(clock);
      signal.removeEventListener('abort', interrupt);
      internal.abort();
    }
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
