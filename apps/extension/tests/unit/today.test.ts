// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/today.test.ts
// Responsibility:   Implements today.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dataWords, when, inflection, greeting, deadlinesOfDay, dayRange } from '../../src/lib/today.ts';

const now = new Date(2026, 9, 14, 10, 0, 0); // Test przyjmuje środę, 14 października 2026, godzinę 10:00 czasu lokalnego.
const o = (h: number, m = 0, day = 14) => new Date(2026, 9, day, h, m).toISOString();

test('data słownie i powitanie po polsku', () => {
  assert.equal(dataWords(now), 'środa, 14 października 2026');
  assert.equal(greeting(now), 'Dzień dobry');
  assert.equal(greeting(new Date(2026, 9, 14, 20)), 'Dobry wieczór');
});

test('zakres doby: od północy lokalnej do następnej północy lokalnej (dzień kalendarzowy, nie +24 h)', () => {
  const z = dayRange(now);
  assert.equal(new Date(z.start).getHours(), 0);
  assert.equal(new Date(z.end).getHours(), 0, 'koniec też o północy lokalnej');
  assert.equal(new Date(z.end).getDate(), new Date(z.start).getDate() + 1, 'koniec to następny dzień kalendarzowy');
});

test('zakres doby w dobie zmiany czasu (DST) trzyma się północy lokalnej, nie stałych 24 h', () => {
  // W strefie Europe/Warsaw doba 2026-03-29 (wiosenna zmiana czasu) ma 23 h: stałe +86 400 000 ms wypadłyby o 01:00,
  // nie o północy. Uruchamiamy w podprocesie z ustawioną strefą, bo TZ jest czytane przy starcie procesu.
  const script = `import { dayRange } from '${new URL('../../src/lib/today.ts', import.meta.url).pathname}';
    const z = dayRange(new Date(2026, 2, 29, 12));
    const span = new Date(z.end).getTime() - new Date(z.start).getTime();
    process.stdout.write(JSON.stringify({ span, startH: new Date(z.start).getHours(), endH: new Date(z.end).getHours(), endD: new Date(z.end).getDate() }));`;
  const result = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script],
    { env: { ...process.env, TZ: 'Europe/Warsaw' }, encoding: 'utf8' });
  const r = JSON.parse(result) as { span: number; startH: number; endH: number; endD: number };
  assert.equal(r.span, 23 * 3_600_000, 'doba DST ma 23 godziny');
  assert.equal(r.startH, 0);
  assert.equal(r.endH, 0, 'koniec o północy lokalnej mimo DST');
  assert.equal(r.endD, 30);
});

test('terminy dnia: tylko dzisiejsze i trwające, bez powtórzeń, całodniowe na górze', () => {
  const list = deadlinesOfDay([
    [{ uid: 'a', start: o(11), end: o(12), summary: 'Rozprawa' }],
    [{ uid: 'a', start: o(11), end: o(12), summary: 'Rozprawa' }, { uid: 'b', start: o(9, 0, 15), summary: 'Jutro' }],
    [{ uid: 'c', start: o(0), end: o(0, 0, 15), summary: 'Urlop', allDay: true }, { uid: 'd', start: o(9, 30), end: o(10, 30), summary: 'Spotkanie' }],
  ], now);
  assert.deepEqual(list.map((t) => t.uid), ['c', 'd', 'a']);
});

test('kiedy: trwa, za N min, minęło', () => {
  assert.equal(when({ start: o(9, 30), end: o(10, 30), summary: '' }, now), 'trwa');
  assert.equal(when({ start: o(10, 49), end: o(11), summary: '' }, now), 'za 49 min');
  assert.equal(when({ start: o(8), end: o(9), summary: '' }, now), 'minęło');
});

test('odmiana liczebników', () => {
  assert.equal(inflection(1, 'decision', 'decisions', 'decisions'), 'decision');
  assert.equal(inflection(3, 'decision', 'decisions', 'decisions'), 'decisions');
  assert.equal(inflection(12, 'decision', 'decisions', 'decisions'), 'decisions');
  assert.equal(inflection(22, 'decision', 'decisions', 'decisions'), 'decisions');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
