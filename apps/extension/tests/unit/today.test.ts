// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dataSlownie, kiedy, odmiana, powitanie, terminyDnia, zakresDoby } from '../../src/lib/today.ts';

const teraz = new Date(2026, 9, 14, 10, 0, 0); // środa, 14 października 2026, 10:00 czasu lokalnego
const o = (h: number, m = 0, dzien = 14) => new Date(2026, 9, dzien, h, m).toISOString();

test('data słownie i powitanie po polsku', () => {
  assert.equal(dataSlownie(teraz), 'środa, 14 października 2026');
  assert.equal(powitanie(teraz), 'Dzień dobry');
  assert.equal(powitanie(new Date(2026, 9, 14, 20)), 'Dobry wieczór');
});

test('zakres doby: od północy lokalnej do następnej północy lokalnej (dzień kalendarzowy, nie +24 h)', () => {
  const z = zakresDoby(teraz);
  assert.equal(new Date(z.od).getHours(), 0);
  assert.equal(new Date(z.do).getHours(), 0, 'koniec też o północy lokalnej');
  assert.equal(new Date(z.do).getDate(), new Date(z.od).getDate() + 1, 'koniec to następny dzień kalendarzowy');
});

test('zakres doby w dobie zmiany czasu (DST) trzyma się północy lokalnej, nie stałych 24 h', () => {
  // W strefie Europe/Warsaw doba 2026-03-29 (wiosenna zmiana czasu) ma 23 h: stałe +86 400 000 ms wypadłyby o 01:00,
  // nie o północy. Uruchamiamy w podprocesie z ustawioną strefą, bo TZ jest czytane przy starcie procesu.
  const skrypt = `import { zakresDoby } from '${new URL('../../src/lib/today.ts', import.meta.url).pathname}';
    const z = zakresDoby(new Date(2026, 2, 29, 12));
    const span = new Date(z.do).getTime() - new Date(z.od).getTime();
    process.stdout.write(JSON.stringify({ span, odH: new Date(z.od).getHours(), doH: new Date(z.do).getHours(), doD: new Date(z.do).getDate() }));`;
  const wynik = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', skrypt],
    { env: { ...process.env, TZ: 'Europe/Warsaw' }, encoding: 'utf8' });
  const r = JSON.parse(wynik) as { span: number; odH: number; doH: number; doD: number };
  assert.equal(r.span, 23 * 3_600_000, 'doba DST ma 23 godziny');
  assert.equal(r.odH, 0);
  assert.equal(r.doH, 0, 'koniec o północy lokalnej mimo DST');
  assert.equal(r.doD, 30);
});

test('terminy dnia: tylko dzisiejsze i trwające, bez powtórzeń, całodniowe na górze', () => {
  const lista = terminyDnia([
    [{ uid: 'a', start: o(11), end: o(12), summary: 'Rozprawa' }],
    [{ uid: 'a', start: o(11), end: o(12), summary: 'Rozprawa' }, { uid: 'b', start: o(9, 0, 15), summary: 'Jutro' }],
    [{ uid: 'c', start: o(0), end: o(0, 0, 15), summary: 'Urlop', allDay: true }, { uid: 'd', start: o(9, 30), end: o(10, 30), summary: 'Spotkanie' }],
  ], teraz);
  assert.deepEqual(lista.map((t) => t.uid), ['c', 'd', 'a']);
});

test('kiedy: trwa, za N min, minęło', () => {
  assert.equal(kiedy({ start: o(9, 30), end: o(10, 30), summary: '' }, teraz), 'trwa');
  assert.equal(kiedy({ start: o(10, 49), end: o(11), summary: '' }, teraz), 'za 49 min');
  assert.equal(kiedy({ start: o(8), end: o(9), summary: '' }, teraz), 'minęło');
});

test('odmiana liczebników', () => {
  assert.equal(odmiana(1, 'decyzja', 'decyzje', 'decyzji'), 'decyzja');
  assert.equal(odmiana(3, 'decyzja', 'decyzje', 'decyzji'), 'decyzje');
  assert.equal(odmiana(12, 'decyzja', 'decyzje', 'decyzji'), 'decyzji');
  assert.equal(odmiana(22, 'decyzja', 'decyzje', 'decyzji'), 'decyzje');
});
