// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/signature.test.ts
// Responsibility:   Implements signature.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { randomNonce, sha256Hex } from '../src/core/encoding.ts';
import { generatePair, publicKeyBase64, signatureHeaders, fingerprint, challengeText, requestText } from '../src/core/signature.ts';

test('tekst żądania ma format z decyzji „Uwierzytelnienie urządzeń” (siedem wierszy)', () => {
  const t = requestText('post', '/api/conversations?x=1', 'abc', 1700000000, 'N'.repeat(16), 'dev-1');
  assert.equal(t, ['DANACO-TOO-V1', 'POST', '/api/conversations?x=1', 'abc', '1700000000', 'N'.repeat(16), 'dev-1'].join('\n'));
  assert.equal(challengeText('n', 'd'), 'DANACO-TOO-WS-V1\nn\nd');
});

test('nonce spełnia wzorzec rdzenia i jest różny', () => {
  const a = randomNonce();
  assert.match(a, /^[A-Za-z0-9_-]{16,64}$/);
  assert.notEqual(a, randomNonce());
});

test('sha256Hex pustego ciała zgadza się z node:crypto', async () => {
  assert.equal(await sha256Hex(''), createHash('sha256').update('').digest('hex'));
});

test('podpis żądania weryfikuje się kluczem publicznym; klucz prywatny jest niewyeksportowywalny', async () => {
  const pair = await generatePair();
  assert.equal(pair.privateKey.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const body = '{"text":"cześć"}';
  const h = await signatureHeaders(pair.privateKey, 'POST', '/api/conversations/1/messages', body, 'device-1', 1700000000, 'abcdefghijklmnop');
  assert.equal(h['X-Too-Device'], 'device-1');
  const text = requestText('POST', '/api/conversations/1/messages', await sha256Hex(body), 1700000000, 'abcdefghijklmnop', 'device-1');
  const signature = Uint8Array.from(atob(h['X-Too-Signature']), (c) => c.charCodeAt(0));
  assert.equal(signature.length, 64);
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, pair.publicKey, signature, new TextEncoder().encode(text)), true);
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, pair.publicKey, signature, new TextEncoder().encode(text + 'x')), false);
});

test('rejestracja podpisuje wartość „register” i nie wysyła X-Too-Device', async () => {
  const pair = await generatePair();
  const h = await signatureHeaders(pair.privateKey, 'POST', '/api/devices/registration', '{}', 'register', 1700000000, 'abcdefghijklmnop');
  assert.equal(h['X-Too-Device'], undefined);
  const text = requestText('POST', '/api/devices/registration', await sha256Hex('{}'), 1700000000, 'abcdefghijklmnop', 'register');
  const signature = Uint8Array.from(atob(h['X-Too-Signature']), (c) => c.charCodeAt(0));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, pair.publicKey, signature, new TextEncoder().encode(text)), true);
});

test('klucz publiczny ma 32 bajty, odcisk to 4 grupy po 4 znaki', async () => {
  const pair = await generatePair();
  const b64 = await publicKeyBase64(pair.publicKey);
  assert.equal(atob(b64).length, 32);
  assert.match(await fingerprint(b64), /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
