// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KLUCZ_OCZEKUJACYCH } from '../../src/lib/oczekujace.ts';
import { KLUCZ_STARTU_GLOSU, KLUCZ_ZGODY_GLOSU } from '../../src/lib/sygnaly.ts';

test('wyloguj usuwa tożsamość, rozmowę i czyści storage.session (oczekujące, sygnały głosu)', async () => {
  const usunieteLocal: unknown[] = [];
  const usunieteSession: unknown[] = [];
  const stare = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', {
    value: { storage: {
      local: { remove: async (k: unknown) => { usunieteLocal.push(k); } },
      session: { remove: async (k: unknown) => { usunieteSession.push(k); } },
    } },
    configurable: true, writable: true,
  });
  try {
    const { wyloguj } = await import('../../src/lib/sesja.ts'); // magazyn (IndexedDB) nieobecny — usun() jest łapane
    await wyloguj();
    assert.deepEqual(usunieteLocal, ['too-rozmowa']);
    assert.equal(usunieteSession.length, 1);
    assert.deepEqual(usunieteSession[0], [KLUCZ_OCZEKUJACYCH, KLUCZ_STARTU_GLOSU, KLUCZ_ZGODY_GLOSU]);
  } finally {
    if (stare) Object.defineProperty(globalThis, 'chrome', stare); else delete (globalThis as Record<string, unknown>)['chrome'];
  }
});
