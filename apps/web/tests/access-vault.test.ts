// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/access-vault.test.ts
// Responsibility:   Implements access-vault.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Dodawanie dostępu (ustalenie „„device_password” bez weryfikacji użytkownika (web, Windows)”): czysta przeglądarka nie składa potwierdzenia `device_password` po samym kliknięciu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NATIVE_CONFIRMATION, type ConfirmationMethod, type Confirmation } from '../src/core/signature.ts';
import { accessConfirmation } from '../src/ui/screen-access-vault.ts';
import { TEXT } from '../src/text/pl.ts';

const identity = { deviceId: 'dev-1', privateKey: {} as CryptoKey };
const BODY = { kind: 'session_password', name: 'sesja-1', secret: { password: 'x' } };

test('klient webowy nie ma natywnego potwierdzenia, więc domyślnie nie składa confirmation', async () => {
  assert.equal(NATIVE_CONFIRMATION, false);
  assert.equal(await accessConfirmation(identity, BODY), null);
});

test('bez natywnego potwierdzenia nic nie jest podpisywane (kluczem nie wolno podpisać potwierdzenia bez weryfikacji)', async () => {
  let wasSigned = 0;
  const compose = async (): Promise<Confirmation> => { wasSigned += 1; return { method: 'device_password', signedAt: 1, signature: 'x' }; };
  assert.equal(await accessConfirmation(identity, BODY, false, compose), null);
  assert.equal(wasSigned, 0);
});

test('z natywnym potwierdzeniem (aplikacja Windows) działanie access.add idzie do warstwy natywnej, nie jako device_password', async () => {
  const calls: { action: string; method: ConfirmationMethod }[] = [];
  const compose = async (_p: CryptoKey, _id: string, action: string, _body: Record<string, unknown>, method: ConfirmationMethod): Promise<Confirmation> => {
    calls.push({ action, method });
    return { method: 'biometric', signedAt: 1, signature: 'x' };
  };
  const p = await accessConfirmation(identity, BODY, true, compose);
  assert.equal(p?.method, 'biometric');
  assert.deepEqual(calls, [{ action: 'access.add', method: 'biometric' }]);
});

test('komunikat blokady dodania dostępu', () => {
  assert.equal(TEXT.settings.accesses.requiresApp.replace(/ /g, ' '), 'Dodawanie dostępów wymaga aplikacji Android lub Windows (Windows Hello).');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
