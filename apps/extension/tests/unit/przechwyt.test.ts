// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { odczytajKarte, BladOdczytu } from '../../src/lib/przechwyt.ts';

function zChrome(executeScript: (opcje: unknown) => Promise<unknown[]>): () => void {
  const stare = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', { value: { scripting: { executeScript } }, configurable: true, writable: true });
  return () => { if (stare) Object.defineProperty(globalThis, 'chrome', stare); else delete (globalThis as Record<string, unknown>)['chrome']; };
}

const karta = { id: 1, url: 'https://przyklad.pl/a' } as chrome.tabs.Tab;

test('zaznaczenie z menu kontekstowego gdy strona (iframe/pole) nie zwraca zaznaczenia', async () => {
  // odczyt dokumentu głównego nie widzi zaznaczenia w iframe ani w input/textarea — wraca pusty
  const przywroc = zChrome(async () => [{ result: { tytul: 'Strona', adres: 'https://przyklad.pl/a', zaznaczenie: '', tresc: 'cała strona' } }]);
  try {
    const k = await odczytajKarte(karta, { zaznaczenie: 'zaznaczony fragment w polu', adres: 'https://przyklad.pl/a' });
    assert.equal(k.zaznaczenie, 'zaznaczony fragment w polu', 'zaznaczenie z menu uzupełnione');
    assert.equal(k.tresc, 'cała strona');
  } finally {
    przywroc();
  }
});

test('gdy strona sama zwraca zaznaczenie, zapas z menu go nie nadpisuje', async () => {
  const przywroc = zChrome(async () => [{ result: { tytul: '', adres: 'https://przyklad.pl/a', zaznaczenie: 'ze strony', tresc: '' } }]);
  try {
    const k = await odczytajKarte(karta, { zaznaczenie: 'z menu' });
    assert.equal(k.zaznaczenie, 'ze strony');
  } finally {
    przywroc();
  }
});

test('błąd wstrzyknięcia skryptu — fallback do zapasu z menu', async () => {
  const przywroc = zChrome(async () => { throw new Error('brak dostępu do karty'); });
  try {
    const k = await odczytajKarte(karta, { zaznaczenie: 'z menu', adres: 'https://przyklad.pl/a' });
    assert.equal(k.zaznaczenie, 'z menu');
  } finally {
    przywroc();
  }
});

test('strona wewnętrzna przeglądarki jest odrzucana', async () => {
  const przywroc = zChrome(async () => [{ result: {} }]);
  try {
    await assert.rejects(odczytajKarte({ id: 2, url: 'chrome://settings' } as chrome.tabs.Tab), BladOdczytu);
  } finally {
    przywroc();
  }
});
