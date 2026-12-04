// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Potwierdzenie działania krytycznego (docs/architecture/credential-vault.md, rozdział „Potwierdzenie krytyczne (dodanie)”): kanoniczny JSON zgodny z rdzeniem (wektor z Pythona), podpis weryfikowalny kluczem publicznym.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generujPare } from '../src/core/signature.ts';
import { kanonicznyJson, tekstPotwierdzenia, zlozPotwierdzenie } from '../src/core/signature.ts';
import { sha256Hex, zBase64 } from '../src/core/encoding.ts';

// Wektor złotego wzorca policzony w Pythonie tak jak w rdzeniu (auth.skrot_ciala_potwierdzenia):
// json.dumps(bez_confirmation, sort_keys=True, ensure_ascii=False, separators=(",", ":")) → SHA-256 (hex).
const CIALO = {
  kind: 'computer_tunnel', name: 'Komputer biurowy',
  secret: { host: '192.168.1.5', user: 'zażółć', port: 22, privateKey: '-----BEGIN-----\nżółw "x"\n-----END-----', extra: null, flag: true, lista: [3, 1, { b: 2, a: 1 }] },
};
const KANON = '{"kind":"computer_tunnel","name":"Komputer biurowy","secret":{"extra":null,"flag":true,"host":"192.168.1.5","lista":[3,1,{"a":1,"b":2}],"port":22,"privateKey":"-----BEGIN-----\\nżółw \\"x\\"\\n-----END-----","user":"zażółć"}}';
const SKROT = 'a1b7da3e107ac43667480834bdd1767ffb797b39425e34fbea3d83ad806779a0';

test('kanoniczny JSON ma klucze posortowane, bez spacji i bez ucieczki znaków spoza ASCII (jak rdzeń)', async () => {
  assert.equal(kanonicznyJson(CIALO), KANON);
  assert.equal(await sha256Hex(kanonicznyJson(CIALO)), SKROT);
});

test('pole confirmation jest wyłączone ze skrótu, a niezdefiniowane pola są pomijane', () => {
  assert.equal(kanonicznyJson({ b: 1, a: undefined, c: [undefined] }), '{"b":1,"c":[null]}');
});

test('tekst potwierdzenia: prefiks, deviceId, działanie, skrót i czas rozdzielone znakami nowego wiersza', () => {
  assert.equal(tekstPotwierdzenia('dev-1', 'access.add', SKROT, 1700000000), `DANACO-TOO-CONFIRM-V1\ndev-1\naccess.add\n${SKROT}\n1700000000`);
});

test('złożone potwierdzenie ma podpis Ed25519 weryfikowalny kluczem publicznym urządzenia', async () => {
  const para = await generujPare();
  const p = await zlozPotwierdzenie(para.prywatny, 'dev-1', 'access.add', CIALO, 'device_password', 1700000000);
  assert.equal(p.method, 'device_password');
  assert.equal(p.signedAt, 1700000000);
  const tekst = new TextEncoder().encode(tekstPotwierdzenia('dev-1', 'access.add', SKROT, 1700000000));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, zBase64(p.signature) as BufferSource, tekst), true);
});

test('potwierdzenie wiąże treść: zmiana ciała daje inny skrót i podpis nie przechodzi dla starego tekstu', async () => {
  const para = await generujPare();
  const p = await zlozPotwierdzenie(para.prywatny, 'dev-1', 'access.add', CIALO, 'biometric', 1700000000);
  const inneCialo = { ...CIALO, name: 'Inny komputer' };
  const tekstInny = new TextEncoder().encode(tekstPotwierdzenia('dev-1', 'access.add', await sha256Hex(kanonicznyJson(inneCialo)), 1700000000));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, zBase64(p.signature) as BufferSource, tekstInny), false);
});
