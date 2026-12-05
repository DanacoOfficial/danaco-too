// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/session.test.ts
// Responsibility:   Implements session.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_KEY } from '../../src/lib/pending.ts';
import { VOICE_START_KEY, VOICE_CONSENT_KEY } from '../../src/lib/signals.ts';

test('wyloguj usuwa tożsamość, rozmowę i czyści storage.session (oczekujące, sygnały głosu)', async () => {
  const removedLocal: unknown[] = [];
  const removedSession: unknown[] = [];
  const old = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', {
    value: { storage: {
      local: { remove: async (k: unknown) => { removedLocal.push(k); } },
      session: { remove: async (k: unknown) => { removedSession.push(k); } },
    } },
    configurable: true, writable: true,
  });
  try {
    const { logout } = await import('../../src/lib/session.ts'); // magazyn (IndexedDB) nieobecny — usun() jest łapane
    await logout();
    assert.deepEqual(removedLocal, ['too-conversation']);
    assert.equal(removedSession.length, 1);
    assert.deepEqual(removedSession[0], [PENDING_KEY, VOICE_START_KEY, VOICE_CONSENT_KEY]);
  } finally {
    if (old) Object.defineProperty(globalThis, 'chrome', old); else delete (globalThis as Record<string, unknown>)['chrome'];
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
