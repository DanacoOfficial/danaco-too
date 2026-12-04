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

interface Zadanie { nazwa: string; wejscie: { metoda: string; cel: string; cialo: string; czas: number; nonce: string; deviceId: string }; skrotCiala: string; tekst: string }
interface Wyzwanie { nazwa: string; wejscie: { nonce: string; deviceId: string }; tekst: string }
interface Potwierdzenie { nazwa: string; wejscie: { deviceId: string; akcja: string; cialo: Record<string, unknown>; czas: number }; kanonicznyJson: string; skrotCiala: string; tekst: string }
interface Podpis { nazwa: string; rodzaj: string; kluczPubliczny: string; tekst: string; podpis: string }

const wektory = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'contracts', 'fixtures', 'signatures.json'), 'utf8')) as {
  zadania: Zadanie[];
  wyzwania: Wyzwanie[];
  potwierdzenia: Potwierdzenie[];
  podpisy: Podpis[];
};

for (const w of wektory.zadania) {
  test(`wektor żądania „${w.nazwa}”: skrót ciała i tekst do podpisu`, async () => {
    const skrot = await sha256Hex(w.wejscie.cialo);
    assert.equal(skrot, w.skrotCiala);
    assert.equal(tekstZadania(w.wejscie.metoda, w.wejscie.cel, skrot, w.wejscie.czas, w.wejscie.nonce, w.wejscie.deviceId), w.tekst);
  });
}

for (const w of wektory.wyzwania) {
  test(`wektor wyzwania WS „${w.nazwa}”`, () => {
    assert.equal(tekstWyzwania(w.wejscie.nonce, w.wejscie.deviceId), w.tekst);
  });
}

for (const w of wektory.potwierdzenia) {
  test(`wektor potwierdzenia „${w.nazwa}”: kanoniczny JSON, skrót i tekst`, async () => {
    const bez = Object.fromEntries(Object.entries(w.wejscie.cialo).filter(([klucz]) => klucz !== 'confirmation'));
    const kanon = kanonicznyJson(bez);
    assert.equal(kanon, w.kanonicznyJson);
    const skrot = await sha256Hex(kanon);
    assert.equal(skrot, w.skrotCiala);
    assert.equal(tekstPotwierdzenia(w.wejscie.deviceId, w.wejscie.akcja, skrot, w.wejscie.czas), w.tekst);
  });
}

for (const p of wektory.podpisy) {
  test(`podpis Ed25519 „${p.nazwa}” weryfikuje się WebCrypto, a zmieniony tekst nie`, async () => {
    const klucz = await crypto.subtle.importKey('raw', zBase64(p.kluczPubliczny) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    const podpis = zBase64(p.podpis) as BufferSource;
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, klucz, podpis, new TextEncoder().encode(p.tekst)), true);
    assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, klucz, podpis, new TextEncoder().encode(`${p.tekst}x`)), false);
  });
}
