// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dodajWiadomoscUzytkownika, indeksOdpowiedziWToku, MAKS_STRON_HISTORII, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zbierzHistorie, zHistorii,
  zakonczOdpowiedz, zastosujFragment,
  type StanRozmowy,
} from '../src/core/conversation.ts';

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

// --- ustalenie „Wysłanie w trakcie strumienia rozbija odpowiedź”: wiadomość użytkownika w trakcie strumienia nie dzieli odpowiedzi ---

test('wiadomość użytkownika w trakcie strumienia: kolejne fragmenty dopisują się do właściwego dymku asystenta', () => {
  let s = dodajWiadomoscUzytkownika(baza, 'u1', 'Pierwsze', '10:00');
  s = zastosujFragment(s, 'r1', 0, 'Odpowiedź ', '10:00');
  s = dodajWiadomoscUzytkownika(s, 'u2', 'Drugie, w trakcie odpowiedzi', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'trwa', '10:01');
  assert.equal(s.dymki.length, 3, 'odpowiedź nie rozpada się na dwa dymki');
  assert.equal(s.dymki[1]!.tekst, 'Odpowiedź trwa');
  assert.equal(s.dymki[1]!.stan, 'strumien');
  assert.equal(s.dymki[2]!.rola, 'user');
});

test('chat.end zamyka dymek odpowiedzi w toku, a nie ostatni dymek listy', () => {
  let s = dodajWiadomoscUzytkownika(baza, 'u1', 'Pierwsze', '10:00');
  s = zastosujFragment(s, 'r1', 0, 'Odpowiedź', '10:00');
  s = dodajWiadomoscUzytkownika(s, 'u2', 'Drugie', '10:00');
  s = zakonczOdpowiedz(s, 'r1', 'complete', '10:01');
  assert.equal(s.dymki[1]!.stan, 'complete');
  assert.equal(s.dymki[2]!.stan, 'wysylanie', 'dymek użytkownika pozostaje nietknięty');
  assert.equal(s.dymki.length, 3, 'chat.end nie dokłada dymku błędu, gdy odpowiedź była w toku');
  // Kolejna tura po zamknięciu pierwszej zakłada nowy dymek za wiadomością użytkownika.
  s = zastosujFragment(s, 'r1', 0, 'Druga odpowiedź', '10:02');
  assert.equal(s.dymki.length, 4);
  assert.equal(s.dymki[3]!.tekst, 'Druga odpowiedź');
  assert.equal(s.dymki[1]!.tekst, 'Odpowiedź');
});

test('przerwanie i błąd odpowiedzi w toku dotyczą właściwego dymku', () => {
  let s = zastosujFragment(dodajWiadomoscUzytkownika(baza, 'u1', 'A', '10:00'), 'r1', 0, 'x', '10:00');
  s = dodajWiadomoscUzytkownika(s, 'u2', 'B', '10:00');
  assert.equal(zakonczOdpowiedz(s, 'r1', 'interrupted', '10:01').dymki[1]!.stan, 'interrupted');
  assert.equal(zakonczOdpowiedz(s, 'r1', 'failed', '10:01').dymki[1]!.stan, 'failed');
  assert.equal(indeksOdpowiedziWToku(s), 1);
});

test('duplikat fragmentu po wznowieniu jest pomijany także, gdy za odpowiedzią jest wiadomość użytkownika', () => {
  let s = zastosujFragment(baza, 'r1', 0, 'A', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'B', '10:00');
  s = dodajWiadomoscUzytkownika(s, 'u2', 'x', '10:00');
  s = zastosujFragment(s, 'r1', 1, 'B', '10:00');
  assert.equal(s.dymki[0]!.tekst, 'AB');
  assert.equal(s.dymki.length, 2);
});

// --- ustalenie „Historia ładuje tylko pierwszą stronę”: seq w modelu i stronicowanie historii ---

test('historia z rdzenia zachowuje seq wiadomości w dymkach', () => {
  const s = zHistorii('r1', [
    { messageId: 'a', seq: 4, role: 'user', text: 'p', status: 'complete', createdAt: '2026-10-14T10:00:00Z' },
    { messageId: 'b', role: 'assistant', text: 'o', status: 'complete', createdAt: '2026-10-14T10:00:05Z' },
  ]);
  assert.equal(s.dymki[0]!.seq, 4);
  assert.equal('seq' in s.dymki[1]!, false);
});

test('zbierzHistorie: strony do braku hasMore, po = seq ostatniej wiadomości, w wyniku koniec rozmowy', async () => {
  const wywolania: number[] = [];
  const wynik = await zbierzHistorie<{ seq: number }>(async (po) => {
    wywolania.push(po);
    const od = po + 1;
    return { items: Array.from({ length: 5 }, (_, i) => ({ seq: od + i })), hasMore: po < 10 };
  }, 8);
  assert.deepEqual(wywolania, [0, 5, 10]);
  assert.deepEqual(wynik.items.map((w) => w.seq), [8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(wynik.hasMore, false);
});

test('zbierzHistorie: bezwzględny limit stron chroni przed pętlą, a brak seq przerywa pobieranie', async () => {
  let strony = 0;
  const bezKonca = await zbierzHistorie<{ seq: number }>(async (po) => { strony += 1; return { items: [{ seq: po + 1 }], hasMore: true }; });
  assert.equal(strony, MAKS_STRON_HISTORII);
  assert.equal(bezKonca.hasMore, true);
  let wywolania = 0;
  const bezSeq = await zbierzHistorie<{ seq?: number }>(async () => { wywolania += 1; return { items: [{}], hasMore: true }; });
  assert.equal(wywolania, 1);
  assert.equal(bezSeq.hasMore, true);
});
