// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Dodawanie dostępu (ustalenie „„device_password” bez weryfikacji użytkownika (web, Windows)”): czysta przeglądarka nie składa potwierdzenia `device_password` po samym kliknięciu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { POTWIERDZENIE_NATYWNE, type MetodaPotwierdzenia, type Potwierdzenie } from '../src/core/signature.ts';
import { potwierdzenieDostepu } from '../src/ui/screen-access-vault.ts';
import { TEKST } from '../src/text/pl.ts';

const tozsamosc = { deviceId: 'dev-1', prywatny: {} as CryptoKey };
const CIALO = { kind: 'session_password', name: 'sesja-1', secret: { password: 'x' } };

test('klient webowy nie ma natywnego potwierdzenia, więc domyślnie nie składa confirmation', async () => {
  assert.equal(POTWIERDZENIE_NATYWNE, false);
  assert.equal(await potwierdzenieDostepu(tozsamosc, CIALO), null);
});

test('bez natywnego potwierdzenia nic nie jest podpisywane (kluczem nie wolno podpisać potwierdzenia bez weryfikacji)', async () => {
  let podpisano = 0;
  const zloz = async (): Promise<Potwierdzenie> => { podpisano += 1; return { method: 'device_password', signedAt: 1, signature: 'x' }; };
  assert.equal(await potwierdzenieDostepu(tozsamosc, CIALO, false, zloz), null);
  assert.equal(podpisano, 0);
});

test('z natywnym potwierdzeniem (aplikacja Windows) działanie access.add idzie do warstwy natywnej, nie jako device_password', async () => {
  const wywolania: { akcja: string; metoda: MetodaPotwierdzenia }[] = [];
  const zloz = async (_p: CryptoKey, _id: string, akcja: string, _cialo: Record<string, unknown>, metoda: MetodaPotwierdzenia): Promise<Potwierdzenie> => {
    wywolania.push({ akcja, metoda });
    return { method: 'biometric', signedAt: 1, signature: 'x' };
  };
  const p = await potwierdzenieDostepu(tozsamosc, CIALO, true, zloz);
  assert.equal(p?.method, 'biometric');
  assert.deepEqual(wywolania, [{ akcja: 'access.add', metoda: 'biometric' }]);
});

test('komunikat blokady dodania dostępu', () => {
  assert.equal(TEKST.ustawienia.dostepy.wymagaAplikacji.replace(/ /g, ' '), 'Dodawanie dostępów wymaga aplikacji Android lub Windows (Windows Hello).');
});
