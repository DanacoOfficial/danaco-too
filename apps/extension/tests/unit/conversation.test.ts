// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/conversation.test.ts
// Responsibility:   Implements conversation.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Sterownik rozmowy panelu: odmowa podpisu (401 / 4401) nie wylogowuje, odwołanie (4403) tak; skrzynka nadawcza nie wysyła do złej rozmowy.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generatePair } from '../../../web/src/core/signature.ts';
import { resetOffset } from '../../../web/src/core/time.ts';
import { CoreError } from '../../../web/src/core/client.ts';
import { TEXT } from '../../../web/src/text/pl.ts';
import type { WsSocket } from '../../../web/src/core/ws.ts';
import { ConversationController, type ActionExecutor, type ControllerEvents } from '../../src/lib/conversation.ts';
import type { AdapterBrowser } from '../../src/lib/executor.ts';

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined } },
};

class SocketStub implements WsSocket {
  onopen: ((z: unknown) => void) | null = null;
  onmessage: ((z: { data: unknown }) => void) | null = null;
  onerror: ((z: unknown) => void) | null = null;
  onclose: ((z: { code: number; reason?: string }) => void) | null = null;
  sent: string[] = [];
  send(data: string): void { this.sent.push(data); }
  close(code = 1000): void { this.onclose?.({ code: code }); }
  receive(kind: string, payload: unknown = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type: kind, id: 'x', sessionId: 'system', payload: payload, status: 'ok', timestamp: new Date().toISOString() }) });
  }
}

const immediately = (): Promise<void> => new Promise((r) => setImmediate(r));

async function waitFor(condition: () => boolean, description: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Nie doczekano warunku: ${description}`);
}

interface Layout {
  controller: ConversationController;
  sockets: SocketStub[];
  logouts: string[];
  errors: string[];
  calls: { method: string; args: unknown[] }[];
}

/** Sterownik z mockiem klienta; `createConversation` odpowiada według kolejki (Error = odrzucenie, napis = identyfikator rozmowy). */
async function build(assumptions: (string | Error)[] = [], executor?: ActionExecutor): Promise<Layout> {
  const pair = await generatePair();
  const calls: Layout['calls'] = [];
  const queue = [...assumptions];
  const client = {
    fullHistory: async (...a: unknown[]) => { calls.push({ method: 'fullHistory', args: a }); return { conversationId: String(a[0]), items: [], hasMore: false }; },
    createConversation: async (...a: unknown[]) => {
      calls.push({ method: 'createConversation', args: a });
      const next = queue.shift() ?? new CoreError('E_OFFLINE', undefined, 0);
      if (next instanceof Error) throw next;
      return { conversationId: next };
    },
    send: async (...a: unknown[]) => { calls.push({ method: 'send', args: a }); return { conversationId: String(a[0]), messageId: 'm', duplicate: false }; },
    // Zapas SSE nie jest tu potrzebny: strumień kończy się od razu.
    stream: async () => undefined,
  };
  const sockets: SocketStub[] = [];
  const logouts: string[] = [];
  const errors: string[] = [];
  const events: ControllerEvents = { change: () => undefined, error: (t) => { errors.push(t); }, loggedOut: (p) => { logouts.push(p); } };
  const identity = { keys: { privateKey: pair.privateKey, publicKey: pair.publicKey }, publicKey: '', deviceId: 'dev-1', createdAt: 't' };
  const controller = new ConversationController(client as never, identity, events, () => { const g = new SocketStub(); sockets.push(g); return g; }, executor);
  return { controller, sockets, logouts, errors, calls };
}

function envelope(kind: string, payload: Record<string, unknown> = {}): Envelope {
  return { type: kind, id: 'k', sessionId: 'system', payload: payload, status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

function handle(u: Layout, k: Envelope): void {
  (u.controller as unknown as { handle(k: Envelope): void }).handle(k);
}

async function untilReady(u: Layout, nr: number): Promise<SocketStub> {
  await waitFor(() => u.sockets.length > nr, `gniazdo ${nr}`);
  const g = u.sockets[nr]!;
  g.receive('stream.ready', { deviceId: 'dev-1', resumed: false });
  return g;
}

// Poniższe testy sprawdzają ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”: tożsamość znika tylko po odwołaniu.

test('4401 po stream.ready (timeout okresowego wyzwania) to zwykłe rozłączenie: bez wylogowania, z ponownym łączeniem', async (t: TestContext) => {
  const u = await build();
  t.after(() => u.controller.stop());
  u.controller.start();
  const g = await untilReady(u, 0);
  await waitFor(() => u.controller.connection === 'ok', 'stan ok');
  g.onclose?.({ code: 4401 });
  await waitFor(() => u.controller.connection === 'offline', 'rozłączenie');
  await immediately();
  assert.deepEqual(u.logouts, []);
  assert.deepEqual(u.errors, []);
});

test('4403 (urządzenie odwołane) wylogowuje panel', async (t: TestContext) => {
  const u = await build();
  t.after(() => u.controller.stop());
  u.controller.start();
  const g = await untilReady(u, 0);
  g.onclose?.({ code: 4403 });
  await waitFor(() => u.logouts.length === 1, 'logout');
  assert.match(u.logouts[0]!, /odwołane/);
});

test('4401 przed gotowością nie wylogowuje; po trzech odmowach przy poprawnym zegarze panel proponuje ponowne parowanie', async (t: TestContext) => {
  resetOffset();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const u = await build();
  t.after(() => u.controller.stop());
  u.controller.start();
  for (let i = 0; i < 3; i += 1) {
    await waitFor(() => u.sockets.length > i, `gniazdo ${i}`);
    u.sockets[i]!.onclose?.({ code: 4401 });
    await immediately();
    await immediately();
    assert.equal(u.errors.length, i < 2 ? 0 : 1, `po odmowie ${i + 1}`);
    t.mock.timers.tick(1000 * 2 ** i);
    await immediately();
  }
  assert.deepEqual(u.errors, [TEXT.pairing.proposeRepairing]);
  assert.deepEqual(u.logouts, [], 'tożsamość zostaje; brak automatycznego kasowania');
});

// Poniższe testy sprawdzają ustalenie „Historia ładuje tylko pierwszą stronę”: historia stronami.

test('otwarcie rozmowy pobiera całą historię (historiaPelna), nie jedną stronę', async () => {
  const u = await build();
  await u.controller.isOpen('r1');
  assert.deepEqual(u.calls.map((w) => w.method), ['fullHistory']);
  assert.equal(u.controller.conversation.conversationId, 'r1');
});

// Poniższe testy sprawdzają ustalenie „Skrzynka nadawcza wysyła do złej/pustej rozmowy”: skrzynka nadawcza.

test('wpis skrzynki bez rozmowy trafia do rozmowy założonej przy wysyłce skrzynki, nigdy pod pustym identyfikatorem', async () => {
  const u = await build([new CoreError('E_OFFLINE', undefined, 0), 'r-new']);
  assert.equal(await u.controller.send('Treść wiadomości'), false);
  assert.equal(u.controller.conversation.conversationId, null);
  handle(u, envelope('stream.ready', { resumed: true }));
  await waitFor(() => u.calls.some((w) => w.method === 'send'), 'wysyłka skrzynki');
  const sent = u.calls.filter((w) => w.method === 'send');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.args[0], 'r-new');
  assert.equal(sent[0]!.args[1], 'Treść wiadomości');
  assert.equal(u.controller.conversation.conversationId, 'r-new');
  assert.ok(u.calls.every((w) => w.method !== 'send' || w.args[0] !== ''));
});

test('otwarcie innej rozmowy porzuca osierocony wpis z komunikatem i nie wysyła go do tej rozmowy', async () => {
  const u = await build([new CoreError('E_OFFLINE', undefined, 0)]);
  await u.controller.send('Wiadomość bez rozmowy');
  await u.controller.isOpen('other');
  assert.deepEqual(u.errors.filter((b) => b === TEXT.conversation.unsentDiscarded), [TEXT.conversation.unsentDiscarded]);
  handle(u, envelope('stream.ready', { resumed: true }));
  await immediately();
  await immediately();
  assert.equal(u.calls.filter((w) => w.method === 'send').length, 0);
  assert.equal(u.calls.filter((w) => w.method === 'createConversation').length, 1, 'bez dodatkowego zakładania rozmowy dla porzuconego wpisu');
});

test('nowa rozmowa również porzuca osierocone wpisy', async () => {
  const u = await build([new CoreError('E_OFFLINE', undefined, 0)]);
  await u.controller.send('Wiadomość bez rozmowy');
  u.controller.fresh();
  assert.ok(u.errors.includes(TEXT.conversation.unsentDiscarded));
  handle(u, envelope('stream.ready', { resumed: true }));
  await immediately();
  assert.equal(u.calls.filter((w) => w.method === 'send').length, 0);
});

test('błąd jednej pozycji skrzynki nie wstrzymuje kolejnych (continue, nie break)', async () => {
  const u = await build([
    new CoreError('E_OFFLINE', undefined, 0), new CoreError('E_OFFLINE', undefined, 0), // Tu są dwie nieudane wysyłki użytkownika.
    new CoreError('E_OFFLINE', undefined, 0), 'r2', // Skrzynka: pierwsza pozycja nie zakłada rozmowy, druga tak.
  ]);
  await u.controller.send('first');
  await u.controller.send('second');
  handle(u, envelope('stream.ready', { resumed: true }));
  await waitFor(() => u.calls.some((w) => w.method === 'send'), 'wysyłka drugiej pozycji');
  const sent = u.calls.filter((w) => w.method === 'send');
  assert.deepEqual(sent.map((w) => [w.args[0], w.args[1]]), [['r2', 'second']]);
});

test('dwa szybkie stream.ready nie zakładają dwóch rozmów dla jednego osieroconego wpisu (reentrancja wyslijSkrzynke)', async () => {
  // Kolejka ma dwa identyfikatory: gdyby skrzynka ruszyła dwa razy równolegle, drugi przebieg założyłby „r-druga”.
  const u = await build([new CoreError('E_OFFLINE', undefined, 0), 'r-new', 'r-second']);
  assert.equal(await u.controller.send('Treść'), false);
  assert.equal(u.controller.conversation.conversationId, null);
  // Dwa stream.ready zanim pierwsza wysyłka skrzynki zdąży założyć rozmowę (zalozRozmowe mocki jest asynchroniczne).
  handle(u, envelope('stream.ready', { resumed: true }));
  handle(u, envelope('stream.ready', { resumed: true }));
  await waitFor(() => u.calls.some((w) => w.method === 'send'), 'wysyłka skrzynki');
  await immediately();
  await immediately();
  // `zalozRozmowe` kończy się raz nieudanie przy pierwszym „wyślij” (E_OFFLINE), a raz przy opróżnianiu skrzynki. Bez reentrancji drugi
  // stream.ready wywołałby trzecie zalozRozmowe i założył drugą rozmowę („r-druga”) dla tego samego osieroconego wpisu.
  assert.equal(u.calls.filter((w) => w.method === 'createConversation').length, 2, 'skrzynka założyła dokładnie jedną rozmowę mimo dwóch stream.ready');
  assert.equal(u.controller.conversation.conversationId, 'r-new');
  const sent = u.calls.filter((w) => w.method === 'send');
  assert.deepEqual(sent.map((w) => w.args[0]), ['r-new'], 'wysłano do jednej rozmowy, bez dubla');
});

// Poniższe testy sprawdzają decyzję „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”: wykonawca narzędzi target=browser.

function executorStub(override: Partial<AdapterBrowser> = {}): { executor: ActionExecutor; sent: unknown[]; navigations: string[] } {
  const sent: unknown[] = [];
  const navigations: string[] = [];
  const adapter: AdapterBrowser = {
    navigate: async (u) => { navigations.push(u); },
    newTab: async () => ({ tabId: 1 }),
    click: async () => true,
    fill: async (p) => p.length,
    read: async () => ({ title: 'T', address: 'https://x.pl/', content: 'text' }),
    ...override,
  };
  return { executor: { adapter, send: async (w) => { sent.push(w); } }, sent, navigations };
}

test('device.action: wykonawca wykonuje narzędzie w karcie i odsyła device.action.result z actionId', async () => {
  const w = executorStub();
  const u = await build([], w.executor);
  handle(u, envelope('device.action', { actionId: 'akt-1', tool: 'browser.navigate', args: { url: 'https://docs.example/' } }));
  await waitFor(() => w.sent.length === 1, 'odesłany wynik');
  assert.deepEqual(w.navigations, ['https://docs.example/']);
  assert.deepEqual(w.sent[0], { actionId: 'akt-1', ok: true, result: { ok: true } });
});

test('device.action: błąd narzędzia odsyłany jako ok=false (nie przerywa kanału)', async () => {
  const w = executorStub({ navigate: async () => { throw new Error('karta zamknięta'); } });
  const u = await build([], w.executor);
  handle(u, envelope('device.action', { actionId: 'akt-2', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }));
  await waitFor(() => w.sent.length === 1, 'odesłany wynik błędu');
  assert.deepEqual(w.sent[0], { actionId: 'akt-2', ok: false, error: 'karta zamknięta' });
});

test('device.action: bez wykonawcy panel ignoruje kopertę (nic nie wykonuje)', async () => {
  const u = await build();
  handle(u, envelope('device.action', { actionId: 'akt-3', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }));
  await immediately();
  assert.deepEqual(u.errors, []);
});

// Poniższe testy dotyczą tematu: wyścigi startu rozmowy.

const storage = (globalThis as unknown as { chrome: { storage: { local: { get: (k?: unknown) => Promise<Record<string, unknown>> } } } }).chrome.storage.local;

test('dwa szybkie „wyślij” przy pustej rozmowie dzielą jedno zalozRozmowe (bez dubla rozmowy)', async () => {
  const u = await build(['r-new']); // Tylko jeden identyfikator w kolejce — drugi zalozRozmowe dałby E_OFFLINE.
  const [a, b] = await Promise.all([u.controller.send('one'), u.controller.send('two')]);
  assert.deepEqual([a, b], [true, true]);
  assert.equal(u.calls.filter((w) => w.method === 'createConversation').length, 1, 'rozmowa założona dokładnie raz');
  assert.equal(u.controller.conversation.conversationId, 'r-new');
  const sent = u.calls.filter((w) => w.method === 'send');
  assert.equal(sent.length, 2);
  assert.ok(sent.every((w) => w.args[0] === 'r-new'), 'obie wiadomości do tej samej rozmowy');
});

test('wczytanie ostatniej rozmowy nie nadpisuje rozmowy założonej przez użytkownika w międzyczasie', async () => {
  const oldGet = storage.get;
  storage.get = async (): Promise<Record<string, unknown>> => { await new Promise((r) => setTimeout(r, 20)); return { 'too-conversation': 'old' }; };
  try {
    const u = await build(['r-new']);
    u.controller.start(); // Uruchamia wczytajOstatnia (opóźniony odczyt storage) i pętlę.
    await u.controller.send('świeża wiadomość'); // Zakłada r-nowa, zanim wróci zapis „stara”.
    await new Promise((r) => setTimeout(r, 60)); // Test czeka, aż wczytajOstatnia się dokończy.
    u.controller.stop();
    assert.equal(u.controller.conversation.conversationId, 'r-new', 'świeżo założona rozmowa zachowana');
    assert.ok(u.controller.conversation.bubbles.some((d) => d.text.includes('świeża wiadomość')));
  } finally {
    storage.get = oldGet;
  }
});

test('stream.ready przy rozmowaId=null ponawia wczytanie ostatniej rozmowy (start offline)', async () => {
  const oldGet = storage.get;
  let attempts = 0;
  storage.get = async (): Promise<Record<string, unknown>> => { attempts += 1; return { 'too-conversation': 'last' }; };
  try {
    const u = await build();
    // Bez start(): wczytajOstatnia nie była wołana; symulujemy gotowość kanału przy pustej rozmowie.
    assert.equal(u.controller.conversation.conversationId, null);
    handle(u, envelope('stream.ready', { resumed: false }));
    await waitFor(() => u.controller.conversation.conversationId === 'last', 'wczytanie po stream.ready');
    assert.ok(attempts >= 1);
  } finally {
    storage.get = oldGet;
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
