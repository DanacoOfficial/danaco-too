// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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

describe('SesjaWs: limity czasu (ustalenie „Brak watchdogu i limitu gotowości połączenia”)', () => {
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

  it('stop po zaplanowanym ponowieniu anuluje zegar (timer realny)', () => {
    vi.useFakeTimers();
    const g: Falszywe[] = [];
    const s = new SesjaWs({
      url: 'ws://x/ws', podpisz: async () => ({ deviceId: 'd', signature: 's' }), naZdarzenie: () => {}, naStan: () => {},
      fabryka: () => { const x = new Falszywe(); g.push(x); return x; },
    });
    s.start();
    g[0]!.onclose?.({ code: 1006 }); // planuje ponowienie przez realny setTimeout
    s.stop();
    vi.advanceTimersByTime(60_000);
    expect(g).toHaveLength(1); // anulowany zegar nie otworzył nowego gniazda
  });

  it('polacz zamyka stare gniazdo przed otwarciem nowego', () => {
    vi.useFakeTimers();
    const u = uklad();
    u.sesja.start();
    u.gniazda[0]!.odbierz({ type: 'stream.ready', payload: { deviceId: 'd', resumed: false } });
    vi.advanceTimersByTime(35_000); // cisza zrywa — zamyka gniazdo 0 i planuje ponowienie
    expect(u.gniazda[0]!.zamknieto).toBe(1);
    u.plan.at(-1)!.f(); // ponowne połączenie
    expect(u.gniazda).toHaveLength(2);
    vi.useRealTimers();
  });

  it('fabryka gniazda rzucająca wyjątkiem planuje ponowienie zamiast przerwać sesję', () => {
    const stany: StanPolaczenia[] = [];
    const plan: { f: () => void; ms: number }[] = [];
    let rzucaj = true;
    const g: Falszywe[] = [];
    const s = new SesjaWs({
      url: 'ws://x/ws', podpisz: async () => ({ deviceId: 'd', signature: 's' }), naZdarzenie: () => {},
      naStan: (st) => stany.push(st),
      fabryka: () => {
        if (rzucaj) throw new Error('zły adres');
        const x = new Falszywe();
        g.push(x);
        return x;
      },
      planuj: (f, ms) => { plan.push({ f, ms }); },
    });
    s.start();
    expect(stany).toEqual(['laczenie', 'offline']);
    expect(plan).toHaveLength(1);
    rzucaj = false;
    plan[0]!.f();
    expect(g).toHaveLength(1);
  });
});

describe('SesjaWs: narzędzia urządzenia (device.action, decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”)', () => {
  function ukladZWykonawca(wyk: (tool: string, args: unknown) => Promise<{ ok: boolean; result?: unknown; error?: string }>) {
    const gniazda: Falszywe[] = [];
    const sesja = new SesjaWs({
      url: 'ws://x/ws',
      podpisz: async (n) => ({ deviceId: 'dev-1', signature: `p(${n})` }),
      naZdarzenie: () => {},
      naStan: () => {},
      fabryka: () => { const g = new Falszywe(); gniazda.push(g); return g; },
      wykonajDzialanie: wyk,
    });
    return { sesja, gniazda };
  }
  const gotowe = (g: Falszywe) => g.odbierz({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });

  it('wykonuje narzędzie po uwierzytelnieniu i odsyła device.action.result (ok)', async () => {
    const u = ukladZWykonawca(async (tool, args) => ({ ok: true, result: { tool, args } }));
    u.sesja.start();
    gotowe(u.gniazda[0]!);
    u.gniazda[0]!.odbierz({ type: 'device.action', id: 'akt-1', sessionId: 's1', payload: { actionId: 'a1', tool: 'app.launch', args: { program: 'notepad' } } });
    await poczekaj();
    const odp = JSON.parse(u.gniazda[0]!.wyslane.at(-1)!);
    expect(odp.type).toBe('device.action.result');
    expect(odp.status).toBe('ok');
    expect(odp.correlationId).toBe('akt-1');
    expect(odp.payload).toEqual({ actionId: 'a1', ok: true, result: { tool: 'app.launch', args: { program: 'notepad' } } });
  });

  it('błąd wykonawcy daje ok=false i error w wyniku', async () => {
    const u = ukladZWykonawca(async () => { throw new Error('brak programu'); });
    u.sesja.start();
    gotowe(u.gniazda[0]!);
    u.gniazda[0]!.odbierz({ type: 'device.action', id: 'akt-2', sessionId: 's1', payload: { actionId: 'a2', tool: 'app.launch', args: {} } });
    await poczekaj();
    const odp = JSON.parse(u.gniazda[0]!.wyslane.at(-1)!);
    expect(odp.status).toBe('error');
    expect(odp.payload.ok).toBe(false);
    expect(odp.payload.error).toContain('brak programu');
  });

  it('device.action przed stream.ready (gniazdo nieuwierzytelnione) odmawia wykonania', async () => {
    let wywolano = 0;
    const u = ukladZWykonawca(async () => { wywolano++; return { ok: true }; });
    u.sesja.start();
    u.gniazda[0]!.odbierz({ type: 'device.action', id: 'akt-3', sessionId: 's1', payload: { actionId: 'a3', tool: 'app.launch', args: {} } });
    await poczekaj();
    expect(wywolano).toBe(0);
    const odp = JSON.parse(u.gniazda[0]!.wyslane.at(-1)!);
    expect(odp.payload).toMatchObject({ actionId: 'a3', ok: false });
  });

  it('device.action.result niesie actionId w payload (rdzeń ws._wynik_dzialania czyta payload.actionId), niezależnie od id koperty', async () => {
    const u = ukladZWykonawca(async () => ({ ok: true, result: { done: true } }));
    u.sesja.start();
    gotowe(u.gniazda[0]!);
    // id koperty (koperta-5) celowo różni się od actionId (wlasciwy-id): rdzeń dopasowuje po payload.actionId, nie po id/correlationId.
    u.gniazda[0]!.odbierz({ type: 'device.action', id: 'koperta-5', sessionId: 's1', payload: { actionId: 'wlasciwy-id', tool: 'app.launch', args: {} } });
    await poczekaj();
    const odp = JSON.parse(u.gniazda[0]!.wyslane.at(-1)!);
    expect(odp.type).toBe('device.action.result');
    expect(odp.payload.actionId).toBe('wlasciwy-id');
    expect(odp.correlationId).toBe('koperta-5');
  });

  it('niekompletna koperta (brak tool) kończy się błędem bez wywołania wykonawcy', async () => {
    let wywolano = 0;
    const u = ukladZWykonawca(async () => { wywolano++; return { ok: true }; });
    u.sesja.start();
    gotowe(u.gniazda[0]!);
    u.gniazda[0]!.odbierz({ type: 'device.action', id: 'akt-4', sessionId: 's1', payload: { actionId: 'a4' } });
    await poczekaj();
    expect(wywolano).toBe(0);
    expect(JSON.parse(u.gniazda[0]!.wyslane.at(-1)!).payload.ok).toBe(false);
  });
});
