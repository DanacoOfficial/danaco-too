// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { losowyNonce, sha256Hex } from '../src/core/encoding.ts';
import { generujPare, kluczPublicznyBase64, naglowkiPodpisu, odcisk, tekstWyzwania, tekstZadania } from '../src/core/signature.ts';

test('tekst żądania ma format z decyzji „Uwierzytelnienie urządzeń” (siedem wierszy)', () => {
  const t = tekstZadania('post', '/api/conversations?x=1', 'abc', 1700000000, 'N'.repeat(16), 'dev-1');
  assert.equal(t, ['DANACO-TOO-V1', 'POST', '/api/conversations?x=1', 'abc', '1700000000', 'N'.repeat(16), 'dev-1'].join('\n'));
  assert.equal(tekstWyzwania('n', 'd'), 'DANACO-TOO-WS-V1\nn\nd');
});

test('nonce spełnia wzorzec rdzenia i jest różny', () => {
  const a = losowyNonce();
  assert.match(a, /^[A-Za-z0-9_-]{16,64}$/);
  assert.notEqual(a, losowyNonce());
});

test('sha256Hex pustego ciała zgadza się z node:crypto', async () => {
  assert.equal(await sha256Hex(''), createHash('sha256').update('').digest('hex'));
});

test('podpis żądania weryfikuje się kluczem publicznym; klucz prywatny jest niewyeksportowywalny', async () => {
  const para = await generujPare();
  assert.equal(para.prywatny.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey('pkcs8', para.prywatny));
  const cialo = '{"text":"cześć"}';
  const h = await naglowkiPodpisu(para.prywatny, 'POST', '/api/conversations/1/wiadomosci', cialo, 'urzadzenie-1', 1700000000, 'abcdefghijklmnop');
  assert.equal(h['X-Too-Device'], 'urzadzenie-1');
  const tekst = tekstZadania('POST', '/api/conversations/1/wiadomosci', await sha256Hex(cialo), 1700000000, 'abcdefghijklmnop', 'urzadzenie-1');
  const podpis = Uint8Array.from(atob(h['X-Too-Signature']), (c) => c.charCodeAt(0));
  assert.equal(podpis.length, 64);
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, podpis, new TextEncoder().encode(tekst)), true);
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, podpis, new TextEncoder().encode(tekst + 'x')), false);
});

test('rejestracja podpisuje wartość „register” i nie wysyła X-Too-Device', async () => {
  const para = await generujPare();
  const h = await naglowkiPodpisu(para.prywatny, 'POST', '/api/devices/registration', '{}', 'register', 1700000000, 'abcdefghijklmnop');
  assert.equal(h['X-Too-Device'], undefined);
  const tekst = tekstZadania('POST', '/api/devices/registration', await sha256Hex('{}'), 1700000000, 'abcdefghijklmnop', 'register');
  const podpis = Uint8Array.from(atob(h['X-Too-Signature']), (c) => c.charCodeAt(0));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, podpis, new TextEncoder().encode(tekst)), true);
});

test('klucz publiczny ma 32 bajty, odcisk to 4 grupy po 4 znaki', async () => {
  const para = await generujPare();
  const b64 = await kluczPublicznyBase64(para.publiczny);
  assert.equal(atob(b64).length, 32);
  assert.match(await odcisk(b64), /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
});
