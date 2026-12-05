// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Korekta zegara z nagłówka Date odpowiedzi rdzenia: znacznik czasu podpisu ma mieścić się w oknie ±120 s rdzenia.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { czasRdzenia, MAKS_PRZESUNIECIE_S, przesuniecieZegara, ustawZNaglowkaDate, zerujPrzesuniecie } from '../src/core/time.ts';
import { BladRdzenia, KlientRdzenia } from '../src/core/client.ts';
import { generujPare, naglowkiPodpisu } from '../src/core/signature.ts';

afterEach(() => zerujPrzesuniecie());

test('zegar urządzenia 2 h do tyłu: przesunięcie z nagłówka Date i czas rdzenia', () => {
  const teraz = Date.now();
  const serwer = new Date(teraz + 7_200_000).toUTCString();
  const przesuniecie = ustawZNaglowkaDate(serwer, teraz - 100, teraz + 100);
  assert.ok(przesuniecie > 7_190 && przesuniecie <= 7_201, String(przesuniecie));
  assert.equal(przesuniecieZegara(), przesuniecie);
  assert.ok(Math.abs(czasRdzenia() - (Math.floor(teraz / 1000) + 7_200)) < 3);
});

test('zegar urządzenia w przód: przesunięcie ujemne', () => {
  const teraz = Date.now();
  const przesuniecie = ustawZNaglowkaDate(new Date(teraz - 600_000).toUTCString(), teraz, teraz);
  assert.ok(przesuniecie < -595 && przesuniecie > -605, String(przesuniecie));
});

test('drobne różnice (do 5 s), brak i błędny nagłówek nie zmieniają czasu', () => {
  const teraz = Date.now();
  assert.equal(ustawZNaglowkaDate(new Date(teraz + 2_000).toUTCString(), teraz, teraz), 0);
  assert.equal(ustawZNaglowkaDate(null, teraz, teraz), 0);
  ustawZNaglowkaDate(new Date(teraz + 3_600_000).toUTCString(), teraz, teraz);
  const ustalone = przesuniecieZegara();
  assert.ok(ustalone > 3_590);
  assert.equal(ustawZNaglowkaDate('to nie data', teraz, teraz), ustalone, 'błędny nagłówek zostawia dotychczasową korektę');
  assert.equal(ustawZNaglowkaDate(null, teraz, teraz), ustalone);
});

test('różnica większa niż doba to błędny nagłówek, nie przesunięty zegar', () => {
  const teraz = Date.now();
  assert.equal(ustawZNaglowkaDate(new Date(teraz + (MAKS_PRZESUNIECIE_S + 3_600) * 1000).toUTCString(), teraz, teraz), 0);
});

test('nagłówki podpisu dostają skorygowany znacznik czasu', async () => {
  const para = await generujPare();
  const teraz = Date.now();
  ustawZNaglowkaDate(new Date(teraz + 3_600_000).toUTCString(), teraz, teraz);
  const n = await naglowkiPodpisu(para.prywatny, 'GET', '/api/status', '', 'dev-1');
  assert.ok(Math.abs(Number(n['X-Too-Timestamp']) - (Math.floor(teraz / 1000) + 3_600)) < 3);
});

test('klient poprawia zegar z nagłówka Date nawet odpowiedzi 401 i ponawia żądanie raz z poprawnym znacznikiem czasu', async () => {
  const para = await generujPare();
  const zegarRdzenia = Math.floor(Date.now() / 1000) + 7_200; // zegar urządzenia 2 h do tyłu
  const znaczniki: number[] = [];
  const k = new KlientRdzenia('', async (_a, o) => {
    const naglowki = o?.headers as Record<string, string>;
    const znacznik = Number(naglowki['X-Too-Timestamp']);
    znaczniki.push(znacznik);
    const naglowkiOdp = { 'Content-Type': 'application/json', Date: new Date(zegarRdzenia * 1000).toUTCString() };
    if (Math.abs(znacznik - zegarRdzenia) > 120) {
      return new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'zły czas', status: 'error' }), { status: 401, headers: naglowkiOdp });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200, headers: naglowkiOdp });
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await k.rozmowy();
  assert.equal(znaczniki.length, 2, 'jedno ponowienie po korekcie zegara');
  assert.ok(Math.abs(znaczniki[1]! - zegarRdzenia) < 3);
});

test('401 przy poprawnym zegarze nie jest ponawiane w kółko i nie wymaga korekty', async () => {
  const para = await generujPare();
  let wywolania = 0;
  const k = new KlientRdzenia('', async () => {
    wywolania += 1;
    return new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }), { status: 401, headers: { Date: new Date().toUTCString() } });
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(k.stan(), (e: unknown) => e instanceof BladRdzenia && e.status === 401 && e.nieautoryzowane && !e.odwolane);
  assert.equal(wywolania, 1);
});
