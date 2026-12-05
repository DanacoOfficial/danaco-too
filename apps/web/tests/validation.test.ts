// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Walidacja pól (reguły i komunikaty z TEKST.walidacja) oraz zasady ruchu (ograniczenie ruchu, tokeny czasu).
import test from 'node:test';
import assert from 'node:assert/strict';
import { t, TEKST } from '../src/text/pl.ts';
import {
  aliasSsh, czystyKodParowania, dlugosc, haslo, host, kluczPrywatny, kodParowania, liczbaZZakresu, nazwaKonta, port, sprawdz, wymagane,
} from '../src/ui/validation.ts';
import { CZAS, KRZYWA, pojawienie, ruchOgraniczony, sygnalBledu, wejscieEkranu } from '../src/ui/motion.ts';
import { regulyDostepu } from '../src/ui/screen-access-vault.ts';

const W = TEKST.walidacja;

test('wymagane: puste pole i same spacje mają osobne komunikaty', () => {
  assert.equal(wymagane(''), W.wymagane);
  assert.equal(wymagane('   '), W.tylkoSpacje);
  assert.equal(wymagane('a'), null);
});

test('długość: poprawne formy liczebnika (2 znaki, 5 znaków, 22 znaki)', () => {
  assert.match(dlugosc(2, 60)('a') ?? '', /co najmniej 2 znaki\./);
  assert.match(dlugosc(5, 60)('ab') ?? '', /co najmniej 5 znaków\./);
  assert.match(dlugosc(1, 22)('x'.repeat(30)) ?? '', /najwyżej 22 znaki \(teraz: 30\)/);
  assert.equal(dlugosc(2, 60)(''), null, 'puste pole ocenia reguła „wymagane”');
});

test('kod parowania: 10 znaków po usunięciu myślników i spacji, wielkość liter bez znaczenia', () => {
  assert.equal(czystyKodParowania('k7m2-qx 9pd4'), 'K7M2QX9PD4');
  assert.equal(kodParowania('K7M2-QX9PD4'), null);
  assert.equal(kodParowania('K7M2'), W.kodParowania);
  assert.equal(kodParowania('K7M2-QX9PD!'), W.kodParowaniaZnaki);
  assert.equal(sprawdz('', [wymagane, kodParowania]), W.wymagane);
});

test('host, port, konto, alias, klucz i hasło', () => {
  for (const ok of ['serwer.example.pl', 'komputer', '192.168.1.10', 'fe80::1']) assert.equal(host(ok), null, ok);
  for (const zly of ['serwer_.pl', '-zly.pl', '1.2.3', 'a b']) assert.equal(host(zly), W.host, zly);
  assert.equal(port('22'), null);
  assert.equal(port('0'), W.port);
  assert.equal(port('70000'), W.port);
  assert.equal(port('2a'), W.port);
  assert.equal(liczbaZZakresu(1, 5)('9'), t(W.zakres, { min: 1, max: 5 }));
  assert.equal(nazwaKonta('jan.kowalski@danaco'), null);
  assert.equal(nazwaKonta('jan kowalski'), W.nazwaKonta);
  assert.equal(aliasSsh('danaco-nexus'), null);
  assert.equal(aliasSsh('danaco nexus'), W.aliasSsh);
  assert.equal(kluczPrywatny('-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----'), null);
  assert.equal(kluczPrywatny('ssh-ed25519 AAAA'), W.kluczPrywatny);
  assert.match(haslo(8)('abc') ?? '', /co najmniej 8 znaków/);
});

test('reguły formularza dostępu zależą od rodzaju', () => {
  assert.deepEqual(Object.keys(regulyDostepu('computer_tunnel')).sort(), ['f-haslo', 'f-host', 'f-klucz', 'f-nazwa', 'f-port', 'f-uzytkownik']);
  assert.deepEqual(Object.keys(regulyDostepu('server_sudo')).sort(), ['f-alias', 'f-haslo']);
});

test('komunikaty walidacji: polskie zdania zakończone kropką, bez nazw technicznych', () => {
  for (const [klucz, wartosc] of Object.entries(W)) {
    if (typeof wartosc !== 'string' || klucz === 'licznik') continue;
    assert.match(wartosc, /[.]$/, `${klucz}: brak kropki`);
    assert.doesNotMatch(wartosc, /regex|null|undefined|input/i, `${klucz}: słowo techniczne`);
  }
});

test('ruch: tokeny czasu (90/140/240/360 ms), sprężyna osobno', () => {
  assert.deepEqual(CZAS, { natychmiast: 90, krotki: 140, zwykly: 240, dlugi: 360 });
  assert.match(KRZYWA.sprezyna, /1\.4/);
});

test('ruch ograniczony: preferencja systemu wyłącza animacje (bez wywołania animate)', () => {
  const g = globalThis as Record<string, unknown>;
  const poprzedni = g['matchMedia'];
  let wywolania = 0;
  const el = { animate: () => { wywolania += 1; return {}; } } as unknown as Element;
  try {
    g['matchMedia'] = (zapytanie: string) => ({ matches: zapytanie.includes('reduce') });
    assert.equal(ruchOgraniczony(), true);
    assert.equal(wejscieEkranu(el), null);
    assert.equal(pojawienie(el), null);
    assert.equal(sygnalBledu(el), null);
    assert.equal(wywolania, 0);
    g['matchMedia'] = () => ({ matches: false });
    assert.equal(ruchOgraniczony(), false);
    wejscieEkranu(el);
    assert.equal(wywolania, 1);
  } finally {
    g['matchMedia'] = poprzedni;
  }
});
