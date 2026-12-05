// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/capture.test.ts
// Responsibility:   Implements capture.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTab, ReadError } from '../../src/lib/capture.ts';

function zChrome(executeScript: (options: unknown) => Promise<unknown[]>): () => void {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', { value: { scripting: { executeScript } }, configurable: true, writable: true });
  return () => { if (old) Object.defineProperty(globalThis, 'chrome', old); else delete (globalThis as Record<string, unknown>)['chrome']; };
}

const tab = { id: 1, url: 'https://przyklad.pl/a' } as chrome.tabs.Tab;

test('zaznaczenie z menu kontekstowego gdy strona (iframe/pole) nie zwraca zaznaczenia', async () => {
  // odczyt dokumentu głównego nie widzi zaznaczenia w iframe ani w input/textarea — wraca pusty
  const restore = zChrome(async () => [{ result: { title: 'Strona', address: 'https://przyklad.pl/a', selection: '', content: 'cała strona' } }]);
  try {
    const k = await readTab(tab, { selection: 'zaznaczony fragment w polu', address: 'https://przyklad.pl/a' });
    assert.equal(k.selection, 'zaznaczony fragment w polu', 'zaznaczenie z menu uzupełnione');
    assert.equal(k.content, 'cała strona');
  } finally {
    restore();
  }
});

test('gdy strona sama zwraca zaznaczenie, zapas z menu go nie nadpisuje', async () => {
  const restore = zChrome(async () => [{ result: { title: '', address: 'https://przyklad.pl/a', selection: 'ze strony', content: '' } }]);
  try {
    const k = await readTab(tab, { selection: 'z menu' });
    assert.equal(k.selection, 'ze strony');
  } finally {
    restore();
  }
});

test('błąd wstrzyknięcia skryptu — fallback do zapasu z menu', async () => {
  const restore = zChrome(async () => { throw new Error('brak dostępu do karty'); });
  try {
    const k = await readTab(tab, { selection: 'z menu', address: 'https://przyklad.pl/a' });
    assert.equal(k.selection, 'z menu');
  } finally {
    restore();
  }
});

test('strona wewnętrzna przeglądarki jest odrzucana', async () => {
  const restore = zChrome(async () => [{ result: {} }]);
  try {
    await assert.rejects(readTab({ id: 2, url: 'chrome://settings' } as chrome.tabs.Tab), ReadError);
  } finally {
    restore();
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
