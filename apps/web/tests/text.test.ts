// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Zestaw tekstów: zgodność eksportu JSON, typografia, słownictwo i formy liczebników.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forma, liczebnik, t, TEKST, typografia } from '../src/text/pl.ts';
import { SCIEZKA_JSON, tekstJson } from '../tools/export-texts.ts';

/** Wszystkie teksty zestawu jako pary [ścieżka klucza, wartość]. */
function wszystkie(wartosc: unknown, sciezka = ''): [string, string][] {
  if (typeof wartosc === 'string') return [[sciezka, wartosc]];
  if (Array.isArray(wartosc)) return wartosc.flatMap((w, i) => wszystkie(w, `${sciezka}[${i}]`));
  if (wartosc && typeof wartosc === 'object') return Object.entries(wartosc).flatMap(([k, w]) => wszystkie(w, sciezka ? `${sciezka}.${k}` : k));
  return [];
}

const TEKSTY = wszystkie(TEKST);
const GLOWNE = TEKSTY.filter(([klucz]) => !/szczegoly|Szczegoly/.test(klucz));

test('contracts/schemas/text-pl.json jest aktualnym eksportem src/text/pl.ts', () => {
  assert.equal(readFileSync(SCIEZKA_JSON, 'utf8'), tekstJson());
});

test('typografia: cudzysłowy „”, wielokropek jednym znakiem, bez podwójnych spacji', () => {
  for (const [klucz, tekst] of TEKSTY) {
    assert.doesNotMatch(tekst, /"/, `${klucz}: cudzysłów prosty`);
    assert.doesNotMatch(tekst, /\.\.\./, `${klucz}: trzy kropki zamiast „…”`);
    assert.doesNotMatch(tekst, / {2}/, `${klucz}: podwójna spacja`);
    assert.doesNotMatch(tekst, / - /, `${klucz}: dywiz zamiast półpauzy`);
  }
});

test('typografia: jednoliterowe wyrazy i liczby z jednostką ze spacją niełamliwą', () => {
  for (const [klucz, tekst] of TEKSTY) {
    assert.doesNotMatch(tekst, /(^|[\s(„])[aiouwzAIOUWZ] /, `${klucz}: sierotka`);
    assert.doesNotMatch(tekst, /\d (?=[\p{L}%])/u, `${klucz}: liczba oddzielona od jednostki zwykłą spacją`);
  }
  assert.equal(typografia('Kod jest ważny 10 minut i działa w tej przeglądarce — raz.'), 'Kod jest ważny 10 minut i działa w tej przeglądarce — raz.');
});

test('słownictwo: bez żargonu i nazw wewnętrznych poza blokiem „Szczegóły”', () => {
  const ZAKAZANE = /(?<!\p{L})(rdze[nń]\p{L}*|ed25519|webcrypto|browser|full|danaco_too|admin revoke|sejf\p{L}*|jmap|nsis|smartscreen|offline|eksport sesji|twoj\p{L}*|twoim|ty|wyeksportow\p{L}*)(?!\p{L})/iu;
  for (const [klucz, tekst] of GLOWNE) {
    const bezCytatow = tekst.replace(/„[^”]*”/g, '');
    assert.doesNotMatch(bezCytatow, ZAKAZANE, `${klucz}: ${tekst}`);
    assert.doesNotMatch(bezCytatow, /Danaco Official/, `${klucz}: nazwa właściciela w tekście dla użytkownika`);
  }
});

test('etykiety nawigacji, zakładek i przycisków mają najwyżej trzy słowa', () => {
  const N = TEKST.nawigacja;
  const ETYKIETY = [
    N.rozmowa, N.kontekst, N.decyzje, N.wiadomosci, N.pamiec, N.dziennik, N.historia, N.aplikacje, N.ustawienia, N.wiecej, N.wszystkieRozmowy,
    TEKST.parowanie.przycisk, TEKST.decyzje.jakRozstrzygnac, TEKST.decyzje.kopiuj, TEKST.wiadomosci.przygotujSzkic, TEKST.wiadomosci.pobierz,
    TEKST.wiadomosci.tylkoNowe, TEKST.pamiec.dodaj, TEKST.pamiec.zapiszZmiany, TEKST.dziennik.eksport, TEKST.ustawienia.dostepy.dodaj,
    TEKST.ustawienia.urzadzenia.odlacz, TEKST.ustawienia.dostepy.potwierdzPrzycisk, TEKST.rozmowa.wyslijPonownie,
    ...Object.values(TEKST.ustawienia.grupy).map((g) => g.nazwa), ...TEKST.wiadomosci.poziomy,
  ];
  for (const e of ETYKIETY) assert.ok(e.split(/\s+/u).length <= 3, e);
});

test('każdy kod błędu ma komunikat: co się stało (tytuł) i co zrobić (opis)', () => {
  for (const [kod, k] of Object.entries(TEKST.bledy.kody)) {
    assert.ok(k.tytul.endsWith('.') && k.opis.endsWith('.'), kod);
    assert.notEqual(k.tytul, k.opis, kod);
  }
});

test('szablony i formy liczebników', () => {
  assert.equal(t(TEKST.pamiec.cofnijLicznik, { n: 30 }), 'Cofnij · 30 s');
  assert.equal(liczebnik(1, TEKST.rozmowa.licznik), '1 wiadomość');
  assert.equal(liczebnik(3, TEKST.rozmowa.licznik), '3 wiadomości');
  assert.equal(liczebnik(12, TEKST.rozmowa.licznik), '12 wiadomości');
  assert.equal(forma(22, TEKST.pamiec.trafienia), 'trafienia');
  assert.equal(forma(25, TEKST.pamiec.trafienia), 'trafień');
  assert.equal(forma(112, TEKST.pamiec.trafienia), 'trafień');
});
