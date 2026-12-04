// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kanał główny zdarzeń: WebSocket /ws (decyzje „Kanał: WebSocket + SSE/HTTP” i „Uwierzytelnienie urządzeń”). Po otwarciu rdzeń wysyła `auth.challenge`; klient odpowiada `auth.response`
// (podpis Ed25519 nad nonce i deviceId, opcjonalnie lastEventId). Wyzwanie wraca co 15 minut — odpowiadamy na każde.
import type { Envelope } from '@danaco-too/contract';
import { losowyId } from './encoding.ts';
import { podpisz, tekstWyzwania } from './signature.ts';

/** Minimalny interfejs gniazda (przeglądarkowy WebSocket albo atrapa w testach). */
export interface GniazdoWs {
  onopen: ((z: unknown) => void) | null;
  onmessage: ((z: { data: unknown }) => void) | null;
  onerror: ((z: unknown) => void) | null;
  onclose: ((z: { code: number; reason?: string }) => void) | null;
  send(dane: string): void;
  close(kod?: number): void;
}

export type FabrykaGniazda = (adres: string) => GniazdoWs;

export interface OpcjeKanaluWs {
  adres: string;
  deviceId: string;
  prywatny: CryptoKey;
  ostatnieId: number | null;
  fabryka?: FabrykaGniazda;
  /** Wywoływane przy każdej kopercie (także heartbeat, auth.challenge) — do watchdogu aktywności. */
  naAktywnosc?: () => void;
  /** Limit czasu od otwarcia gniazda do stream.ready (domyślnie 15 s). */
  limitGotowosciMs?: number;
  /** Limit ciszy w kanale: każda ramka, także system.heartbeat, odnawia odliczanie (domyślnie 35 s). */
  limitCiszyMs?: number;
}

/** Czas na dojście do gotowości kanału (stream.ready w WebSocket, nagłówki w SSE): wyzwanie, podpis, odpowiedź, gotowość. */
export const LIMIT_GOTOWOSCI_MS = 15_000;
/** Rdzeń wysyła heartbeat co kilkanaście sekund; dłuższa cisza w kanale (WebSocket, SSE) oznacza zerwane połączenie (np. po uśpieniu). */
export const LIMIT_CISZY_MS = 35_000;

export class BladKanaluWs extends Error {
  /** Prawda, gdy gniazdo nie dotarło do stream.ready (kanał niedostępny → zapas SSE). */
  readonly przedGotowoscia: boolean;
  readonly kod: number;
  constructor(komunikat: string, przedGotowoscia: boolean, kod: number) {
    super(komunikat);
    this.name = 'BladKanaluWs';
    this.przedGotowoscia = przedGotowoscia;
    this.kod = kod;
  }
}

export function adresWs(lokalizacja: { protocol: string; host: string }): string {
  return `${lokalizacja.protocol === 'https:' ? 'wss' : 'ws'}://${lokalizacja.host}/ws`;
}

export function kopertaOdpowiedzi(deviceId: string, podpis: string, ostatnieId: number | null): Envelope {
  const ladunek: Record<string, unknown> = { deviceId, signature: podpis };
  if (ostatnieId !== null) ladunek['lastEventId'] = ostatnieId;
  return { type: 'auth.response', id: losowyId(), sessionId: 'system', payload: ladunek as Envelope['payload'], status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

/**
 * Otwiera kanał i działa do zamknięcia gniazda. `naZdarzenie` dostaje koperty biznesowe (bez auth.challenge i heartbeat).
 * Zwraca normalnie po zamknięciu przez serwer lub sygnał; błąd BladKanaluWs, gdy gniazdo padło.
 */
export function uruchomKanalWs(opcje: OpcjeKanaluWs, naZdarzenie: (k: Envelope) => void, sygnal: AbortSignal, naGotowe?: () => void): Promise<void> {
  const fabryka = opcje.fabryka ?? ((adres: string) => new WebSocket(adres) as unknown as GniazdoWs);
  return new Promise<void>((rozwiaz, odrzuc) => {
    if (sygnal.aborted) { rozwiaz(); return; }
    let gniazdo: GniazdoWs;
    try {
      gniazdo = fabryka(opcje.adres);
    } catch {
      odrzuc(new BladKanaluWs('Nie można otworzyć gniazda WebSocket.', true, 0));
      return;
    }
    let gotowe = false;
    let pierwszeWyzwanie = true;
    let zakonczone = false;
    let zegarGotowosci: ReturnType<typeof setTimeout> | undefined;
    let zegarCiszy: ReturnType<typeof setTimeout> | undefined;
    const zakoncz = (blad?: BladKanaluWs): void => {
      if (zakonczone) return;
      zakonczone = true;
      clearTimeout(zegarGotowosci);
      clearTimeout(zegarCiszy);
      sygnal.removeEventListener('abort', przerwanie);
      if (blad) odrzuc(blad); else rozwiaz();
    };
    // Gniazdo, które nie dojdzie do gotowości albo zamilknie, zamykamy sami — samo `onclose` może nigdy nie nadejść.
    const zerwij = (komunikat: string): void => {
      if (zakonczone) return;
      zakoncz(new BladKanaluWs(komunikat, !gotowe, 0));
      try { gniazdo.close(4000); } catch { /* już zamknięte */ }
    };
    const odnowCisze = (): void => {
      clearTimeout(zegarCiszy);
      zegarCiszy = setTimeout(() => zerwij('Brak ramek w kanale WebSocket (watchdog ciszy).'), opcje.limitCiszyMs ?? LIMIT_CISZY_MS);
    };
    zegarGotowosci = setTimeout(() => { if (!gotowe) zerwij('Kanał WebSocket nie osiągnął gotowości w wyznaczonym czasie.'); }, opcje.limitGotowosciMs ?? LIMIT_GOTOWOSCI_MS);
    odnowCisze();
    const przerwanie = (): void => { try { gniazdo.close(1000); } catch { /* już zamknięte */ } zakoncz(); };
    sygnal.addEventListener('abort', przerwanie, { once: true });

    gniazdo.onerror = () => { /* szczegóły w onclose */ };
    gniazdo.onclose = (z) => {
      if (sygnal.aborted) { zakoncz(); return; }
      if (z.code === 4401 || z.code === 4403) { zakoncz(new BladKanaluWs(z.code === 4403 ? 'Urządzenie odwołane.' : 'Wyzwanie odrzucone.', !gotowe, z.code)); return; }
      if (!gotowe) { zakoncz(new BladKanaluWs('Kanał WebSocket zamknięty przed gotowością.', true, z.code)); return; }
      zakoncz(new BladKanaluWs('Kanał WebSocket zamknięty.', false, z.code));
    };
    gniazdo.onmessage = (z) => {
      odnowCisze();
      opcje.naAktywnosc?.();
      let koperta: Envelope;
      try {
        koperta = JSON.parse(String(z.data)) as Envelope;
      } catch {
        return;
      }
      if (koperta.type === 'auth.challenge') {
        const nonce = String((koperta.payload as Record<string, unknown>)['nonce'] ?? '');
        const lastId = pierwszeWyzwanie ? opcje.ostatnieId : null;
        pierwszeWyzwanie = false;
        void podpisz(opcje.prywatny, tekstWyzwania(nonce, opcje.deviceId))
          .then((podpis) => { if (!zakonczone) gniazdo.send(JSON.stringify(kopertaOdpowiedzi(opcje.deviceId, podpis, lastId))); })
          .catch(() => zakoncz(new BladKanaluWs('Nie można podpisać wyzwania.', !gotowe, 0)));
        return;
      }
      if (koperta.type === 'system.heartbeat') return;
      if (koperta.type === 'stream.ready' && !gotowe) { gotowe = true; clearTimeout(zegarGotowosci); naGotowe?.(); }
      naZdarzenie(koperta);
    };
  });
}
