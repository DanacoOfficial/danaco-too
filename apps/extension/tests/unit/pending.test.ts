// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/pending.test.ts
// Responsibility:   Implements pending.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_KEY, takePending, type Pending } from '../../src/lib/pending.ts';

/** Funkcja tworzy atrapę chrome.storage.session na jednym kluczu. */
function withStore(start?: Pending): { restore: () => void; content: () => Pending | undefined } {
  let value = start;
  const old = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', {
    value: { storage: { session: {
      get: async (k: string) => (k === PENDING_KEY ? { [PENDING_KEY]: value } : {}),
      remove: async () => { value = undefined; },
    } } },
    configurable: true, writable: true,
  });
  return { restore: () => { if (old) Object.defineProperty(globalThis, 'chrome', old); else delete (globalThis as Record<string, unknown>)['chrome']; }, content: () => value };
}

function order(windowId?: number): Pending {
  return { id: 'z1', source: 'menu', context: null, error: 'none', windowId, createdAt: Date.now() };
}

test('panel odbiera zlecenie swojego okna', async () => {
  const m = withStore(order(5));
  try {
    const z = await takePending(5);
    assert.equal(z?.id, 'z1');
    assert.equal(m.content(), undefined, 'skonsumowane (usunięte)');
  } finally {
    m.restore();
  }
});

test('zlecenie z innego okna zostaje nietknięte dla panelu tamtego okna', async () => {
  const m = withStore(order(5));
  try {
    const z = await takePending(9);
    assert.equal(z, null);
    assert.equal(m.content()?.id, 'z1', 'nie usunięte — zabierze je panel okna 5');
  } finally {
    m.restore();
  }
});

test('zlecenie bez windowId (zgodność wstecz) pasuje do każdego okna', async () => {
  const m = withStore(order(undefined));
  try {
    assert.equal((await takePending(9))?.id, 'z1');
  } finally {
    m.restore();
  }
});

test('starsze niż 5 minut jest pomijane (ale konsumowane)', async () => {
  const old = order(5);
  old.createdAt = Date.now() - 6 * 60_000;
  const m = withStore(old);
  try {
    assert.equal(await takePending(5), null);
    assert.equal(m.content(), undefined);
  } finally {
    m.restore();
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
