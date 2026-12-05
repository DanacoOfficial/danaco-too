// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/ws.test.ts
// Responsibility:   Implements ws.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Kanał główny WebSocket: wyzwanie Ed25519, wznowienie lastEventId, pomijanie heartbeat, błędy przed gotowością (wtedy zapas SSE).
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generatePair, challengeText } from '../src/core/signature.ts';
import { zBase64 } from '../src/core/encoding.ts';
import { wsAddress, WsChannelError, startWsChannel, type WsSocket } from '../src/core/ws.ts';
import { channelAuthorizationError } from '../src/core/client.ts';

class SocketStub implements WsSocket {
  onopen: ((z: unknown) => void) | null = null;
  onmessage: ((z: { data: unknown }) => void) | null = null;
  onerror: ((z: unknown) => void) | null = null;
  onclose: ((z: { code: number; reason?: string }) => void) | null = null;
  sent: Record<string, unknown>[] = [];
  closed: number | null = null;
  send(data: string): void { this.sent.push(JSON.parse(data) as Record<string, unknown>); }
  close(code = 1000): void { this.closed = code; this.onclose?.({ code: code }); }
  receive(kind: string, payload: unknown = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type: kind, id: 'x', sessionId: 'system', payload: payload, status: 'ok', timestamp: new Date().toISOString() }) });
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

test('adres WebSocket wynika ze schematu strony (https → wss, http → ws)', () => {
  assert.equal(wsAddress({ protocol: 'https:', host: 'too.danaco-group.pl' }), 'wss://too.danaco-group.pl/ws');
  assert.equal(wsAddress({ protocol: 'http:', host: '127.0.0.1:4599' }), 'ws://127.0.0.1:4599/ws');
});

test('odpowiedź na wyzwanie: podpis nonce+deviceId i lastEventId tylko w pierwszej odpowiedzi', async () => {
  const pair = await generatePair();
  const socket = new SocketStub();
  const envelopes: Envelope[] = [];
  let ready = 0;
  const control = new AbortController();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'dev-1', privateKey: pair.privateKey, lastId: 41, factory: () => socket }, (k) => envelopes.push(k), control.signal, () => { ready += 1; });
  socket.receive('auth.challenge', { nonce: 'NONCE-A', expiresInSeconds: 15 });
  await tick();
  assert.equal(socket.sent.length, 1);
  const first = socket.sent[0]!;
  assert.equal(first['type'], 'auth.response');
  const payload = first['payload'] as Record<string, unknown>;
  assert.equal(payload['deviceId'], 'dev-1');
  assert.equal(payload['lastEventId'], 41);
  const text = new TextEncoder().encode(challengeText('NONCE-A', 'dev-1'));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, pair.publicKey, zBase64(String(payload['signature'])) as BufferSource, text), true);

  socket.receive('stream.ready', { deviceId: 'dev-1', resumed: true });
  socket.receive('system.heartbeat', { time: 'x' });
  socket.receive('chat.chunk', { conversationId: 'c', index: 0, text: 'a' });
  socket.receive('auth.challenge', { nonce: 'NONCE-B', expiresInSeconds: 15 });
  await tick();
  assert.equal(ready, 1);
  assert.deepEqual(envelopes.map((k) => k.type), ['stream.ready', 'chat.chunk']); // Heartbeat i wyzwanie nie trafiają do aplikacji.
  const second = socket.sent[1]!['payload'] as Record<string, unknown>;
  assert.equal('lastEventId' in second, false);

  control.abort();
  await work;
  assert.equal(socket.closed, 1000);
});

test('zamknięcie przed gotowością: BladKanaluWs z przedGotowoscia=true (aplikacja przechodzi na SSE)', async () => {
  const pair = await generatePair();
  const socket = new SocketStub();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, new AbortController().signal);
  socket.onclose?.({ code: 1006 });
  await assert.rejects(work, (e: unknown) => e instanceof WsChannelError && e.beforeReady === true && e.code === 1006);
});

test('zamknięcie po gotowości: przedGotowoscia=false (ponowne łączenie tym samym kanałem)', async () => {
  const pair = await generatePair();
  const socket = new SocketStub();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, new AbortController().signal);
  socket.receive('stream.ready', {});
  socket.onclose?.({ code: 1006 });
  await assert.rejects(work, (e: unknown) => e instanceof WsChannelError && e.beforeReady === false);
});

test('błąd fabryki gniazda (brak WebSocket) jest błędem przed gotowością', async () => {
  const pair = await generatePair();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => { throw new Error('none'); } }, () => undefined, new AbortController().signal);
  await assert.rejects(work, (e: unknown) => e instanceof WsChannelError && e.beforeReady);
});

// Poniższe testy sprawdzają ustalenie „Brak watchdogu i limitu gotowości połączenia”: limit na stream.ready i watchdog ciszy (fałszywe zegary).

test('brak stream.ready w 15 s: gniazdo zamknięte, BladKanaluWs przed gotowością (ponowienie lub zapas SSE)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  const socket = new SocketStub();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, new AbortController().signal);
  const check = assert.rejects(work, (e: unknown) => e instanceof WsChannelError && e.beforeReady === true && e.code === 0);
  socket.receive('auth.challenge', { nonce: 'N', expiresInSeconds: 15 }); // Wyzwanie przychodzi bez dalszego ciągu.
  t.mock.timers.tick(14_999);
  assert.equal(socket.closed, null);
  t.mock.timers.tick(1);
  await check;
  assert.equal(socket.closed, 4000);
});

test('stream.ready kasuje limit gotowości; cisza 35 s po gotowości zrywa kanał (przedGotowoscia = false)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  const socket = new SocketStub();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, new AbortController().signal);
  const check = assert.rejects(work, (e: unknown) => e instanceof WsChannelError && e.beforeReady === false && e.code === 0);
  t.mock.timers.tick(5_000);
  socket.receive('stream.ready', { deviceId: 'd', resumed: false });
  t.mock.timers.tick(34_999);
  assert.equal(socket.closed, null, 'limit gotowości 15 s nie działa po stream.ready');
  t.mock.timers.tick(1);
  await check;
  assert.equal(socket.closed, 4000);
});

test('każda ramka, także system.heartbeat, odnawia odliczanie ciszy', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pair = await generatePair();
  const socket = new SocketStub();
  const control = new AbortController();
  const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, control.signal);
  socket.receive('stream.ready', { deviceId: 'd', resumed: false });
  for (let i = 0; i < 6; i += 1) {
    t.mock.timers.tick(30_000);
    socket.receive('system.heartbeat', { time: 'x' });
  }
  assert.equal(socket.closed, null);
  control.abort();
  await work;
  assert.equal(socket.closed, 1000);
});

test('4401 po stream.ready to zwykłe rozłączenie (bez wylogowania), 4401 przed gotowością to odmowa podpisu, 4403 odwołanie', async () => {
  const pair = await generatePair();
  const isOpen = async (code: number, ready: boolean): Promise<WsChannelError> => {
    const socket = new SocketStub();
    const work = startWsChannel({ address: 'ws://x/ws', deviceId: 'd', privateKey: pair.privateKey, lastId: null, factory: () => socket }, () => undefined, new AbortController().signal);
    if (ready) socket.receive('stream.ready', { deviceId: 'd', resumed: false });
    socket.onclose?.({ code: code });
    return work.then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as WsChannelError);
  };
  const afterReady = await isOpen(4401, true);
  assert.equal(afterReady.beforeReady, false);
  assert.equal(channelAuthorizationError(afterReady), null);
  const beforeReady = await isOpen(4401, false);
  assert.equal(beforeReady.beforeReady, true);
  assert.equal(channelAuthorizationError(beforeReady)?.status, 401);
  const revoked = await isOpen(4403, true);
  assert.equal(channelAuthorizationError(revoked)?.code, 'E_DEVICE_REVOKED');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
