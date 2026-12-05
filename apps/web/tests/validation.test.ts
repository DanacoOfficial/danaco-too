// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/validation.test.ts
// Responsibility:   Implements validation.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Walidacja pól (reguły i komunikaty z TEKST.walidacja) oraz zasady ruchu (ograniczenie ruchu, tokeny czasu).
import test from 'node:test';
import assert from 'node:assert/strict';
import { t, TEXT } from '../src/text/pl.ts';
import {
  aliasSsh, cleanPairingCode, length, password, host, privateKey, pairingCode, numberFromRange, accountName, port, check, required,
} from '../src/ui/validation.ts';
import { DURATION, EASING, appearance, reducedMotion, signalError, screenEntry } from '../src/ui/motion.ts';
import { rulesAccess } from '../src/ui/screen-access-vault.ts';

const W = TEXT.validation;

test('wymagane: puste pole i same spacje mają osobne komunikaty', () => {
  assert.equal(required(''), W.required);
  assert.equal(required('   '), W.onlySpaces);
  assert.equal(required('a'), null);
});

test('długość: poprawne formy liczebnika (2 znaki, 5 znaków, 22 znaki)', () => {
  assert.match(length(2, 60)('a') ?? '', /co najmniej 2 znaki\./);
  assert.match(length(5, 60)('ab') ?? '', /co najmniej 5 znaków\./);
  assert.match(length(1, 22)('x'.repeat(30)) ?? '', /najwyżej 22 znaki \(teraz: 30\)/);
  assert.equal(length(2, 60)(''), null, 'puste pole ocenia reguła „wymagane”');
});

test('kod parowania: 10 znaków po usunięciu myślników i spacji, wielkość liter bez znaczenia', () => {
  assert.equal(cleanPairingCode('k7m2-qx 9pd4'), 'K7M2QX9PD4');
  assert.equal(pairingCode('K7M2-QX9PD4'), null);
  assert.equal(pairingCode('K7M2'), W.pairingCode);
  assert.equal(pairingCode('K7M2-QX9PD!'), W.pairingCodeChars);
  assert.equal(check('', [required, pairingCode]), W.required);
});

test('host, port, konto, alias, klucz i hasło', () => {
  for (const ok of ['serwer.example.pl', 'computer', '192.168.1.10', 'fe80::1']) assert.equal(host(ok), null, ok);
  for (const invalid of ['serwer_.pl', '-zly.pl', '1.2.3', 'a b']) assert.equal(host(invalid), W.host, invalid);
  assert.equal(port('22'), null);
  assert.equal(port('0'), W.port);
  assert.equal(port('70000'), W.port);
  assert.equal(port('2a'), W.port);
  assert.equal(numberFromRange(1, 5)('9'), t(W.range, { min: 1, max: 5 }));
  assert.equal(accountName('jan.kowalski@danaco'), null);
  assert.equal(accountName('jan kowalski'), W.accountName);
  assert.equal(aliasSsh('danaco-nexus'), null);
  assert.equal(aliasSsh('danaco nexus'), W.aliasSsh);
  assert.equal(privateKey('-----BEG' + 'IN OPENSSH PRIV' + 'ATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----'), null);
  assert.equal(privateKey('ssh-ed25519 AAAA'), W.privateKey);
  assert.match(password(8)('abc') ?? '', /co najmniej 8 znaków/);
});

test('reguły formularza dostępu zależą od rodzaju', () => {
  assert.deepEqual(Object.keys(rulesAccess('computer_tunnel')).sort(), ['f-host', 'f-key', 'f-name', 'f-password', 'f-port', 'f-user']);
  assert.deepEqual(Object.keys(rulesAccess('server_sudo')).sort(), ['f-alias', 'f-password']);
});

test('komunikaty walidacji: polskie zdania zakończone kropką, bez nazw technicznych', () => {
  for (const [key, value] of Object.entries(W)) {
    if (typeof value !== 'string' || key === 'counter') continue;
    assert.match(value, /[.]$/, `${key}: brak kropki`);
    assert.doesNotMatch(value, /regex|null|undefined|input/i, `${key}: słowo techniczne`);
  }
});

test('ruch: tokeny czasu (90/140/240/360 ms), sprężyna osobno', () => {
  assert.deepEqual(DURATION, { immediately: 90, short: 140, plain: 240, long: 360 });
  assert.match(EASING.spring, /1\.4/);
});

test('ruch ograniczony: preferencja systemu wyłącza animacje (bez wywołania animate)', () => {
  const g = globalThis as Record<string, unknown>;
  const previous = g['matchMedia'];
  let calls = 0;
  const el = { animate: () => { calls += 1; return {}; } } as unknown as Element;
  try {
    g['matchMedia'] = (query: string) => ({ matches: query.includes('reduce') });
    assert.equal(reducedMotion(), true);
    assert.equal(screenEntry(el), null);
    assert.equal(appearance(el), null);
    assert.equal(signalError(el), null);
    assert.equal(calls, 0);
    g['matchMedia'] = () => ({ matches: false });
    assert.equal(reducedMotion(), false);
    screenEntry(el);
    assert.equal(calls, 1);
  } finally {
    g['matchMedia'] = previous;
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
