// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/storage.test.ts
// Responsibility:   Tests the conversion of the version 0.1.4 identity record.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Zapis tożsamości wersji 0.1.4 (pola polskie) po migracji bazy zachowuje parę kluczy i identyfikator urządzenia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { identityFromLegacy } from '../src/core/storage.ts';
import { migrateLegacyPreferences } from '../src/ui/theme.ts';

const privateKey = { type: 'private' } as unknown as CryptoKey;
const publicKey = { type: 'public' } as unknown as CryptoKey;

test('zapis wersji 0.1.4 przechodzi na bieżące pola bez utraty kluczy', () => {
  const legacy = {
    klucze: { prywatny: privateKey, publiczny: publicKey },
    kluczPubliczny: 'AAAA',
    deviceId: 'dev-1',
    nazwa: 'Przeglądarka',
    poziom: 'full',
    utworzono: '2026-10-01T10:00:00Z',
  };
  assert.deepEqual(identityFromLegacy(legacy), {
    keys: { privateKey, publicKey },
    publicKey: 'AAAA',
    deviceId: 'dev-1',
    name: 'Przeglądarka',
    level: 'full',
    createdAt: '2026-10-01T10:00:00Z',
  });
});

test('zapis w bieżącym kształcie pozostaje bez zmian', () => {
  const current = { keys: { privateKey, publicKey }, publicKey: 'BBBB', createdAt: '2026-12-01T00:00:00Z' };
  assert.deepEqual(identityFromLegacy(current), { ...current, deviceId: undefined, name: undefined, level: undefined });
});

test('zapis bez pary kluczy nie jest przenoszony', () => {
  assert.equal(identityFromLegacy(undefined), null);
  assert.equal(identityFromLegacy({ kluczPubliczny: 'AAAA' }), null);
  assert.equal(identityFromLegacy({ klucze: { prywatny: privateKey }, kluczPubliczny: 'AAAA' }), null);
});

test('preferencje wersji 0.1.4 przechodzą pod bieżące klucze, bieżąca wartość ma pierwszeństwo', () => {
  const data = new Map<string, string>([['too-motyw', 'light'], ['too-tekst', '115'], ['too-ruch', '1'], ['too-rozmowa', 'r-1'], ['too-conversation', 'r-2']]);
  migrateLegacyPreferences({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  });
  assert.deepEqual(Object.fromEntries(data), { 'too-theme': 'light', 'too-text': '115', 'too-motion': '1', 'too-conversation': 'r-2' });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
