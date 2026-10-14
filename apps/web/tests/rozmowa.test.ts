import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dodajWiadomoscUzytkownika, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zHistorii, zakonczOdpowiedz, zastosujFragment,
  type StanRozmowy,
} from '../src/core/rozmowa.ts';

const baza: StanRozmowy = { ...pustaRozmowa, rozmowaId: 'r1' };

test('fragmenty odpowiedzi składają się w jeden dymek i kończą się statusem', () => {
  let s = dodajWiadomoscUzytkownika(baza, 'u1', 'Cześć', '10:00');
  s = oznaczWyslana(s, 'u1', true);
  s = zastosujFragment(s, 'r1', 0, 'Dzień ', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'dobry', '10:00');
  assert.equal(s.dymki.length, 2);
  assert.equal(s.dymki[1]!.tekst, 'Dzień dobry');
  assert.equal(s.dymki[1]!.stan, 'strumien');
  s = zakonczOdpowiedz(s, 'r1', 'complete', '10:01');
  assert.equal(s.dymki[1]!.stan, 'complete');
});

test('duplikat fragmentu (ponowna dostawa po wznowieniu) jest pomijany', () => {
  let s = zastosujFragment(baza, 'r1', 0, 'A', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'B', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'B', '10:00');
  s = zastosujFragment(s, 'r1', 0, 'A', '10:00');
  assert.equal(s.dymki[0]!.tekst, 'AB');
});

test('zdarzenia innej rozmowy są ignorowane', () => {
  const s = zastosujFragment(baza, 'inna', 0, 'X', '10:00');
  assert.equal(s.dymki.length, 0);
  assert.equal(zakonczOdpowiedz(baza, 'inna', 'failed', '10:00').dymki.length, 0);
});

test('zakończenie błędem bez fragmentów tworzy dymek z błędem', () => {
  const s = zakonczOdpowiedz(baza, 'r1', 'failed', '10:00');
  assert.equal(s.dymki[0]!.stan, 'failed');
});

test('nieudana wysyłka oznacza dymek użytkownika jako błąd', () => {
  let s = dodajWiadomoscUzytkownika(baza, 'u1', 'x', '10:00');
  s = oznaczWyslana(s, 'u1', false);
  assert.equal(s.dymki[0]!.stan, 'blad');
});

test('historia z rdzenia: pomija role systemowe i mapuje statusy', () => {
  const s = zHistorii('r1', [
    { messageId: 'a', role: 'user', text: 'p', status: 'complete', createdAt: '2026-10-14T10:00:00Z' },
    { messageId: 'b', role: 'assistant', text: 'o', status: 'interrupted', createdAt: '2026-10-14T10:00:05Z' },
    { messageId: 'c', role: 'system', text: 's', status: 'complete', createdAt: '2026-10-14T10:00:06Z' },
  ]);
  assert.equal(s.dymki.length, 2);
  assert.equal(s.dymki[0]!.stan, 'wyslano');
  assert.equal(s.dymki[1]!.stan, 'interrupted');
});

test('opóźnienie ponowień rośnie wykładniczo do 30 s', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(opoznieniePonowienMs), [1000, 2000, 4000, 8000, 30000]);
});
