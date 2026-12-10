// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/client.test.ts
// Responsibility:   Implements client.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CoreError, CoreClient, SignatureRefusalCounter, channelAuthorizationError, errorReaction } from '../src/core/client.ts';
import { generatePair } from '../src/core/signature.ts';
import { validReleaseList, formatSize } from '../src/ui/screen-apps.ts';
import { TEXT } from '../src/text/pl.ts';

function answer(status: number, ciało: unknown): Response {
  return new Response(JSON.stringify(ciało), { status, headers: { 'Content-Type': 'application/json' } });
}

test('zdrowie: poprawna odpowiedź', async () => {
  const k = new CoreClient('', async () => answer(200, { status: 'ok', version: '0.2.0', sha: 'x' }));
  assert.equal((await k.health()).version, '0.2.0');
});

test('błąd sieci to BladRdzenia E_OFFLINE', async () => {
  const k = new CoreClient('', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(k.health(), (e: unknown) => e instanceof CoreError && e.offline && e.status === 0);
});

test('błąd rdzenia zachowuje kod i komunikat z kontraktu', async () => {
  const k = new CoreClient('', async () => answer(403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' }));
  const pair = await generatePair();
  await assert.rejects(k.register('ZLYKOD0000', 'Test', 'AAAA', pair.privateKey), (e: unknown) =>
    e instanceof CoreError && e.code === 'E_PAIRING_CODE_INVALID' && e.status === 403);
});

test('żądanie bez tożsamości kończy się E_UNAUTHORIZED bez wysyłania', async () => {
  let called = false;
  const k = new CoreClient('', async () => { called = true; return answer(200, {}); });
  await assert.rejects(k.state(), (e: unknown) => e instanceof CoreError && e.code === 'E_UNAUTHORIZED');
  assert.equal(called, false);
});

test('podpisane żądanie niesie nagłówki X-Too-* i treść JSON', async () => {
  const pair = await generatePair();
  let headers: Record<string, string> = {};
  let ciało = '';
  const k = new CoreClient('', async (_a, o) => { headers = o?.headers as Record<string, string>; ciało = String(o?.body ?? ''); return answer(202, { conversationId: 'r', messageId: 'm', duplicate: false }); });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await k.send('r', 'cześć', 'client-1');
  assert.equal(headers['X-Too-Device'], 'dev-1');
  assert.match(headers['X-Too-Nonce']!, /^[A-Za-z0-9_-]{16,64}$/);
  assert.ok(headers['X-Too-Signature']);
  assert.deepEqual(JSON.parse(ciało), { text: 'cześć', clientId: 'client-1' });
});

test('strumień zdarzeń odczytuje koperty z SSE i przekazuje Last-Event-ID', async () => {
  const pair = await generatePair();
  let headers: Record<string, string> = {};
  const text = 'id: 3\nevent: chat.chunk\ndata: {"type":"chat.chunk","id":"1","sessionId":"s","payload":{"index":0,"text":"A","conversationId":"r"},"status":"ok","timestamp":"t","seq":3}\n\n';
  const k = new CoreClient('', async (_a, o) => { headers = o?.headers as Record<string, string>; return new Response(text, { status: 200 }); });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const received: string[] = [];
  await k.stream(2, (kop) => received.push(`${kop.type}:${kop.seq}`), new AbortController().signal);
  assert.deepEqual(received, ['chat.chunk:3']);
  assert.equal(headers['Last-Event-ID'], '2');
});

test('strumień: przerwanie podczas podpisywania (po wejściu, przed podpięciem słuchacza) nie wysyła żądania', async () => {
  const pair = await generatePair();
  let calls = 0;
  const k = new CoreClient('', async () => { calls += 1; return new Response('', { status: 200 }); });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const ster = new AbortController();
  const p = k.stream(null, () => {}, ster.signal);
  ster.abort(); // Sygnał przerwany w oknie wyścigu: w trakcie await podpisane, zanim podpięto słuchacz „abort”.
  await p;
  assert.equal(calls, 0, 'żądanie strumienia nie zostało wysłane po przerwaniu');
});

test('lista wydań: filtruje wpisy bez poprawnej nazwy pliku', () => {
  const l = validReleaseList({ files: [
    { name: 'A', version: '1', file: 'a.apk' },
    { name: 'B', version: '1', file: '../etc/passwd' },
    { name: 'C', version: '1' },
  ] });
  assert.deepEqual(l.map((p) => p.file), ['a.apk']);
  assert.throws(() => validReleaseList({}));
  assert.equal(formatSize(2_097_152), '2,0 MB');
});

test('lista wydań: manifest sprzed zmiany nazw pól (pliki, nazwa, wersja, plik, rozmiar) daje te same wpisy', () => {
  const l = validReleaseList({ wersja: '0.1.4', pliki: [
    { nazwa: 'Android (APK)', wersja: '0.1.4', plik: 'danaco-too-0.1.4.apk', rozmiar: 5342966, sha256: 'ab' },
    { nazwa: 'Zły', wersja: '1', plik: '../x' },
  ] });
  assert.deepEqual(l, [{ name: 'Android (APK)', version: '0.1.4', file: 'danaco-too-0.1.4.apk', size: 5342966, sha256: 'ab' }]);
});

test('błąd rdzenia: komunikat dla użytkownika z pliku tekstów, komunikat serwera w szczegółach', async () => {
  const k = new CoreClient('', async () => answer(403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' }));
  const pair = await generatePair();
  await assert.rejects(k.register('ZLYKOD0000', 'Test', 'AAAA', pair.privateKey), (e: unknown) =>
    e instanceof CoreError && e.message === TEXT.errors.codes.E_PAIRING_CODE_INVALID.title && e.description === TEXT.errors.codes.E_PAIRING_CODE_INVALID.description
    && e.details === 'E_PAIRING_CODE_INVALID: Kod rejestracji jest nieprawidłowy lub został już użyty.');
  const conflict = new CoreClient('', async () => answer(409, { code: 'E_CONFLICT', message: 'Takie zadanie już czeka w kolejce.', status: 'error' }));
  conflict.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(conflict.state(), (e: unknown) => e instanceof CoreError && e.message === 'Takie zadanie już czeka w kolejce.' && e.details === 'Kod błędu: E_CONFLICT');
  const unknown = new CoreClient('', async () => new Response('bramka', { status: 502 }));
  unknown.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(unknown.state(), (e: unknown) => e instanceof CoreError && e.code === 'HTTP_502' && e.message === TEXT.errors.default.title);
});

// Poniższe testy sprawdzają ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”: tożsamość znika wyłącznie po odwołaniu urządzenia.

test('reakcja na błąd: kasowanie tożsamości tylko dla E_DEVICE_REVOKED, 401 to odmowa podpisu', () => {
  assert.equal(errorReaction(new CoreError('E_DEVICE_REVOKED', undefined, 403)), 'revoked');
  assert.equal(errorReaction(new CoreError('E_UNAUTHORIZED', undefined, 401)), 'denial-signature');
  assert.equal(errorReaction(new CoreError('HTTP_401', undefined, 401)), 'denial-signature');
  assert.equal(errorReaction(new CoreError('E_FORBIDDEN', undefined, 403)), 'other', '403 z innym kodem nie jest odwołaniem');
  assert.equal(errorReaction(new CoreError('HTTP_403', undefined, 403)), 'other');
  assert.equal(errorReaction(new CoreError('E_OFFLINE', undefined, 0)), 'other');
  assert.equal(errorReaction(new Error('x')), 'other');
});

test('HTTP: 401 daje błąd odmowy podpisu, 403 E_DEVICE_REVOKED błąd odwołania', async () => {
  const pair = await generatePair();
  const k401 = new CoreClient('', async () => answer(401, { code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }));
  k401.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(k401.state(), (e: unknown) => errorReaction(e) === 'denial-signature');
  const k403 = new CoreClient('', async () => answer(403, { code: 'E_DEVICE_REVOKED', message: 'x', status: 'error' }));
  k403.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(k403.state(), (e: unknown) => errorReaction(e) === 'revoked');
});

test('kanał WebSocket: 4403 to odwołanie, 4401 przed gotowością odmowa podpisu, 4401 po gotowości zwykłe rozłączenie', () => {
  assert.equal(errorReaction(channelAuthorizationError({ code: 4403, beforeReady: false })), 'revoked');
  assert.equal(errorReaction(channelAuthorizationError({ code: 4403, beforeReady: true })), 'revoked');
  assert.equal(errorReaction(channelAuthorizationError({ code: 4401, beforeReady: true })), 'denial-signature');
  assert.equal(channelAuthorizationError({ code: 4401, beforeReady: false }), null, 'timeout okresowego wyzwania po uśpieniu nie jest odmową');
  assert.equal(channelAuthorizationError({ code: 1006, beforeReady: true }), null);
});

test('propozycja ponownego parowania dopiero po trzech kolejnych odmowach przy skorygowanym zegarze', () => {
  const counter = new SignatureRefusalCounter();
  assert.equal(counter.refusal(false), false);
  assert.equal(counter.refusal(false), false);
  assert.equal(counter.refusal(false), true, 'trzecia odmowa');
  assert.equal(counter.refusal(false), false);
  assert.equal(counter.refusal(true), false, 'odmowa wyjaśniona korektą zegara zeruje licznik');
  assert.equal(counter.refusal(false), false);
  assert.equal(counter.refusal(false), false);
  counter.reset();
  assert.equal(counter.refusal(false), false, 'po osiągnięciu gotowości licznik jest zerowany');
});

// Poniższe testy sprawdzają ustalenie „Historia ładuje tylko pierwszą stronę”: historia stronami.

function page(start: number, count: number, hasMore: boolean): Response {
  const items = Array.from({ length: count }, (_, i) => ({ messageId: `m${start + i}`, seq: start + i, role: 'user', text: 't', status: 'complete', createdAt: 't' }));
  return answer(200, { conversationId: 'r1', items, hasMore });
}

test('historiaPelna pobiera kolejne strony z po = ostatni seq, dopóki hasMore', async () => {
  const pair = await generatePair();
  const addresses: string[] = [];
  const k = new CoreClient('', async (a) => {
    addresses.push(a);
    const after = Number(/after=(\d+)/.exec(a)![1]);
    return after === 0 ? page(1, 200, true) : after === 200 ? page(201, 200, true) : page(401, 50, false);
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const result = await k.fullHistory('r1');
  assert.equal(result.items.length, 450);
  assert.equal(result.items[449]!.seq, 450);
  assert.equal(result.hasMore, false);
  assert.deepEqual(addresses.map((a) => /after=(\d+)/.exec(a)![1]), ['0', '200', '400']);
});

test('historiaPelna trzyma koniec rozmowy: co najwyżej `max` ostatnich wiadomości', async () => {
  const pair = await generatePair();
  const k = new CoreClient('', async (a) => {
    const after = Number(/after=(\d+)/.exec(a)![1]);
    return after === 0 ? page(1, 200, true) : after === 200 ? page(201, 200, true) : page(401, 100, false);
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const result = await k.fullHistory('r1', 300);
  assert.equal(result.items.length, 300);
  assert.equal(result.items[0]!.seq, 201);
  assert.equal(result.items[299]!.seq, 500);
});

test('historiaPelna nie zapętla się, gdy rdzeń zgłasza hasMore bez postępu seq', async () => {
  const pair = await generatePair();
  let calls = 0;
  const k = new CoreClient('', async () => { calls += 1; return page(1, 3, true); });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  const result = await k.fullHistory('r1');
  assert.equal(calls, 2, 'drugie pobranie z po=3 zwraca te same seq, więc przerywamy');
  assert.equal(result.hasMore, true);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
