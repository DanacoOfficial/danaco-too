// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wspólne wektory podpisów z decyzji „Uwierzytelnienie urządzeń” (contracts/fixtures/signatures.json) względem funkcji klienta webowego (src/core/signature.ts).
// Ten sam plik czyta rdzeń (services/core/tests/test_signature_vectors.py): tekst do podpisu, skrót ciała, kanoniczny JSON
// potwierdzenia i prawdziwe podpisy Ed25519 muszą być bajt w bajt takie same w każdym języku.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Hex, zBase64 } from '../src/core/encoding.ts';
import { kanonicznyJson, tekstPotwierdzenia, tekstWyzwania, tekstZadania } from '../src/core/signature.ts';

interface Zadanie { name: string; input: { method: string; target: string; body: string; time: number; nonce: string; deviceId: string }; bodyHash: string; text: string }
interface Wyzwanie { name: string; input: { nonce: string; deviceId: string }; text: string }
interface Potwierdzenie { name: string; input: { deviceId: string; action: string; body: Record<string, unknown>; time: number }; canonicalJson: string; bodyHash: string; text: string }
interface Podpis { name: string; kind: string; publicKey: string; text: string; signature: string }

const wektory = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'contracts', 'fixtures', 'signatures.json'), 'utf8')) as {
  requests: Zadanie[];
  challenges: Wyzwanie[];
  confirmations: Potwierdzenie[];
  signatures: Podpis[];
};

for (const w of wektory.requests) {
  test(`wektor żądania „${w.name}”: skrót ciała i tekst do podpisu`, async () => {
    const skrot = await sha256Hex(w.input.body);
    assert.equal(skrot, w.bodyHash);
    assert.equal(tekstZadania(w.input.method, w.input.target, skrot, w.input.time, w.input.nonce, w.input.deviceId), w.text);
  });
}

for (const w of wektory.challenges) {
  test(`wektor wyzwania WS „${w.name}”`, () => {
    assert.equal(tekstWyzwania(w.input.nonce, w.input.deviceId), w.text);
  });
}

for (const w of wektory.confirmations) {
  test(`wektor potwierdzenia „${w.name}”: kanoniczny JSON, skrót i tekst`, async () => {
    const bez = Object.fromEntries(Object.entries(w.input.body).filter(([klucz]) => klucz !== 'confirmation'));
    const kanon = kanonicznyJson(bez);
    assert.equal(kanon, w.canonicalJson);
    const skrot = await sha256Hex(kanon);
    assert.equal(skrot, w.bodyHash);
    assert.equal(tekstPotwierdzenia(w.input.deviceId, w.input.action, skrot, w.input.time), w.text);
  });
}

for (const p of wektory.signatures) {
  test(`podpis Ed25519 „${p.name}” weryfikuje się WebCrypto, a zmieniony tekst nie`, async () => {
    const klucz = await crypto.subtle.importKey('raw', zBase64(p.publicKey) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    const podpis = zBase64(p.signature) as BufferSource;
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, klucz, podpis, new TextEncoder().encode(p.text)), true);
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, klucz, podpis, new TextEncoder().encode(`${p.text}x`)), false);
  });
}
