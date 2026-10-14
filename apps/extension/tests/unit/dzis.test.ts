import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataSlownie, kiedy, odmiana, powitanie, terminyDnia, zakresDoby } from '../../src/lib/dzis.ts';

const teraz = new Date(2026, 9, 14, 10, 0, 0); // środa, 14 października 2026, 10:00 czasu lokalnego
const o = (h: number, m = 0, dzien = 14) => new Date(2026, 9, dzien, h, m).toISOString();

test('data słownie i powitanie po polsku', () => {
  assert.equal(dataSlownie(teraz), 'środa, 14 października 2026');
  assert.equal(powitanie(teraz), 'Dzień dobry');
  assert.equal(powitanie(new Date(2026, 9, 14, 20)), 'Dobry wieczór');
});

test('zakres doby obejmuje 24 h od północy', () => {
  const z = zakresDoby(teraz);
  assert.equal(new Date(z.do).getTime() - new Date(z.od).getTime(), 86_400_000);
  assert.equal(new Date(z.od).getHours(), 0);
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
