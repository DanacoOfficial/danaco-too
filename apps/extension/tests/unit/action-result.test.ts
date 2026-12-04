// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Round-trip narzędzi urządzeń (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): wynik device.action rozszerzenie odsyła trasą HTTP POST /api/urzadzenia/wynik-dzialania
// (kanał SSE, bez WebSocketu klient→rdzeń). Sprawdzamy, że wynik trafia na właściwą trasę z poprawnym actionId i podpisem,
// oraz że błąd wykonania narzędzia jedzie jako {ok:false,error} — przez prawdziwy sterownik → wykonawca → klient HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generujPare } from '../../../web/src/core/signature.ts';
import { zerujPrzesuniecie } from '../../../web/src/core/time.ts';
import { KlientRdzenia, type Fetcher } from '../../../web/src/core/client.ts';
import { SterownikRozmowy, type WykonawcaDzialan, type ZdarzeniaSterownika } from '../../src/lib/conversation.ts';
import type { AdapterPrzegladarki } from '../../src/lib/executor.ts';

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined } },
};

const natychmiast = (): Promise<void> => new Promise((r) => setImmediate(r));

async function poczekajNa(warunek: () => boolean, opis: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (warunek()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Nie doczekano warunku: ${opis}`);
}

interface PrzechwyconeZadanie {
  adres: string;
  metoda: string;
  cialo: unknown;
  naglowki: Record<string, string>;
}

/** Klient HTTP rdzenia z przechwytywaniem żądań: odpowiada 200 {} jak trasa device.result (response Empty). */
async function klientHttp(): Promise<{ klient: KlientRdzenia; zadania: PrzechwyconeZadanie[] }> {
  zerujPrzesuniecie();
  const para = await generujPare();
  const zadania: PrzechwyconeZadanie[] = [];
  const fetcher: Fetcher = async (adres, opcje) => {
    const naglowki = (opcje?.headers ?? {}) as Record<string, string>;
    zadania.push({
      adres, metoda: opcje?.method ?? 'GET', naglowki,
      cialo: typeof opcje?.body === 'string' ? JSON.parse(opcje.body) : undefined,
    });
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) } as unknown as Response;
  };
  const klient = new KlientRdzenia('https://rdzen.test', fetcher);
  klient.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  return { klient, zadania };
}

function atrapaAdaptera(nadpisz: Partial<AdapterPrzegladarki> = {}): AdapterPrzegladarki {
  return {
    nawiguj: async () => undefined,
    nowaKarta: async () => ({ tabId: 1 }),
    klik: async () => true,
    wypelnij: async (p) => p.length,
    czytaj: async () => ({ tytul: 'T', adres: 'https://x.pl/', tresc: 'tekst' }),
    ...nadpisz,
  };
}

async function zbudujSterownik(wykonawca: WykonawcaDzialan): Promise<SterownikRozmowy> {
  const para = await generujPare();
  const klient = { strumien: async () => undefined } as never;
  const zdarzenia: ZdarzeniaSterownika = { zmiana: () => undefined, blad: () => undefined, wylogowano: () => undefined };
  const tozsamosc = { klucze: { prywatny: para.prywatny, publiczny: para.publiczny }, kluczPubliczny: '', deviceId: 'dev-1', utworzono: 't' };
  return new SterownikRozmowy(klient, tozsamosc, zdarzenia, undefined, wykonawca);
}

function obsluz(sterownik: SterownikRozmowy, k: Envelope): void {
  (sterownik as unknown as { obsluz(k: Envelope): void }).obsluz(k);
}

function koperta(typ: string, ladunek: Record<string, unknown>): Envelope {
  return { type: typ, id: 'k', sessionId: 'system', payload: ladunek, status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

test('wyslijWynikDzialania POST-uje DeviceActionResult na /api/urzadzenia/wynik-dzialania z actionId i podpisem', async () => {
  const { klient, zadania } = await klientHttp();
  await klient.wyslijWynikDzialania({ actionId: 'akt-7', ok: true, result: { ok: true } });
  assert.equal(zadania.length, 1);
  const z = zadania[0]!;
  assert.equal(z.metoda, 'POST');
  assert.equal(z.adres, 'https://rdzen.test/api/urzadzenia/wynik-dzialania');
  assert.deepEqual(z.cialo, { actionId: 'akt-7', ok: true, result: { ok: true } });
  assert.equal(z.naglowki['X-Too-Device'], 'dev-1');
  assert.ok(z.naglowki['X-Too-Signature'], 'żądanie podpisane kluczem urządzenia');
});

test('device.action → wynik trafia trasą HTTP z actionId z koperty (round-trip przez sterownik)', async () => {
  const { klient, zadania } = await klientHttp();
  const wykonawca: WykonawcaDzialan = { adapter: atrapaAdaptera(), wyslij: (w) => klient.wyslijWynikDzialania(w) };
  const sterownik = await zbudujSterownik(wykonawca);
  obsluz(sterownik, koperta('device.action', { actionId: 'akt-8', tool: 'browser.navigate', args: { url: 'https://docs.example/' } }));
  await poczekajNa(() => zadania.length === 1, 'odesłany wynik na trasę HTTP');
  const z = zadania[0]!;
  assert.equal(z.adres, 'https://rdzen.test/api/urzadzenia/wynik-dzialania');
  assert.deepEqual(z.cialo, { actionId: 'akt-8', ok: true, result: { ok: true } });
});

test('device.action: błąd wykonania narzędzia jedzie na trasę jako {ok:false,error}', async () => {
  const { klient, zadania } = await klientHttp();
  const adapter = atrapaAdaptera({ nawiguj: async () => { throw new Error('karta zamknięta'); } });
  const wykonawca: WykonawcaDzialan = { adapter, wyslij: (w) => klient.wyslijWynikDzialania(w) };
  const sterownik = await zbudujSterownik(wykonawca);
  obsluz(sterownik, koperta('device.action', { actionId: 'akt-9', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }));
  await poczekajNa(() => zadania.length === 1, 'odesłany wynik błędu na trasę HTTP');
  assert.deepEqual(zadania[0]!.cialo, { actionId: 'akt-9', ok: false, error: 'karta zamknięta' });
});

test('wyslijWynikDzialania bez tożsamości rzuca (koperta nie wychodzi bez podpisu)', async () => {
  const klient = new KlientRdzenia('https://rdzen.test', (async () => { throw new Error('nie powinno wyjść'); }) as Fetcher);
  await assert.rejects(() => klient.wyslijWynikDzialania({ actionId: 'akt-0', ok: true }));
  await natychmiast();
});
