// Sesja WebSocket z rdzeniem (ADR-6, ADR-12): wyzwanie → podpis → strumień, wznowienie od lastEventId, ponawianie.
import type { Envelope } from '@danaco-too/contract';

export type StanPolaczenia = 'niesparowane' | 'laczenie' | 'uwierzytelnianie' | 'polaczono' | 'offline' | 'odwolane';

export interface GniazdoLike {
  send(dane: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface OpcjeWs {
  url: string;
  podpisz(nonce: string): Promise<{ deviceId: string; signature: string }>;
  naZdarzenie(e: Envelope): void;
  naStan(s: StanPolaczenia): void;
  fabryka?(url: string): GniazdoLike;
  planuj?(f: () => void, ms: number): unknown;
  opoznienie?(proba: number): number;
  naLuke?(): void;
  /** Limit czasu od otwarcia gniazda do stream.ready — obejmuje wyzwanie, podpis i odpowiedź (domyślnie 15 s). */
  limitGotowosciMs?: number;
  /** Limit ciszy w kanale; każda ramka, także system.heartbeat, odnawia odliczanie (domyślnie 35 s). */
  limitCiszyMs?: number;
}

const KOD_ODWOLANE = 4403;
export const LIMIT_GOTOWOSCI_MS = 15_000;
export const LIMIT_CISZY_MS = 35_000;

export const opoznienieDomyslne = (proba: number): number => Math.min(30_000, 1000 * 2 ** Math.min(proba, 5));

export function adresWs(coreUrl: string): string {
  return coreUrl.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws';
}

export class SesjaWs {
  private gniazdo: GniazdoLike | null = null;
  private ostatnieSeq: number | undefined;
  private proba = 0;
  private zatrzymana = false;
  private zegarGotowosci: ReturnType<typeof setTimeout> | undefined;
  private zegarCiszy: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly o: OpcjeWs) {}

  start(): void {
    this.zatrzymana = false;
    this.polacz();
  }

  stop(): void {
    this.zatrzymana = true;
    this.rozbrojZegary();
    this.gniazdo?.close();
    this.gniazdo = null;
  }

  get lastEventId(): number | undefined {
    return this.ostatnieSeq;
  }

  /** Wysyła kopertę polecenia (np. chat.message) przez otwarte gniazdo. */
  wyslij(koperta: Envelope): boolean {
    if (!this.gniazdo) return false;
    this.gniazdo.send(JSON.stringify(koperta));
    return true;
  }

  private rozbrojZegary(): void {
    clearTimeout(this.zegarGotowosci);
    clearTimeout(this.zegarCiszy);
    this.zegarGotowosci = undefined;
    this.zegarCiszy = undefined;
  }

  private odnowCisze(g: GniazdoLike): void {
    clearTimeout(this.zegarCiszy);
    this.zegarCiszy = setTimeout(() => this.zerwij(g), this.o.limitCiszyMs ?? LIMIT_CISZY_MS);
  }

  /** Planuje ponowne połączenie z narastającym opóźnieniem (po zamknięciu gniazda albo zerwaniu przez watchdog). */
  private planujPonowienie(): void {
    this.o.naStan('offline');
    const ms = (this.o.opoznienie ?? opoznienieDomyslne)(this.proba++);
    (this.o.planuj ?? ((f, t) => setTimeout(f, t)))(() => !this.zatrzymana && this.polacz(), ms);
  }

  /**
   * Gniazdo nie doszło do stream.ready w limicie albo zamilkło (brak jakiejkolwiek ramki, także heartbeat) — zamykamy je
   * sami, bo zerwane połączenie (uśpienie komputera, pośrednik) może nigdy nie zgłosić `onclose`. Późne zdarzenia ignorujemy.
   */
  private zerwij(g: GniazdoLike): void {
    if (this.gniazdo !== g) return;
    this.rozbrojZegary();
    this.gniazdo = null;
    g.onmessage = null;
    g.onclose = null;
    try { g.close(); } catch { /* już zamknięte */ }
    if (this.zatrzymana) return;
    this.planujPonowienie();
  }

  private polacz(): void {
    this.o.naStan('laczenie');
    const fabryka = this.o.fabryka ?? ((u: string) => new WebSocket(u) as unknown as GniazdoLike);
    const g = fabryka(this.o.url);
    this.gniazdo = g;
    this.rozbrojZegary();
    this.zegarGotowosci = setTimeout(() => this.zerwij(g), this.o.limitGotowosciMs ?? LIMIT_GOTOWOSCI_MS);
    this.odnowCisze(g);
    g.onmessage = (e) => { this.odnowCisze(g); void this.obsluz(g, String(e.data)); };
    g.onclose = (e) => {
      if (this.gniazdo !== g) return;
      this.rozbrojZegary();
      this.gniazdo = null;
      if (this.zatrzymana) return;
      if (e.code === KOD_ODWOLANE) {
        this.o.naStan('odwolane');
        return;
      }
      this.planujPonowienie();
    };
    g.onerror = () => {};
  }

  private async obsluz(g: GniazdoLike, surowe: string): Promise<void> {
    if (this.gniazdo !== g) return;
    let k: Envelope;
    try {
      k = JSON.parse(surowe) as Envelope;
    } catch {
      return;
    }
    if (typeof k.seq === 'number' && (this.ostatnieSeq === undefined || k.seq > this.ostatnieSeq)) {
      this.ostatnieSeq = k.seq;
    }
    switch (k.type) {
      case 'auth.challenge': {
        this.o.naStan('uwierzytelnianie');
        const nonce = (k.payload as { nonce: string }).nonce;
        const { deviceId, signature } = await this.o.podpisz(nonce);
        if (this.gniazdo !== g) return; // gniazdo zerwane w trakcie podpisywania
        const odp: Envelope = {
          type: 'auth.response',
          id: crypto.randomUUID(),
          sessionId: 'system',
          status: 'ok',
          timestamp: new Date().toISOString(),
          payload: this.ostatnieSeq === undefined ? { deviceId, signature } : { deviceId, signature, lastEventId: this.ostatnieSeq },
        };
        g.send(JSON.stringify(odp));
        return;
      }
      case 'stream.ready':
        clearTimeout(this.zegarGotowosci);
        this.zegarGotowosci = undefined;
        this.proba = 0;
        this.o.naStan('polaczono');
        return;
      case 'system.heartbeat':
        return;
      case 'error':
        if ((k.payload as { code?: string }).code === 'E_RESUME_GAP') this.o.naLuke?.();
        this.o.naZdarzenie(k);
        return;
      default:
        this.o.naZdarzenie(k);
    }
  }
}
