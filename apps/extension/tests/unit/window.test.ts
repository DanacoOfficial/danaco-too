// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/window.test.ts
// Responsibility:   Implements window.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SIZE, isDetachedWindow, windowParams, validPosition } from '../../src/lib/window.ts';

test('położenie okna: poprawny zapis, przycięcie rozmiaru, odrzucenie śmieci', () => {
  assert.deepEqual(validPosition({ left: 1930.4, top: 10, width: 400, height: 900 }), { left: 1930, top: 10, width: 400, height: 900 });
  assert.deepEqual(validPosition({ left: -1900, top: 0, width: 100, height: 100 }), { left: -1900, top: 0, width: 320, height: 420 });
  assert.equal(validPosition(null), null);
  assert.equal(validPosition({ left: '1', top: 0, width: 400, height: 400 }), null);
  assert.equal(validPosition({ left: 99_999, top: 0, width: 400, height: 400 }), null);
});

test('parametry chrome.windows.create: okno typu popup, zapamiętane położenie albo rozmiar domyślny', () => {
  const address = 'chrome-extension://x/panel.html?window=1';
  assert.deepEqual(windowParams(address, { left: 2000, top: 50, width: 450, height: 800 }), { url: address, type: 'popup', focused: true, left: 2000, top: 50, width: 450, height: 800 });
  assert.deepEqual(windowParams(address, undefined), { url: address, type: 'popup', focused: true, ...DEFAULT_SIZE });
  assert.equal(isDetachedWindow(address), true);
  assert.equal(isDetachedWindow('chrome-extension://x/panel.html'), false);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
