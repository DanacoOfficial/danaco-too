// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/vectors.test.ts
// Responsibility:   Implements vectors.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wspólne wektory podpisów z decyzji „Uwierzytelnienie urządzeń” (contracts/fixtures/signatures.json) względem funkcji klienta webowego (src/core/signature.ts).
// Ten sam plik czyta rdzeń (services/core/tests/test_signature_vectors.py): tekst do podpisu, skrót ciała, kanoniczny JSON
// potwierdzenia i prawdziwe podpisy Ed25519 muszą być bajt w bajt takie same w każdym języku.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Hex, zBase64 } from '../src/core/encoding.ts';
import { canonicalJson, confirmationText, challengeText, requestText } from '../src/core/signature.ts';

interface RequestVector { name: string; input: { method: string; target: string; body: string; time: number; nonce: string; deviceId: string }; bodyHash: string; text: string }
interface Challenge { name: string; input: { nonce: string; deviceId: string }; text: string }
interface Confirmation { name: string; input: { deviceId: string; action: string; body: Record<string, unknown>; time: number }; canonicalJson: string; bodyHash: string; text: string }
interface Signature { name: string; kind: string; publicKey: string; text: string; signature: string }

const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'contracts', 'fixtures', 'signatures.json'), 'utf8')) as {
  requests: RequestVector[];
  challenges: Challenge[];
  confirmations: Confirmation[];
  signatures: Signature[];
};

for (const w of vectors.requests) {
  test(`wektor żądania „${w.name}”: skrót ciała i tekst do podpisu`, async () => {
    const hash = await sha256Hex(w.input.body);
    assert.equal(hash, w.bodyHash);
    assert.equal(requestText(w.input.method, w.input.target, hash, w.input.time, w.input.nonce, w.input.deviceId), w.text);
  });
}

for (const w of vectors.challenges) {
  test(`wektor wyzwania WS „${w.name}”`, () => {
    assert.equal(challengeText(w.input.nonce, w.input.deviceId), w.text);
  });
}

for (const w of vectors.confirmations) {
  test(`wektor potwierdzenia „${w.name}”: kanoniczny JSON, skrót i tekst`, async () => {
    const without = Object.fromEntries(Object.entries(w.input.body).filter(([key]) => key !== 'confirmation'));
    const canon = canonicalJson(without);
    assert.equal(canon, w.canonicalJson);
    const hash = await sha256Hex(canon);
    assert.equal(hash, w.bodyHash);
    assert.equal(confirmationText(w.input.deviceId, w.input.action, hash, w.input.time), w.text);
  });
}

for (const p of vectors.signatures) {
  test(`podpis Ed25519 „${p.name}” weryfikuje się WebCrypto, a zmieniony tekst nie`, async () => {
    const key = await crypto.subtle.importKey('raw', zBase64(p.publicKey) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    const signature = zBase64(p.signature) as BufferSource;
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, new TextEncoder().encode(p.text)), true);
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, new TextEncoder().encode(`${p.text}x`)), false);
  });
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
