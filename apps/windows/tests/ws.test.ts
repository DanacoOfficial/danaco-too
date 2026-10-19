import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Envelope } from '@danaco-too/contract';
import { adresWs, opoznienieDomyslne, SesjaWs, type GniazdoLike, type StanPolaczenia } from '../src/lib/ws';

class Falszywe implements GniazdoLike {
  wyslane: string[] = [];
  onopen = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror = null;
  zamknieto = 0;
  send(d: string) { this.wyslane.push(d); }
  close() { this.zamknieto++; }
  odbierz(k: Partial<Envelope>) {
    this.onmessage?.({ data: JSON.stringify({ id: 'x', sessionId: 'system', status: 'ok', timestamp: 't', payload: {}, ...k }) });
  }
}

const poczekaj = () => new Promise((r) => setTimeout(r, 0));

function uklad() {
  const gniazda: Falszywe[] = [];
  const stany: StanPolaczenia[] = [];
  const zdarzenia: Envelope[] = [];
  const plan: { f: () => void; ms: number }[] = [];
  const sesja = new SesjaWs({
    url: 'ws://x/ws',
    podpisz: async (n) => ({ deviceId: 'dev-1', signature: `podpis(${n})` }),
    naZdarzenie: (e) => zdarzenia.push(e),
    naStan: (s) => stany.push(s),
    fabryka: () => { const g = new Falszywe(); gniazda.push(g); return g; },
    planuj: (f, ms) => { plan.push({ f, ms }); },
  });
  return { sesja, gniazda, stany, zdarzenia, plan };
}

describe('SesjaWs', () => {
  it('odpowiada na wyzwanie podpisem i przechodzi w stan połączono', async () => {
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.odbierz({ type: 'auth.challenge', payload: { nonce: 'N1', expiresInSeconds: 30 } });
    await poczekaj();
    const odp = JSON.parse(u.gniazda[0]!.wyslane[0]!);
    expect(odp.type).toBe('auth.response');
    expect(odp.payload).toEqual({ deviceId: 'dev-1', signature: 'podpis(N1)' });
    u.gniazda[0]!.odbierz({ type: 'stream.ready', payload: { deviceId: 'dev-1', contractVersion: '0.2.0', lastSeq: 0, resumed: false } });
    expect(u.stany).toEqual(['laczenie', 'uwierzytelnianie', 'polaczono']);
  });

  it('po rozłączeniu wznawia od ostatniego seq', async () => {
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.odbierz({ type: 'chat.chunk', seq: 7, payload: { conversationId: 'r', index: 0, text: 'a' } });
    expect(u.zdarzenia).toHaveLength(1);
    u.gniazda[0]!.onclose?.({ code: 1006 });
    expect(u.stany.at(-1)).toBe('offline');
    expect(u.plan[0]!.ms).toBe(1000);
    u.plan[0]!.f();
    u.gniazda[1]!.odbierz({ type: 'auth.challenge', payload: { nonce: 'N2', expiresInSeconds: 30 } });
    await poczekaj();
    expect(JSON.parse(u.gniazda[1]!.wyslane[0]!).payload.lastEventId).toBe(7);
  });

  it('kod 4403 oznacza odwołanie i nie ponawia połączenia', () => {
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.onclose?.({ code: 4403 });
    expect(u.stany.at(-1)).toBe('odwolane');
    expect(u.plan).toHaveLength(0);
  });

  it('stop nie planuje ponowienia', () => {
    const u = uklad();
    u.sesja.start();
    u.sesja.stop();
    u.gniazda[0]!.onclose?.({ code: 1000 });
    expect(u.plan).toHaveLength(0);
  });

  it('E_RESUME_GAP wywołuje naLuke; heartbeat jest pomijany', () => {
    let luk = 0;
    const g: Falszywe[] = [];
    const zd: Envelope[] = [];
    const s = new SesjaWs({
      url: 'ws://x/ws', podpisz: async () => ({ deviceId: 'd', signature: 's' }), naZdarzenie: (e) => zd.push(e), naStan: () => {},
      fabryka: () => { const x = new Falszywe(); g.push(x); return x; }, naLuke: () => { luk++; },
    });
    s.start();
    g[0]!.odbierz({ type: 'system.heartbeat', payload: { time: 't' } });
    g[0]!.odbierz({ type: 'error', status: 'error', payload: { code: 'E_RESUME_GAP', message: 'luka' } });
    expect(luk).toBe(1);
    expect(zd.map((e) => e.type)).toEqual(['error']);
  });

  it('adres WS i opóźnienie wykładnicze z limitem', () => {
    expect(adresWs('https://a.pl/')).toBe('wss://a.pl/ws');
    expect(adresWs('http://127.0.0.1:18481')).toBe('ws://127.0.0.1:18481/ws');
    expect([0, 1, 2, 5, 9].map(opoznienieDomyslne)).toEqual([1000, 2000, 4000, 30000, 30000]);
  });
});

describe('SesjaWs: limity czasu (CLI-11)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('brak stream.ready po 15 s zamyka gniazdo i planuje ponowienie z opóźnieniem', () => {
    vi.useFakeTimers();
    const u = uklad();
    u.sesja.start();
    vi.advanceTimersByTime(14_999);
    expect(u.plan).toHaveLength(0);
    expect(u.gniazda[0]!.zamknieto).toBe(0);
    vi.advanceTimersByTime(1);
    expect(u.gniazda[0]!.zamknieto).toBe(1);
    expect(u.stany.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
    expect(u.plan[0]!.ms).toBe(1000);
    u.plan[0]!.f();
    expect(u.gniazda).toHaveLength(2);
    expect(u.stany.at(-1)).toBe('laczenie');
  });

  it('stream.ready odwołuje limit gotowości; cisza 35 s po gotowości zrywa połączenie', () => {
    vi.useFakeTimers();
    const u = uklad();
    u.sesja.start();
    vi.advanceTimersByTime(10_000);
    u.gniazda[0]!.odbierz({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });
    expect(u.stany.at(-1)).toBe('polaczono');
    vi.advanceTimersByTime(34_999);
    expect(u.gniazda[0]!.zamknieto).toBe(0);
    vi.advanceTimersByTime(1);
    expect(u.gniazda[0]!.zamknieto).toBe(1);
    expect(u.stany.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
  });

  it('każda ramka, także heartbeat, odnawia odliczanie ciszy', () => {
    vi.useFakeTimers();
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.odbierz({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(30_000);
      u.gniazda[0]!.odbierz({ type: 'system.heartbeat', payload: { time: 't' } });
    }
    expect(u.gniazda[0]!.zamknieto).toBe(0);
    expect(u.stany.at(-1)).toBe('polaczono');
    vi.advanceTimersByTime(35_000);
    expect(u.gniazda[0]!.zamknieto).toBe(1);
  });

  it('późne zdarzenia zerwanego gniazda są ignorowane (brak podwójnego ponowienia)', () => {
    vi.useFakeTimers();
    const u = uklad();
    u.sesja.start();
    const stare = u.gniazda[0]!;
    vi.advanceTimersByTime(15_000);
    stare.onclose?.({ code: 1006 });
    stare.odbierz({ type: 'chat.chunk', seq: 9, payload: { conversationId: 'r', index: 0, text: 'a' } });
    expect(u.plan).toHaveLength(1);
    expect(u.zdarzenia).toHaveLength(0);
    expect(u.sesja.lastEventId).toBeUndefined();
  });

  it('kod 4401 to zwykłe rozłączenie (ponowienie), nie odwołanie; 4403 nadal kończy', () => {
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.onclose?.({ code: 4401 });
    expect(u.stany.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
  });
});
