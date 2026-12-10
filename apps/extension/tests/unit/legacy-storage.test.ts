// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/legacy-storage.test.ts
// Responsibility:   Tests the transfer of version 0.1.4 chrome.storage.local keys.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Aktualizacja z wersji 0.1.4 zachowuje motyw i ostatnią rozmowę zapisane pod polskimi kluczami.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateLegacyStorage } from '../../src/lib/browser.ts';

function area(initial: Record<string, unknown>) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => data.has(k)).map((k) => [k, data.get(k)])),
    set: async (items: Record<string, unknown>) => { for (const [k, v] of Object.entries(items)) data.set(k, v); },
    remove: async (keys: string[]) => { for (const k of keys) data.delete(k); },
  };
}

test('klucze wersji 0.1.4 przechodzą pod bieżące nazwy, bieżąca wartość ma pierwszeństwo', async () => {
  const a = area({ 'too-motyw': 'light', 'too-rozmowa': 'r-1', 'too-conversation': 'r-2' });
  await migrateLegacyStorage(a as never);
  assert.deepEqual(Object.fromEntries(a.data), { 'too-theme': 'light', 'too-conversation': 'r-2' });
});

test('magazyn bez starych kluczy pozostaje bez zmian', async () => {
  const a = area({ 'too-theme': 'dark' });
  await migrateLegacyStorage(a as never);
  assert.deepEqual(Object.fromEntries(a.data), { 'too-theme': 'dark' });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
