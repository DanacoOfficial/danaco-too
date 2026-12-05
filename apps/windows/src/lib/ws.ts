// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/ws.ts
// Responsibility:   Implements ws.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Sesja WebSocket z rdzeniem (decyzje „Kanał: WebSocket + SSE/HTTP” i „Uwierzytelnienie urządzeń”): wyzwanie, następnie podpis, następnie strumień, wznowienie od lastEventId, ponawianie.
import type { Envelope } from '@danaco-too/contract';

export type ConnectionState = 'unpaired' | 'connecting' | 'authenticating' | 'connected' | 'offline' | 'revoked';

export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface ActionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface WsOptions {
  url: string;
  sign(nonce: string): Promise<{ deviceId: string; signature: string }>;
  onEvent(e: Envelope): void;
  onState(s: ConnectionState): void;
  factory?(url: string): SocketLike;
  schedule?(f: () => void, ms: number): unknown;
  delay?(attempt: number): number;
  onGap?(): void;
  /**
   * To jest wykonawca narzędzi urządzenia (ADR-15 pkt 1–2). Jest wywoływany wyłącznie dla kopert `device.action`
   * na uwierzytelnionym (sparowanym) gnieździe — czyli w turze Danaco Official, którą rozpoznaje rdzeń.
   * Zwraca wynik, który sesja odsyła rdzeniowi kopertą `device.action.result`.
   */
  executeAction?(tool: string, args: unknown): Promise<ActionResult>;
  /** Limit czasu od otwarcia gniazda do stream.ready — obejmuje wyzwanie, podpis i odpowiedź (domyślnie 15 s). */
  readinessLimitMs?: number;
  /** Limit ciszy w kanale; każda ramka, także system.heartbeat, odnawia odliczanie (domyślnie 35 s). */
  silenceLimitMs?: number;
}

const CODE_REVOKED = 4403;
export const READINESS_LIMIT_MS = 15_000;
export const SILENCE_LIMIT_MS = 35_000;

export const defaultDelay = (attempt: number): number => Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));

export function wsAddress(coreUrl: string): string {
  return coreUrl.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws';
}

export class WsSession {
  private socket: SocketLike | null = null;
  private lastSeq: number | undefined;
  private attempt = 0;
  private stopped = false;
  /** Gniazdo doszło do stream.ready — dopiero wtedy wolno wykonywać narzędzia urządzenia (sesja Danaco Official). */
  private authenticated = false;
  private readyClock: ReturnType<typeof setTimeout> | undefined;
  private silenceClock: ReturnType<typeof setTimeout> | undefined;
  private retryClock: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly o: WsOptions) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.disarmClocks();
    clearTimeout(this.retryClock);
    this.retryClock = undefined;
    this.closeSocket();
  }

  /** Odpina obsługę i zamyka bieżące gniazdo (na przykład przed ponownym połączeniem albo przy stop). */
  private closeSocket(): void {
    const g = this.socket;
    if (!g) return;
    this.socket = null;
    this.authenticated = false;
    g.onmessage = null;
    g.onclose = null;
    g.onerror = null;
    try {
      g.close();
    } catch {
      /* Gniazdo jest już zamknięte. */
    }
  }

  get lastEventId(): number | undefined {
    return this.lastSeq;
  }

  /** Wysyła kopertę polecenia (na przykład chat.message) przez otwarte gniazdo. */
  send(envelope: Envelope): boolean {
    if (!this.socket) return false;
    this.socket.send(JSON.stringify(envelope));
    return true;
  }

  private disarmClocks(): void {
    clearTimeout(this.readyClock);
    clearTimeout(this.silenceClock);
    this.readyClock = undefined;
    this.silenceClock = undefined;
  }

  private renewSilence(g: SocketLike): void {
    clearTimeout(this.silenceClock);
    this.silenceClock = setTimeout(() => this.drop(g), this.o.silenceLimitMs ?? SILENCE_LIMIT_MS);
  }

  /** Planuje ponowne połączenie z narastającym opóźnieniem (po zamknięciu gniazda albo zerwaniu przez monitor). */
  private scheduleRetry(): void {
    this.o.onState('offline');
    const ms = (this.o.delay ?? defaultDelay)(this.attempt++);
    this.retryClock = (this.o.schedule ?? ((f, t) => setTimeout(f, t)))(() => {
      this.retryClock = undefined;
      if (!this.stopped) this.connect();
    }, ms) as ReturnType<typeof setTimeout> | undefined;
  }

  /**
   * Gniazdo nie doszło do stream.ready w limicie albo zamilkło (brak jakiejkolwiek ramki, także heartbeat) — zamykamy je
   * sami, bo zerwane połączenie (uśpienie komputera, proxy) może nigdy nie zgłosić `onclose`. Późne zdarzenia ignorujemy.
   */
  private drop(g: SocketLike): void {
    if (this.socket !== g) return;
    this.disarmClocks();
    this.socket = null;
    this.authenticated = false;
    g.onmessage = null;
    g.onclose = null;
    try { g.close(); } catch { /* Gniazdo jest już zamknięte. */ }
    if (this.stopped) return;
    this.scheduleRetry();
  }

  private connect(): void {
    // Stare gniazdo (na przykład po zerwaniu przez proxy, które nie zgłosiło onclose) zamykamy, nim otworzymy nowe —
    // inaczej zostawałoby otwarte, a jego spóźnione ramki mieszałyby się z nowym połączeniem.
    this.closeSocket();
    this.o.onState('connecting');
    const factory = this.o.factory ?? ((u: string) => new WebSocket(u) as unknown as SocketLike);
    let g: SocketLike;
    try {
      g = factory(this.o.url);
    } catch {
      // Fabryka gniazda rzuciła (na przykład zły adres) — nie przerywamy sesji, planujemy ponowienie.
      this.scheduleRetry();
      return;
    }
    this.socket = g;
    this.authenticated = false;
    this.disarmClocks();
    this.readyClock = setTimeout(() => this.drop(g), this.o.readinessLimitMs ?? READINESS_LIMIT_MS);
    this.renewSilence(g);
    g.onmessage = (e) => { this.renewSilence(g); void this.handle(g, String(e.data)); };
    g.onclose = (e) => {
      if (this.socket !== g) return;
      this.disarmClocks();
      this.socket = null;
      this.authenticated = false;
      if (this.stopped) return;
      if (e.code === CODE_REVOKED) {
        this.o.onState('revoked');
        return;
      }
      this.scheduleRetry();
    };
    g.onerror = () => {};
  }

  private async handle(g: SocketLike, raw: string): Promise<void> {
    if (this.socket !== g) return;
    let k: Envelope;
    try {
      k = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    if (typeof k.seq === 'number' && (this.lastSeq === undefined || k.seq > this.lastSeq)) {
      this.lastSeq = k.seq;
    }
    switch (k.type) {
      case 'auth.challenge': {
        this.o.onState('authenticating');
        const nonce = (k.payload as { nonce: string }).nonce;
        const { deviceId, signature } = await this.o.sign(nonce);
        if (this.socket !== g) return; // Gniazdo zostało zerwane w trakcie podpisywania.
        const reply: Envelope = {
          type: 'auth.response',
          id: crypto.randomUUID(),
          sessionId: 'system',
          status: 'ok',
          timestamp: new Date().toISOString(),
          payload: this.lastSeq === undefined ? { deviceId, signature } : { deviceId, signature, lastEventId: this.lastSeq },
        };
        g.send(JSON.stringify(reply));
        return;
      }
      case 'stream.ready':
        clearTimeout(this.readyClock);
        this.readyClock = undefined;
        this.attempt = 0;
        this.authenticated = true;
        this.o.onState('connected');
        return;
      case 'system.heartbeat':
        return;
      case 'device.action':
        // Decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkty „Wykonanie narzędzi” i „Jedyne zabezpieczenie, które zostaje”: narzędzie urządzenia wykonujemy wyłącznie na uwierzytelnionym (sparowanym) gnieździe —
        // rdzeń wysyła device.action tylko w turze Danaco Official; wynik odsyłamy kopertą device.action.result.
        void this.executeDeviceAction(g, k);
        return;
      case 'error':
        if ((k.payload as { code?: string }).code === 'E_RESUME_GAP') this.o.onGap?.();
        this.o.onEvent(k);
        return;
      default:
        this.o.onEvent(k);
    }
  }

  /**
   * Wykonuje narzędzie urządzenia z koperty device.action i odsyła rdzeniowi device.action.result.
   * Bez wykonawcy albo na nieuwierzytelnionym gnieździe odmawia (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”) — nie wykonuje niczego samodzielnie.
   */
  private async executeDeviceAction(g: SocketLike, k: Envelope): Promise<void> {
    const p = (k.payload ?? {}) as { actionId?: unknown; tool?: unknown; args?: unknown };
    const actionId = typeof p.actionId === 'string' ? p.actionId : '';
    const tool = typeof p.tool === 'string' ? p.tool : '';
    let result: ActionResult;
    if (!this.authenticated || !this.o.executeAction) {
      result = { ok: false, error: 'Urządzenie nie wykonuje działań poza sesją właściciela' };
    } else if (!actionId || !tool) {
      result = { ok: false, error: 'Niekompletna koperta device.action' };
    } else {
      try {
        result = await this.o.executeAction(tool, p.args);
      } catch (error) {
        result = { ok: false, error: String(error).slice(0, 300) };
      }
    }
    if (this.socket !== g) return; // Gniazdo zerwane w trakcie wykonywania — wynik byłby już nieaktualny.
    const reply: Envelope = {
      type: 'device.action.result',
      id: crypto.randomUUID(),
      sessionId: k.sessionId,
      status: result.ok ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      correlationId: k.id,
      payload: (result.ok
        ? { actionId, ok: true, result: result.result ?? null }
        : { actionId, ok: false, error: result.error ?? 'Nieznany błąd' }) as Envelope['payload'],
    };
    g.send(JSON.stringify(reply));
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
