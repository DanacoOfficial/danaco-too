// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/pairing.test.ts
// Responsibility:   Implements pairing.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Komunikaty błędów rejestracji urządzenia (ekran „Pierwsze urządzenie”): limit prób 429 i kod błędny lub wygasły 403.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CoreError } from '../src/core/client.ts';
import { pairingErrorDescription } from '../src/text/errors.ts';
import { TEXT } from '../src/text/pl.ts';

const P = TEXT.pairing;

test('429 E_RATE_LIMITED: odczekaj 10 minut i spróbuj z nowym kodem; kod w szczegółach', () => {
  const o = pairingErrorDescription(new CoreError('E_RATE_LIMITED', 'Zbyt wiele żądań; spróbuj ponownie za chwilę.', 429), P.errorGeneral);
  assert.equal(o.title, 'Za dużo nieudanych prób.');
  assert.match(o.description, /Odczekaj 10\s?minut i\s?spróbuj z\s?nowym kodem\./);
  assert.match(o.details ?? '', /E_RATE_LIMITED/);
});

test('sam status 429 (bez kodu kontraktu) też daje komunikat limitu', () => {
  assert.equal(pairingErrorDescription(new CoreError('HTTP_429', undefined, 429), P.errorGeneral).title, P.errorLimit.title);
});

test('403: kod nieprawidłowy, użyty albo wygasły — poproś o nowy', () => {
  for (const code of ['E_PAIRING_CODE_INVALID', 'E_PAIRING_CODE_EXPIRED', 'HTTP_403']) {
    const o = pairingErrorDescription(new CoreError(code, undefined, 403), P.errorGeneral);
    assert.equal(o.title, 'Kod jest błędny lub wygasł.', code);
    assert.match(o.description, /Poproś o\s?nowy kod/, code);
  }
});

test('inne błędy: opis według kodu, wyjątek bez kodu — komunikat ogólny ekranu', () => {
  assert.equal(pairingErrorDescription(new CoreError('E_OFFLINE', undefined, 0), P.errorGeneral).title, TEXT.errors.codes.E_OFFLINE.title);
  assert.equal(pairingErrorDescription(new Error('x'), P.errorGeneral).title, P.errorGeneral.title);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
