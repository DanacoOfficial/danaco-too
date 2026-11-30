// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KLUCZ_OCZEKUJACYCH, odbierzOczekujace, type Oczekujace } from '../../src/lib/oczekujace.ts';

/** Atrapa chrome.storage.session na jednym kluczu. */
function zMagazynem(poczatek?: Oczekujace): { przywroc: () => void; zawartosc: () => Oczekujace | undefined } {
  let wartosc = poczatek;
  const stare = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', {
    value: { storage: { session: {
      get: async (k: string) => (k === KLUCZ_OCZEKUJACYCH ? { [KLUCZ_OCZEKUJACYCH]: wartosc } : {}),
      remove: async () => { wartosc = undefined; },
    } } },
    configurable: true, writable: true,
  });
  return { przywroc: () => { if (stare) Object.defineProperty(globalThis, 'chrome', stare); else delete (globalThis as Record<string, unknown>)['chrome']; }, zawartosc: () => wartosc };
}

function zlecenie(windowId?: number): Oczekujace {
  return { id: 'z1', zrodlo: 'menu', kontekst: null, blad: 'brak', windowId, utworzono: Date.now() };
}

test('panel odbiera zlecenie swojego okna', async () => {
  const m = zMagazynem(zlecenie(5));
  try {
    const z = await odbierzOczekujace(5);
    assert.equal(z?.id, 'z1');
    assert.equal(m.zawartosc(), undefined, 'skonsumowane (usunięte)');
  } finally {
    m.przywroc();
  }
});

test('zlecenie z innego okna zostaje nietknięte dla panelu tamtego okna', async () => {
  const m = zMagazynem(zlecenie(5));
  try {
    const z = await odbierzOczekujace(9);
    assert.equal(z, null);
    assert.equal(m.zawartosc()?.id, 'z1', 'nie usunięte — zabierze je panel okna 5');
  } finally {
    m.przywroc();
  }
});

test('zlecenie bez windowId (zgodność wstecz) pasuje do każdego okna', async () => {
  const m = zMagazynem(zlecenie(undefined));
  try {
    assert.equal((await odbierzOczekujace(9))?.id, 'z1');
  } finally {
    m.przywroc();
  }
});

test('starsze niż 5 minut jest pomijane (ale konsumowane)', async () => {
  const stare = zlecenie(5);
  stare.utworzono = Date.now() - 6 * 60_000;
  const m = zMagazynem(stare);
  try {
    assert.equal(await odbierzOczekujace(5), null);
    assert.equal(m.zawartosc(), undefined);
  } finally {
    m.przywroc();
  }
});
