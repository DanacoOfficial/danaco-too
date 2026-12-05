// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/tests/ws.test.ts
// Responsibility:   Implements ws.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Envelope } from '@danaco-too/contract';
import { wsAddress, defaultDelay, WsSession, type SocketLike, type ConnectionState } from '../src/lib/ws';

class Fake implements SocketLike {
  sent: string[] = [];
  onopen = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror = null;
  closed = 0;
  send(d: string) { this.sent.push(d); }
  close() { this.closed++; }
  receive(k: Partial<Envelope>) {
    this.onmessage?.({ data: JSON.stringify({ id: 'x', sessionId: 'system', status: 'ok', timestamp: 't', payload: {}, ...k }) });
  }
}

const wait = () => new Promise((r) => setTimeout(r, 0));

function layout() {
  const sockets: Fake[] = [];
  const states: ConnectionState[] = [];
  const events: Envelope[] = [];
  const plan: { f: () => void; ms: number }[] = [];
  const session = new WsSession({
    url: 'ws://x/ws',
    sign: async (n) => ({ deviceId: 'dev-1', signature: `podpis(${n})` }),
    onEvent: (e) => events.push(e),
    onState: (s) => states.push(s),
    factory: () => { const g = new Fake(); sockets.push(g); return g; },
    schedule: (f, ms) => { plan.push({ f, ms }); },
  });
  return { session, sockets, states, events, plan };
}

describe('WsSession', () => {
  it('odpowiada na wyzwanie podpisem i przechodzi w stan połączono', async () => {
    const u = layout();
    u.session.start();
    u.sockets[0]!.receive({ type: 'auth.challenge', payload: { nonce: 'N1', expiresInSeconds: 30 } });
    await wait();
    const reply = JSON.parse(u.sockets[0]!.sent[0]!);
    expect(reply.type).toBe('auth.response');
    expect(reply.payload).toEqual({ deviceId: 'dev-1', signature: 'podpis(N1)' });
    u.sockets[0]!.receive({ type: 'stream.ready', payload: { deviceId: 'dev-1', contractVersion: '0.2.0', lastSeq: 0, resumed: false } });
    expect(u.states).toEqual(['connecting', 'authenticating', 'connected']);
  });

  it('po rozłączeniu wznawia od ostatniego seq', async () => {
    const u = layout();
    u.session.start();
    u.sockets[0]!.receive({ type: 'chat.chunk', seq: 7, payload: { conversationId: 'r', index: 0, text: 'a' } });
    expect(u.events).toHaveLength(1);
    u.sockets[0]!.onclose?.({ code: 1006 });
    expect(u.states.at(-1)).toBe('offline');
    expect(u.plan[0]!.ms).toBe(1000);
    u.plan[0]!.f();
    u.sockets[1]!.receive({ type: 'auth.challenge', payload: { nonce: 'N2', expiresInSeconds: 30 } });
    await wait();
    expect(JSON.parse(u.sockets[1]!.sent[0]!).payload.lastEventId).toBe(7);
  });

  it('kod 4403 oznacza odwołanie i nie ponawia połączenia', () => {
    const u = layout();
    u.session.start();
    u.sockets[0]!.onclose?.({ code: 4403 });
    expect(u.states.at(-1)).toBe('revoked');
    expect(u.plan).toHaveLength(0);
  });

  it('stop nie planuje ponowienia', () => {
    const u = layout();
    u.session.start();
    u.session.stop();
    u.sockets[0]!.onclose?.({ code: 1000 });
    expect(u.plan).toHaveLength(0);
  });

  it('E_RESUME_GAP wywołuje onGap; heartbeat jest pomijany', () => {
    let gap = 0;
    const g: Fake[] = [];
    const zd: Envelope[] = [];
    const s = new WsSession({
      url: 'ws://x/ws', sign: async () => ({ deviceId: 'd', signature: 's' }), onEvent: (e) => zd.push(e), onState: () => {},
      factory: () => { const x = new Fake(); g.push(x); return x; }, onGap: () => { gap++; },
    });
    s.start();
    g[0]!.receive({ type: 'system.heartbeat', payload: { time: 't' } });
    g[0]!.receive({ type: 'error', status: 'error', payload: { code: 'E_RESUME_GAP', message: 'gap' } });
    expect(gap).toBe(1);
    expect(zd.map((e) => e.type)).toEqual(['error']);
  });

  it('adres WS i opóźnienie wykładnicze z limitem', () => {
    expect(wsAddress('https://a.pl/')).toBe('wss://a.pl/ws');
    expect(wsAddress('http://127.0.0.1:18481')).toBe('ws://127.0.0.1:18481/ws');
    expect([0, 1, 2, 5, 9].map(defaultDelay)).toEqual([1000, 2000, 4000, 30000, 30000]);
  });
});

describe('WsSession: limity czasu (ustalenie „Brak watchdogu i limitu gotowości połączenia”)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('brak stream.ready po 15 s zamyka gniazdo i planuje ponowienie z opóźnieniem', () => {
    vi.useFakeTimers();
    const u = layout();
    u.session.start();
    vi.advanceTimersByTime(14_999);
    expect(u.plan).toHaveLength(0);
    expect(u.sockets[0]!.closed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(u.sockets[0]!.closed).toBe(1);
    expect(u.states.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
    expect(u.plan[0]!.ms).toBe(1000);
    u.plan[0]!.f();
    expect(u.sockets).toHaveLength(2);
    expect(u.states.at(-1)).toBe('connecting');
  });

  it('stream.ready odwołuje limit gotowości; cisza 35 s po gotowości zrywa połączenie', () => {
    vi.useFakeTimers();
    const u = layout();
    u.session.start();
    vi.advanceTimersByTime(10_000);
    u.sockets[0]!.receive({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });
    expect(u.states.at(-1)).toBe('connected');
    vi.advanceTimersByTime(34_999);
    expect(u.sockets[0]!.closed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(u.sockets[0]!.closed).toBe(1);
    expect(u.states.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
  });

  it('każda ramka, także heartbeat, odnawia odliczanie ciszy', () => {
    vi.useFakeTimers();
    const u = layout();
    u.session.start();
    u.sockets[0]!.receive({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(30_000);
      u.sockets[0]!.receive({ type: 'system.heartbeat', payload: { time: 't' } });
    }
    expect(u.sockets[0]!.closed).toBe(0);
    expect(u.states.at(-1)).toBe('connected');
    vi.advanceTimersByTime(35_000);
    expect(u.sockets[0]!.closed).toBe(1);
  });

  it('późne zdarzenia zerwanego gniazda są ignorowane (brak podwójnego ponowienia)', () => {
    vi.useFakeTimers();
    const u = layout();
    u.session.start();
    const old = u.sockets[0]!;
    vi.advanceTimersByTime(15_000);
    old.onclose?.({ code: 1006 });
    old.receive({ type: 'chat.chunk', seq: 9, payload: { conversationId: 'r', index: 0, text: 'a' } });
    expect(u.plan).toHaveLength(1);
    expect(u.events).toHaveLength(0);
    expect(u.session.lastEventId).toBeUndefined();
  });

  it('kod 4401 to zwykłe rozłączenie (ponowienie), nie odwołanie; 4403 nadal kończy', () => {
    const u = layout();
    u.session.start();
    u.sockets[0]!.onclose?.({ code: 4401 });
    expect(u.states.at(-1)).toBe('offline');
    expect(u.plan).toHaveLength(1);
  });

  it('stop po zaplanowanym ponowieniu anuluje zegar (timer realny)', () => {
    vi.useFakeTimers();
    const g: Fake[] = [];
    const s = new WsSession({
      url: 'ws://x/ws', sign: async () => ({ deviceId: 'd', signature: 's' }), onEvent: () => {}, onState: () => {},
      factory: () => { const x = new Fake(); g.push(x); return x; },
    });
    s.start();
    g[0]!.onclose?.({ code: 1006 }); // Planuje ponowienie przez realny setTimeout.
    s.stop();
    vi.advanceTimersByTime(60_000);
    expect(g).toHaveLength(1); // Anulowany zegar nie otworzył nowego gniazda.
  });

  it('connect zamyka stare gniazdo przed otwarciem nowego', () => {
    vi.useFakeTimers();
    const u = layout();
    u.session.start();
    u.sockets[0]!.receive({ type: 'stream.ready', payload: { deviceId: 'd', resumed: false } });
    vi.advanceTimersByTime(35_000); // Cisza zrywa — zamyka gniazdo 0 i planuje ponowienie.
    expect(u.sockets[0]!.closed).toBe(1);
    u.plan.at(-1)!.f(); // Następuje ponowne połączenie.
    expect(u.sockets).toHaveLength(2);
    vi.useRealTimers();
  });

  it('fabryka gniazda rzucająca wyjątkiem planuje ponowienie zamiast przerwać sesję', () => {
    const states: ConnectionState[] = [];
    const plan: { f: () => void; ms: number }[] = [];
    let throws = true;
    const g: Fake[] = [];
    const s = new WsSession({
      url: 'ws://x/ws', sign: async () => ({ deviceId: 'd', signature: 's' }), onEvent: () => {},
      onState: (st) => states.push(st),
      factory: () => {
        if (throws) throw new Error('zły adres');
        const x = new Fake();
        g.push(x);
        return x;
      },
      schedule: (f, ms) => { plan.push({ f, ms }); },
    });
    s.start();
    expect(states).toEqual(['connecting', 'offline']);
    expect(plan).toHaveLength(1);
    throws = false;
    plan[0]!.f();
    expect(g).toHaveLength(1);
  });
});

describe('WsSession: narzędzia urządzenia (device.action, decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”)', () => {
  function layoutWithExecutor(exec: (tool: string, args: unknown) => Promise<{ ok: boolean; result?: unknown; error?: string }>) {
    const sockets: Fake[] = [];
    const session = new WsSession({
      url: 'ws://x/ws',
      sign: async (n) => ({ deviceId: 'dev-1', signature: `p(${n})` }),
      onEvent: () => {},
      onState: () => {},
      factory: () => { const g = new Fake(); sockets.push(g); return g; },
      executeAction: exec,
    });
    return { session, sockets };
  }
  const ready = (g: Fake) => g.receive({ type: 'stream.ready', payload: { deviceId: 'dev-1', resumed: false } });

  it('wykonuje narzędzie po uwierzytelnieniu i odsyła device.action.result (ok)', async () => {
    const u = layoutWithExecutor(async (tool, args) => ({ ok: true, result: { tool, args } }));
    u.session.start();
    ready(u.sockets[0]!);
    u.sockets[0]!.receive({ type: 'device.action', id: 'akt-1', sessionId: 's1', payload: { actionId: 'a1', tool: 'app.launch', args: { program: 'notepad' } } });
    await wait();
    const reply = JSON.parse(u.sockets[0]!.sent.at(-1)!);
    expect(reply.type).toBe('device.action.result');
    expect(reply.status).toBe('ok');
    expect(reply.correlationId).toBe('akt-1');
    expect(reply.payload).toEqual({ actionId: 'a1', ok: true, result: { tool: 'app.launch', args: { program: 'notepad' } } });
  });

  it('błąd wykonawcy daje ok=false i error w wyniku', async () => {
    const u = layoutWithExecutor(async () => { throw new Error('brak programu'); });
    u.session.start();
    ready(u.sockets[0]!);
    u.sockets[0]!.receive({ type: 'device.action', id: 'akt-2', sessionId: 's1', payload: { actionId: 'a2', tool: 'app.launch', args: {} } });
    await wait();
    const reply = JSON.parse(u.sockets[0]!.sent.at(-1)!);
    expect(reply.status).toBe('error');
    expect(reply.payload.ok).toBe(false);
    expect(reply.payload.error).toContain('brak programu');
  });

  it('device.action przed stream.ready (gniazdo nieuwierzytelnione) odmawia wykonania', async () => {
    let called = 0;
    const u = layoutWithExecutor(async () => { called++; return { ok: true }; });
    u.session.start();
    u.sockets[0]!.receive({ type: 'device.action', id: 'akt-3', sessionId: 's1', payload: { actionId: 'a3', tool: 'app.launch', args: {} } });
    await wait();
    expect(called).toBe(0);
    const reply = JSON.parse(u.sockets[0]!.sent.at(-1)!);
    expect(reply.payload).toMatchObject({ actionId: 'a3', ok: false });
  });

  it('device.action.result niesie actionId w payload (rdzeń ws._action_result czyta payload.actionId), niezależnie od id koperty', async () => {
    const u = layoutWithExecutor(async () => ({ ok: true, result: { done: true } }));
    u.session.start();
    ready(u.sockets[0]!);
    // Id koperty (envelope-5) celowo różni się od actionId (proper-id): rdzeń dopasowuje po payload.actionId, nie po id/correlationId.
    u.sockets[0]!.receive({ type: 'device.action', id: 'envelope-5', sessionId: 's1', payload: { actionId: 'proper-id', tool: 'app.launch', args: {} } });
    await wait();
    const reply = JSON.parse(u.sockets[0]!.sent.at(-1)!);
    expect(reply.type).toBe('device.action.result');
    expect(reply.payload.actionId).toBe('proper-id');
    expect(reply.correlationId).toBe('envelope-5');
  });

  it('niekompletna koperta (brak tool) kończy się błędem bez wywołania wykonawcy', async () => {
    let called = 0;
    const u = layoutWithExecutor(async () => { called++; return { ok: true }; });
    u.session.start();
    ready(u.sockets[0]!);
    u.sockets[0]!.receive({ type: 'device.action', id: 'akt-4', sessionId: 's1', payload: { actionId: 'a4' } });
    await wait();
    expect(called).toBe(0);
    expect(JSON.parse(u.sockets[0]!.sent.at(-1)!).payload.ok).toBe(false);
  });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
