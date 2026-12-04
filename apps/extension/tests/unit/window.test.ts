// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMYSLNY_ROZMIAR, jestOknemOdlaczonym, parametryOkna, poprawnePolozenie } from '../../src/lib/window.ts';

test('położenie okna: poprawny zapis, przycięcie rozmiaru, odrzucenie śmieci', () => {
  assert.deepEqual(poprawnePolozenie({ left: 1930.4, top: 10, width: 400, height: 900 }), { left: 1930, top: 10, width: 400, height: 900 });
  assert.deepEqual(poprawnePolozenie({ left: -1900, top: 0, width: 100, height: 100 }), { left: -1900, top: 0, width: 320, height: 420 });
  assert.equal(poprawnePolozenie(null), null);
  assert.equal(poprawnePolozenie({ left: '1', top: 0, width: 400, height: 400 }), null);
  assert.equal(poprawnePolozenie({ left: 99_999, top: 0, width: 400, height: 400 }), null);
});

test('parametry chrome.windows.create: okno typu popup, zapamiętane położenie albo rozmiar domyślny', () => {
  const adres = 'chrome-extension://x/panel.html?okno=1';
  assert.deepEqual(parametryOkna(adres, { left: 2000, top: 50, width: 450, height: 800 }), { url: adres, type: 'popup', focused: true, left: 2000, top: 50, width: 450, height: 800 });
  assert.deepEqual(parametryOkna(adres, undefined), { url: adres, type: 'popup', focused: true, ...DOMYSLNY_ROZMIAR });
  assert.equal(jestOknemOdlaczonym(adres), true);
  assert.equal(jestOknemOdlaczonym('chrome-extension://x/panel.html'), false);
});
