// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/sse.test.ts
// Responsibility:   Implements sse.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParserSse } from '../src/core/sse.ts';
import { CoreError, CoreClient } from '../src/core/client.ts';
import { generatePair } from '../src/core/signature.ts';

test('parser SSE składa zdarzenie z fragmentów', () => {
  const p = new ParserSse();
  assert.deepEqual(p.load('id: 7\nevent: chat.ch'), []);
  const z = p.load('unk\ndata: {"a":1}\n\n');
  assert.deepEqual(z, [{ id: '7', eventValue: 'chat.chunk', data: '{"a":1}' }]);
});

test('parser SSE pomija komentarze (heartbeat) i obsługuje CRLF', () => {
  const p = new ParserSse();
  const z = p.load(': heartbeat\r\n\r\nevent: x\r\ndata: 1\r\n\r\n');
  assert.equal(z.length, 1);
  assert.equal(z[0]!.eventValue, 'x');
  assert.equal(z[0]!.data, '1');
});

test('parser SSE łączy wiele wierszy data i zwraca kilka zdarzeń naraz', () => {
  const p = new ParserSse();
  const z = p.load('data: a\ndata: b\n\ndata: c\n\n');
  assert.deepEqual(z.map((e) => e.data), ['a\nb', 'c']);
  assert.equal(z[0]!.eventValue, 'message');
});

// Poniższe testy sprawdzają ustalenie „Brak watchdogu i limitu gotowości połączenia”: limit na nagłówki i watchdog ciszy strumienia SSE (fałszywe zegary).

function expectedOffline(e: unknown): boolean {
  return e instanceof CoreError && e.offline;
}

test('SSE: nagłówki, które nie dochodzą w 15 s, kończą połączenie błędem E_OFFLINE', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  let called!: () => void;
  const afterCall = new Promise<void>((r) => { called = r; });
  let interrupted = false;
  const k = new CoreClient('', (_a, o) => new Promise<Response>((_res, reg) => {
    o!.signal!.addEventListener('abort', () => { interrupted = true; reg(new DOMException('Aborted', 'AbortError')); });
    called();
  }));
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const result = k.stream(null, () => undefined, new AbortController().signal);
  const check = assert.rejects(result, expectedOffline);
  await afterCall;
  t.mock.timers.tick(14_999);
  assert.equal(interrupted, false);
  t.mock.timers.tick(1);
  await check;
  assert.equal(interrupted, true);
});

test('SSE: cisza 35 s w otwartym strumieniu kończy się E_OFFLINE, a każda ramka (także komentarz heartbeat) odnawia odliczanie', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const k = new CoreClient('', (_a, o) => {
    o!.signal!.addEventListener('abort', () => { try { controller.error(new Error('abort')); } catch { /* Kontroler jest już zamknięty. */ } });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  let opened!: () => void;
  const afterOpen = new Promise<void>((r) => { opened = r; });
  let bytes = 0;
  let toBytesCalled: (() => void) | null = null;
  const result = k.stream(null, () => undefined, new AbortController().signal, () => opened(), () => { bytes += 1; toBytesCalled?.(); });
  const check = assert.rejects(result, expectedOffline);
  await afterOpen;
  const afterBytes = (): Promise<void> => new Promise<void>((r) => { toBytesCalled = r; });

  t.mock.timers.tick(34_000);
  let waits = afterBytes();
  controller.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
  await waits;
  assert.equal(bytes, 1);
  t.mock.timers.tick(34_999); // Odliczanie ruszyło od nowa po ramce.
  waits = afterBytes();
  controller.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
  await waits;
  t.mock.timers.tick(35_000);
  await check;
});

test('SSE: przerwanie sygnałem przez wywołującego kończy strumień bez błędu', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const k = new CoreClient('', (_a, o) => {
    o!.signal!.addEventListener('abort', () => { try { controller.error(new Error('abort')); } catch { /* Kontroler jest już zamknięty. */ } });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const control = new AbortController();
  let opened!: () => void;
  const afterOpen = new Promise<void>((r) => { opened = r; });
  const result = k.stream(null, () => undefined, control.signal, () => opened());
  await afterOpen;
  control.abort();
  await result;
});

test('SSE: odpowiedź 401 pozostaje błędem BladRdzenia (bez kasowania tożsamości po stronie klienta)', async () => {
  const pair = await generatePair();
  const k = new CoreClient('', async () => new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }), { status: 401 }));
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(k.stream(null, () => undefined, new AbortController().signal), (e: unknown) => e instanceof CoreError && e.status === 401 && !e.revoked);
  const revoked = new CoreClient('', async () => new Response(JSON.stringify({ code: 'E_DEVICE_REVOKED', message: 'x', status: 'error' }), { status: 403 }));
  revoked.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(revoked.stream(null, () => undefined, new AbortController().signal), (e: unknown) => e instanceof CoreError && e.revoked);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
