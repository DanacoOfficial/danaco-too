/**
 * Klient rdzenia: rozmowa przez WebSocket (wyzwanie → podpis → stream.ready), tworzenie rozmowy przez podpisane REST.
 * WebSocket żyje w panelu bocznym (strona rozszerzenia, nie service worker MV3, który bywa wstrzymywany).
 */
import { EnvelopeStatus, type ChatChunk, type ChatEnd, type ConversationInfo, type Envelope } from './contract.ts';
import { signChallenge, signedHeaders, type Signer } from './signing.ts';
import type { CorePaths } from './paths.ts';

export type ConnectionState = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'revoked' | 'unauthorized' | 'closed';

export interface CoreClientOptions {
  origin: string;
  deviceId: string;
  signer: Signer;
  paths: CorePaths;
  WebSocketImpl?: typeof WebSocket;
  fetchImpl?: typeof fetch;
  /** Czas oczekiwania na wyzwanie; po nim łączymy się bez uwierzytelnienia (atrapa rdzenia bez wyzwań). */
  challengeGraceMs?: number;
  reconnectDelaysMs?: number[];
}

export interface CoreClientEvents {
  state(state: ConnectionState, detail?: string): void;
  chunk(chunk: ChatChunk, envelope: Envelope): void;
  end(end: ChatEnd, envelope: Envelope): void;
  error(code: string, message: string, correlationId?: string): void;
}

const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_REVOKED = 4403;

export function wsUrl(origin: string, path: string): string {
  const u = new URL(path, origin);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

export function newEnvelope(type: string, sessionId: string, payload: Envelope['payload'], status: Envelope['status'] = EnvelopeStatus.OK): Envelope {
  return { type, id: crypto.randomUUID(), sessionId, payload, status, timestamp: new Date().toISOString() };
}

export class CoreClient {
  state: ConnectionState = 'idle';
  private ws: WebSocket | null = null;
  private lastSeq: number | null = null;
  private attempt = 0;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly handlers: Partial<CoreClientEvents> = {};
  private readonly WS: typeof WebSocket;
  private readonly doFetch: typeof fetch;

  private readonly opts: CoreClientOptions;

  constructor(opts: CoreClientOptions) {
    this.opts = opts;
    this.WS = opts.WebSocketImpl ?? WebSocket;
    this.doFetch = opts.fetchImpl ?? fetch.bind(globalThis);
  }

  on<K extends keyof CoreClientEvents>(name: K, fn: CoreClientEvents[K]): void {
    this.handlers[name] = fn;
  }

  private emit<K extends keyof CoreClientEvents>(name: K, ...args: Parameters<CoreClientEvents[K]>): void {
    (this.handlers[name] as ((...a: unknown[]) => void) | undefined)?.(...args);
  }

  private setState(state: ConnectionState, detail?: string): void {
    this.state = state;
    this.emit('state', state, detail);
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close(1000);
    this.ws = null;
    this.setState('closed');
  }

  private open(): void {
    this.setState(this.attempt === 0 ? 'connecting' : 'reconnecting');
    let ws: WebSocket;
    try {
      ws = new this.WS(wsUrl(this.opts.origin, this.opts.paths.ws));
    } catch (e) {
      this.scheduleReconnect(String(e));
      return;
    }
    this.ws = ws;
    let authenticated = false;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;

    ws.onopen = () => {
      graceTimer = setTimeout(() => {
        // brak wyzwania: atrapa rdzenia bez uwierzytelnienia (produkcyjny rdzeń wysyła wyzwanie natychmiast)
        if (!authenticated && this.ws === ws) {
          authenticated = true;
          this.attempt = 0;
          this.setState('ready', 'bez uwierzytelnienia');
        }
      }, this.opts.challengeGraceMs ?? 1200);
    };
    ws.onmessage = (event: MessageEvent) => {
      void this.handleMessage(ws, String(event.data), () => {
        authenticated = true;
        clearTimeout(graceTimer);
      });
    };
    ws.onclose = (event: CloseEvent) => {
      clearTimeout(graceTimer);
      if (this.ws === ws) this.ws = null;
      if (this.stopped) return;
      if (event.code === CLOSE_REVOKED) return this.setState('revoked', 'Urządzenie odwołane.');
      if (event.code === CLOSE_UNAUTHORIZED) return this.setState('unauthorized', 'Rdzeń odrzucił podpis urządzenia.');
      this.scheduleReconnect();
    };
    ws.onerror = () => { /* zamknięcie obsłuży onclose */ };
  }

  private scheduleReconnect(detail?: string): void {
    const delays = this.opts.reconnectDelaysMs ?? [500, 1000, 2000, 5000, 15000];
    const wait = delays[Math.min(this.attempt, delays.length - 1)] ?? 15000;
    this.attempt += 1;
    this.setState('reconnecting', detail);
    this.timer = setTimeout(() => { if (!this.stopped) this.open(); }, wait);
  }

  private async handleMessage(ws: WebSocket, raw: string, markAuthenticated: () => void): Promise<void> {
    let env: Envelope;
    try {
      env = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    if (typeof env.seq === 'number') this.lastSeq = env.seq;
    const payload = (env.payload ?? {}) as Record<string, unknown>;
    switch (env.type) {
      case 'auth.challenge': {
        markAuthenticated();
        const nonce = String(payload['nonce'] ?? '');
        const signature = await signChallenge(this.opts.signer, nonce, this.opts.deviceId);
        const body: Record<string, unknown> = { deviceId: this.opts.deviceId, signature };
        if (this.lastSeq !== null) body['lastEventId'] = this.lastSeq;
        ws.send(JSON.stringify(newEnvelope('auth.response', 'system', body as Envelope['payload'])));
        return;
      }
      case 'stream.ready':
        markAuthenticated();
        this.attempt = 0;
        this.setState('ready');
        return;
      case 'chat.chunk':
        this.emit('chunk', payload as unknown as ChatChunk, env);
        return;
      case 'chat.end':
        this.emit('end', payload as unknown as ChatEnd, env);
        return;
      case 'error':
        this.emit('error', String(payload['code'] ?? 'E_UNKNOWN'), String(payload['message'] ?? ''), env.correlationId);
        return;
      default:
    }
  }

  /** Wysyła wiadomość użytkownika; zwraca identyfikator koperty (klucz idempotencji). */
  sendChat(conversationId: string, text: string): string {
    if (!this.ws || this.state !== 'ready') throw new Error('Brak połączenia z rdzeniem.');
    const env = newEnvelope('chat.message', conversationId, { conversationId, text });
    this.ws.send(JSON.stringify(env));
    return env.id;
  }

  /** Zakłada rozmowę; gdy rdzeń nie ma tej trasy (404), zwraca identyfikator lokalny. */
  async createConversation(title: string): Promise<string> {
    const path = this.opts.paths.conversations;
    const body = JSON.stringify({ title });
    const headers = await signedHeaders(this.opts.signer, 'POST', path, body, this.opts.deviceId);
    const res = await this.doFetch(this.opts.origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body, credentials: 'omit',
    });
    if (res.status === 404) return crypto.randomUUID();
    if (!res.ok) throw new Error(`Rdzeń odmówił założenia rozmowy (HTTP ${res.status}).`);
    const info = (await res.json()) as ConversationInfo;
    return info.conversationId;
  }
}
