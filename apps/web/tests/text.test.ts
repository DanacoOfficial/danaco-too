// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/text.test.ts
// Responsibility:   Implements text.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Zestaw tekstów: zgodność eksportu JSON, typografia, słownictwo i formy liczebników.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { form, numeral, t, TEXT, typography } from '../src/text/pl.ts';
import { PATH_JSON, textJson } from '../tools/export-texts.ts';

/** Funkcja zwraca wszystkie teksty zestawu jako pary [ścieżka klucza, wartość]. */
function all(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((w, i) => all(w, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, w]) => all(w, path ? `${path}.${k}` : k));
  return [];
}

const TEXTS = all(TEXT);
const MAIN = TEXTS.filter(([key]) => !/details|Details/.test(key));

test('contracts/schemas/text-pl.json jest aktualnym eksportem src/text/pl.ts', () => {
  assert.equal(readFileSync(PATH_JSON, 'utf8'), textJson());
});

test('typografia: cudzysłowy „”, wielokropek jednym znakiem, bez podwójnych spacji', () => {
  for (const [key, text] of TEXTS) {
    assert.doesNotMatch(text, /"/, `${key}: cudzysłów prosty`);
    assert.doesNotMatch(text, /\.\.\./, `${key}: trzy kropki zamiast „…”`);
    assert.doesNotMatch(text, / {2}/, `${key}: podwójna spacja`);
    assert.doesNotMatch(text, / - /, `${key}: dywiz zamiast półpauzy`);
  }
});

test('typografia: jednoliterowe wyrazy i liczby z jednostką ze spacją niełamliwą', () => {
  for (const [key, text] of TEXTS) {
    assert.doesNotMatch(text, /(^|[\s(„])[aiouwzAIOUWZ] /, `${key}: sierotka`);
    assert.doesNotMatch(text, /\d (?=[\p{L}%])/u, `${key}: liczba oddzielona od jednostki zwykłą spacją`);
  }
  assert.equal(typography('Kod jest ważny 10 minut i działa w tej przeglądarce — raz.'), 'Kod jest ważny 10 minut i działa w tej przeglądarce — raz.');
});

test('słownictwo: bez żargonu i nazw wewnętrznych poza blokiem „Szczegóły”', () => {
  const FORBIDDEN = /(?<!\p{L})(rdze[nń]\p{L}*|ed25519|webcrypto|browser|full|danaco_too|admin revoke|sejf\p{L}*|jmap|nsis|smartscreen|offline|eksport sesji|twoj\p{L}*|twoim|ty|wyeksportow\p{L}*)(?!\p{L})/iu;
  for (const [key, text] of MAIN) {
    const withoutQuotes = text.replace(/„[^”]*”/g, '');
    assert.doesNotMatch(withoutQuotes, FORBIDDEN, `${key}: ${text}`);
    assert.doesNotMatch(withoutQuotes, /Danaco Official/, `${key}: nazwa właściciela w tekście dla użytkownika`);
  }
});

test('etykiety nawigacji, zakładek i przycisków mają najwyżej trzy słowa', () => {
  const N = TEXT.navigation;
  const LABELS = [
    N.conversation, N.context, N.decisions, N.messages, N.memory, N.log, N.history, N.apps, N.settings, N.more, N.allConversations,
    TEXT.pairing.button, TEXT.decisions.howToResolve, TEXT.decisions.copy, TEXT.messages.prepareDraft, TEXT.messages.download,
    TEXT.messages.onlyNew, TEXT.memory.add, TEXT.memory.saveChanges, TEXT.log.exportData, TEXT.settings.accesses.add,
    TEXT.settings.devices.detach, TEXT.settings.accesses.confirmButton, TEXT.conversation.sendAgain,
    ...Object.values(TEXT.settings.groups).map((g) => g.name), ...TEXT.messages.levels,
  ];
  for (const e of LABELS) assert.ok(e.split(/\s+/u).length <= 3, e);
});

test('każdy kod błędu ma komunikat: co się stało (tytuł) i co zrobić (opis)', () => {
  for (const [code, k] of Object.entries(TEXT.errors.codes)) {
    assert.ok(k.title.endsWith('.') && k.description.endsWith('.'), code);
    assert.notEqual(k.title, k.description, code);
  }
});

test('szablony i formy liczebników', () => {
  assert.equal(t(TEXT.memory.undoCounter, { n: 30 }), 'Cofnij · 30 s');
  assert.equal(numeral(1, TEXT.conversation.counter), '1 wiadomość');
  assert.equal(numeral(3, TEXT.conversation.counter), '3 wiadomości');
  assert.equal(numeral(12, TEXT.conversation.counter), '12 wiadomości');
  assert.equal(form(22, TEXT.memory.hits), 'trafienia');
  assert.equal(form(25, TEXT.memory.hits), 'trafień');
  assert.equal(form(112, TEXT.memory.hits), 'trafień');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
