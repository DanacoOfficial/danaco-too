// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/ws.ts
// Responsibility:   Implements ws.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Kanał główny zdarzeń: WebSocket /ws (decyzje „Kanał: WebSocket + SSE/HTTP” i „Uwierzytelnienie urządzeń”). Po otwarciu rdzeń wysyła `auth.challenge`; klient odpowiada `auth.response`
// (podpis Ed25519 nad nonce i deviceId, opcjonalnie lastEventId). Wyzwanie wraca co 15 minut — odpowiadamy na każde.
import type { Envelope } from '@danaco-too/contract';
import { randomId } from './encoding.ts';
import { sign, challengeText } from './signature.ts';

/** To jest minimalny interfejs gniazda (przeglądarkowy WebSocket albo atrapa w testach). */
export interface WsSocket {
  onopen: ((z: unknown) => void) | null;
  onmessage: ((z: { data: unknown }) => void) | null;
  onerror: ((z: unknown) => void) | null;
  onclose: ((z: { code: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export type SocketFactory = (address: string) => WsSocket;

export interface WsChannelOptions {
  address: string;
  deviceId: string;
  privateKey: CryptoKey;
  lastId: number | null;
  factory?: SocketFactory;
  /** Wywołanie następuje przy każdej kopercie (także heartbeat, auth.challenge), na potrzeby watchdogu aktywności. */
  onActivity?: () => void;
  /** To jest limit czasu od otwarcia gniazda do stream.ready (domyślnie 15 s). */
  limitReadinessMs?: number;
  /** Limit ciszy w kanale: każda ramka, także system.heartbeat, odnawia odliczanie (domyślnie 35 s). */
  silenceLimitMs?: number;
}

/** To jest czas na dojście do gotowości kanału (stream.ready w WebSocket, nagłówki w SSE): wyzwanie, podpis, odpowiedź, gotowość. */
export const LIMIT_READINESS_MS = 15_000;
/** Rdzeń wysyła heartbeat co kilkanaście sekund; dłuższa cisza w kanale (WebSocket, SSE) oznacza zerwane połączenie (na przykład po uśpieniu). */
export const SILENCE_LIMIT_MS = 35_000;

export class WsChannelError extends Error {
  /** Prawda, gdy gniazdo nie dotarło do stream.ready (kanał niedostępny, następnie zapas SSE). */
  readonly beforeReady: boolean;
  readonly code: number;
  constructor(message: string, beforeReady: boolean, code: number) {
    super(message);
    this.name = 'WsChannelError';
    this.beforeReady = beforeReady;
    this.code = code;
  }
}

export function wsAddress(pageLocation: { protocol: string; host: string }): string {
  return `${pageLocation.protocol === 'https:' ? 'wss' : 'ws'}://${pageLocation.host}/ws`;
}

export function answerEnvelope(deviceId: string, signature: string, lastId: number | null): Envelope {
  const payload: Record<string, unknown> = { deviceId, signature: signature };
  if (lastId !== null) payload['lastEventId'] = lastId;
  return { type: 'auth.response', id: randomId(), sessionId: 'system', payload: payload as Envelope['payload'], status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

/**
 * Otwiera kanał i działa do zamknięcia gniazda. `onEvent` dostaje koperty biznesowe (bez auth.challenge i heartbeat).
 * Zwraca normalnie po zamknięciu przez serwer lub sygnał; błąd BladKanaluWs, gdy gniazdo padło.
 */
export function startWsChannel(options: WsChannelOptions, onEvent: (k: Envelope) => void, signal: AbortSignal, onReady?: () => void): Promise<void> {
  const factory = options.factory ?? ((address: string) => new WebSocket(address) as unknown as WsSocket);
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { resolve(); return; }
    let socket: WsSocket;
    try {
      socket = factory(options.address);
    } catch {
      reject(new WsChannelError('Nie można otworzyć gniazda WebSocket.', true, 0));
      return;
    }
    let ready = false;
    let firstChallenge = true;
    let finished = false;
    let readyClock: ReturnType<typeof setTimeout> | undefined;
    let silenceClock: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: WsChannelError): void => {
      if (finished) return;
      finished = true;
      clearTimeout(readyClock);
      clearTimeout(silenceClock);
      signal.removeEventListener('abort', interruption);
      if (error) reject(error); else resolve();
    };
    // Gniazdo, które nie dojdzie do gotowości albo zamilknie, zamykamy sami — samo `onclose` może nigdy nie nadejść.
    const drop = (message: string): void => {
      if (finished) return;
      finish(new WsChannelError(message, !ready, 0));
      try { socket.close(4000); } catch { /* Gniazdo jest już zamknięte. */ }
    };
    const renewSilence = (): void => {
      clearTimeout(silenceClock);
      silenceClock = setTimeout(() => drop('Brak ramek w kanale WebSocket (watchdog ciszy).'), options.silenceLimitMs ?? SILENCE_LIMIT_MS);
    };
    readyClock = setTimeout(() => { if (!ready) drop('Kanał WebSocket nie osiągnął gotowości w wyznaczonym czasie.'); }, options.limitReadinessMs ?? LIMIT_READINESS_MS);
    renewSilence();
    const interruption = (): void => { try { socket.close(1000); } catch { /* Gniazdo jest już zamknięte. */ } finish(); };
    signal.addEventListener('abort', interruption, { once: true });

    socket.onerror = () => { /* Szczegóły są w onclose. */ };
    socket.onclose = (z) => {
      if (signal.aborted) { finish(); return; }
      if (z.code === 4401 || z.code === 4403) { finish(new WsChannelError(z.code === 4403 ? 'Urządzenie odwołane.' : 'Wyzwanie odrzucone.', !ready, z.code)); return; }
      if (!ready) { finish(new WsChannelError('Kanał WebSocket zamknięty przed gotowością.', true, z.code)); return; }
      finish(new WsChannelError('Kanał WebSocket zamknięty.', false, z.code));
    };
    socket.onmessage = (z) => {
      renewSilence();
      options.onActivity?.();
      let envelope: Envelope;
      try {
        envelope = JSON.parse(String(z.data)) as Envelope;
      } catch {
        return;
      }
      if (envelope.type === 'auth.challenge') {
        const nonce = String((envelope.payload as Record<string, unknown>)['nonce'] ?? '');
        const lastId = firstChallenge ? options.lastId : null;
        firstChallenge = false;
        void sign(options.privateKey, challengeText(nonce, options.deviceId))
          .then((signature) => { if (!finished) socket.send(JSON.stringify(answerEnvelope(options.deviceId, signature, lastId))); })
          .catch(() => finish(new WsChannelError('Nie można podpisać wyzwania.', !ready, 0)));
        return;
      }
      if (envelope.type === 'system.heartbeat') return;
      if (envelope.type === 'stream.ready' && !ready) { ready = true; clearTimeout(readyClock); onReady?.(); }
      onEvent(envelope);
    };
  });
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
