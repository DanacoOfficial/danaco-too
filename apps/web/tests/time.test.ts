// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/time.test.ts
// Responsibility:   Implements time.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Korekta zegara z nagłówka Date odpowiedzi rdzenia: znacznik czasu podpisu ma mieścić się w oknie ±120 s rdzenia.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { coreTime, MAX_OFFSET_S, clockOffset, setFromHeaderDate, resetOffset } from '../src/core/time.ts';
import { CoreError, CoreClient } from '../src/core/client.ts';
import { generatePair, signatureHeaders } from '../src/core/signature.ts';

afterEach(() => resetOffset());

test('zegar urządzenia 2 h do tyłu: przesunięcie z nagłówka Date i czas rdzenia', () => {
  const now = Date.now();
  const server = new Date(now + 7_200_000).toUTCString();
  const offset = setFromHeaderDate(server, now - 100, now + 100);
  assert.ok(offset > 7_190 && offset <= 7_201, String(offset));
  assert.equal(clockOffset(), offset);
  assert.ok(Math.abs(coreTime() - (Math.floor(now / 1000) + 7_200)) < 3);
});

test('zegar urządzenia w przód: przesunięcie ujemne', () => {
  const now = Date.now();
  const offset = setFromHeaderDate(new Date(now - 600_000).toUTCString(), now, now);
  assert.ok(offset < -595 && offset > -605, String(offset));
});

test('drobne różnice (do 5 s), brak i błędny nagłówek nie zmieniają czasu', () => {
  const now = Date.now();
  assert.equal(setFromHeaderDate(new Date(now + 2_000).toUTCString(), now, now), 0);
  assert.equal(setFromHeaderDate(null, now, now), 0);
  setFromHeaderDate(new Date(now + 3_600_000).toUTCString(), now, now);
  const fixed = clockOffset();
  assert.ok(fixed > 3_590);
  assert.equal(setFromHeaderDate('to nie data', now, now), fixed, 'błędny nagłówek zostawia dotychczasową korektę');
  assert.equal(setFromHeaderDate(null, now, now), fixed);
});

test('różnica większa niż doba to błędny nagłówek, nie przesunięty zegar', () => {
  const now = Date.now();
  assert.equal(setFromHeaderDate(new Date(now + (MAX_OFFSET_S + 3_600) * 1000).toUTCString(), now, now), 0);
});

test('nagłówki podpisu dostają skorygowany znacznik czasu', async () => {
  const pair = await generatePair();
  const now = Date.now();
  setFromHeaderDate(new Date(now + 3_600_000).toUTCString(), now, now);
  const n = await signatureHeaders(pair.privateKey, 'GET', '/api/status', '', 'dev-1');
  assert.ok(Math.abs(Number(n['X-Too-Timestamp']) - (Math.floor(now / 1000) + 3_600)) < 3);
});

test('klient poprawia zegar z nagłówka Date nawet odpowiedzi 401 i ponawia żądanie raz z poprawnym znacznikiem czasu', async () => {
  const pair = await generatePair();
  const coreClock = Math.floor(Date.now() / 1000) + 7_200; // zegar urządzenia 2 h do tyłu
  const markers: number[] = [];
  const k = new CoreClient('', async (_a, o) => {
    const headers = o?.headers as Record<string, string>;
    const marker = Number(headers['X-Too-Timestamp']);
    markers.push(marker);
    const answerHeaders = { 'Content-Type': 'application/json', Date: new Date(coreClock * 1000).toUTCString() };
    if (Math.abs(marker - coreClock) > 120) {
      return new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'zły czas', status: 'error' }), { status: 401, headers: answerHeaders });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200, headers: answerHeaders });
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await k.conversations();
  assert.equal(markers.length, 2, 'jedno ponowienie po korekcie zegara');
  assert.ok(Math.abs(markers[1]! - coreClock) < 3);
});

test('401 przy poprawnym zegarze nie jest ponawiane w kółko i nie wymaga korekty', async () => {
  const pair = await generatePair();
  let calls = 0;
  const k = new CoreClient('', async () => {
    calls += 1;
    return new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }), { status: 401, headers: { Date: new Date().toUTCString() } });
  });
  k.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  await assert.rejects(k.state(), (e: unknown) => e instanceof CoreError && e.status === 401 && e.unauthorized && !e.revoked);
  assert.equal(calls, 1);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
