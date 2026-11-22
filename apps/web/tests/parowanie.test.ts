// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Komunikaty błędów rejestracji urządzenia (ekran „Pierwsze urządzenie”): limit prób 429 i kod błędny lub wygasły 403.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BladRdzenia } from '../src/core/klient.ts';
import { opisBleduParowania } from '../src/tekst/bledy.ts';
import { TEKST } from '../src/tekst/pl.ts';

const P = TEKST.parowanie;

test('429 E_RATE_LIMITED: odczekaj 10 minut i spróbuj z nowym kodem; kod w szczegółach', () => {
  const o = opisBleduParowania(new BladRdzenia('E_RATE_LIMITED', 'Zbyt wiele żądań; spróbuj ponownie za chwilę.', 429), P.bladOgolny);
  assert.equal(o.tytul, 'Za dużo nieudanych prób.');
  assert.match(o.opis, /Odczekaj 10\s?minut i\s?spróbuj z\s?nowym kodem\./);
  assert.match(o.szczegoly ?? '', /E_RATE_LIMITED/);
});

test('sam status 429 (bez kodu kontraktu) też daje komunikat limitu', () => {
  assert.equal(opisBleduParowania(new BladRdzenia('HTTP_429', undefined, 429), P.bladOgolny).tytul, P.bladLimit.tytul);
});

test('403: kod nieprawidłowy, użyty albo wygasły — poproś o nowy', () => {
  for (const kod of ['E_PAIRING_CODE_INVALID', 'E_PAIRING_CODE_EXPIRED', 'HTTP_403']) {
    const o = opisBleduParowania(new BladRdzenia(kod, undefined, 403), P.bladOgolny);
    assert.equal(o.tytul, 'Kod jest błędny lub wygasł.', kod);
    assert.match(o.opis, /Poproś o\s?nowy kod/, kod);
  }
});

test('inne błędy: opis według kodu, wyjątek bez kodu — komunikat ogólny ekranu', () => {
  assert.equal(opisBleduParowania(new BladRdzenia('E_OFFLINE', undefined, 0), P.bladOgolny).tytul, TEKST.bledy.kody.E_OFFLINE.tytul);
  assert.equal(opisBleduParowania(new Error('x'), P.bladOgolny).tytul, P.bladOgolny.tytul);
});
