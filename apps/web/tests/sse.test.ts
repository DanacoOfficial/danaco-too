// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParserSse } from '../src/core/sse.ts';
import { BladRdzenia, KlientRdzenia } from '../src/core/client.ts';
import { generujPare } from '../src/core/signature.ts';

test('parser SSE składa zdarzenie z fragmentów', () => {
  const p = new ParserSse();
  assert.deepEqual(p.wczytaj('id: 7\nevent: chat.ch'), []);
  const z = p.wczytaj('unk\ndata: {"a":1}\n\n');
  assert.deepEqual(z, [{ id: '7', zdarzenie: 'chat.chunk', dane: '{"a":1}' }]);
});

test('parser SSE pomija komentarze (heartbeat) i obsługuje CRLF', () => {
  const p = new ParserSse();
  const z = p.wczytaj(': heartbeat\r\n\r\nevent: x\r\ndata: 1\r\n\r\n');
  assert.equal(z.length, 1);
  assert.equal(z[0]!.zdarzenie, 'x');
  assert.equal(z[0]!.dane, '1');
});

test('parser SSE łączy wiele wierszy data i zwraca kilka zdarzeń naraz', () => {
  const p = new ParserSse();
  const z = p.wczytaj('data: a\ndata: b\n\ndata: c\n\n');
  assert.deepEqual(z.map((e) => e.dane), ['a\nb', 'c']);
  assert.equal(z[0]!.zdarzenie, 'message');
});

// --- Ustalenie „Brak watchdogu i limitu gotowości połączenia”: limit na nagłówki i watchdog ciszy strumienia SSE (fałszywe zegary) ---

function oczekiwanyOffline(e: unknown): boolean {
  return e instanceof BladRdzenia && e.offline;
}

test('SSE: nagłówki, które nie dochodzą w 15 s, kończą połączenie błędem E_OFFLINE', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  let wywolano!: () => void;
  const poWywolaniu = new Promise<void>((r) => { wywolano = r; });
  let przerwano = false;
  const k = new KlientRdzenia('', (_a, o) => new Promise<Response>((_res, rej) => {
    o!.signal!.addEventListener('abort', () => { przerwano = true; rej(new DOMException('Aborted', 'AbortError')); });
    wywolano();
  }));
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const wynik = k.strumien(null, () => undefined, new AbortController().signal);
  const sprawdzenie = assert.rejects(wynik, oczekiwanyOffline);
  await poWywolaniu;
  t.mock.timers.tick(14_999);
  assert.equal(przerwano, false);
  t.mock.timers.tick(1);
  await sprawdzenie;
  assert.equal(przerwano, true);
});

test('SSE: cisza 35 s w otwartym strumieniu kończy się E_OFFLINE, a każda ramka (także komentarz heartbeat) odnawia odliczanie', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  let kontroler!: ReadableStreamDefaultController<Uint8Array>;
  const cialo = new ReadableStream<Uint8Array>({ start(c) { kontroler = c; } });
  const k = new KlientRdzenia('', (_a, o) => {
    o!.signal!.addEventListener('abort', () => { try { kontroler.error(new Error('abort')); } catch { /* już zamknięty */ } });
    return Promise.resolve(new Response(cialo, { status: 200 }));
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  let otwarto!: () => void;
  const poOtwarciu = new Promise<void>((r) => { otwarto = r; });
  let bajty = 0;
  let naBajtyWywolane: (() => void) | null = null;
  const wynik = k.strumien(null, () => undefined, new AbortController().signal, () => otwarto(), () => { bajty += 1; naBajtyWywolane?.(); });
  const sprawdzenie = assert.rejects(wynik, oczekiwanyOffline);
  await poOtwarciu;
  const poBajtach = (): Promise<void> => new Promise<void>((r) => { naBajtyWywolane = r; });

  t.mock.timers.tick(34_000);
  let czeka = poBajtach();
  kontroler.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
  await czeka;
  assert.equal(bajty, 1);
  t.mock.timers.tick(34_999); // odliczanie ruszyło od nowa po ramce
  czeka = poBajtach();
  kontroler.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
  await czeka;
  t.mock.timers.tick(35_000);
  await sprawdzenie;
});

test('SSE: przerwanie sygnałem przez wywołującego kończy strumień bez błędu', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  let kontroler!: ReadableStreamDefaultController<Uint8Array>;
  const cialo = new ReadableStream<Uint8Array>({ start(c) { kontroler = c; } });
  const k = new KlientRdzenia('', (_a, o) => {
    o!.signal!.addEventListener('abort', () => { try { kontroler.error(new Error('abort')); } catch { /* już zamknięty */ } });
    return Promise.resolve(new Response(cialo, { status: 200 }));
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const sterowanie = new AbortController();
  let otwarto!: () => void;
  const poOtwarciu = new Promise<void>((r) => { otwarto = r; });
  const wynik = k.strumien(null, () => undefined, sterowanie.signal, () => otwarto());
  await poOtwarciu;
  sterowanie.abort();
  await wynik;
});

test('SSE: odpowiedź 401 pozostaje błędem BladRdzenia (bez kasowania tożsamości po stronie klienta)', async () => {
  const para = await generujPare();
  const k = new KlientRdzenia('', async () => new Response(JSON.stringify({ code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }), { status: 401 }));
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(k.strumien(null, () => undefined, new AbortController().signal), (e: unknown) => e instanceof BladRdzenia && e.status === 401 && !e.odwolane);
  const odwolane = new KlientRdzenia('', async () => new Response(JSON.stringify({ code: 'E_DEVICE_REVOKED', message: 'x', status: 'error' }), { status: 403 }));
  odwolane.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(odwolane.strumien(null, () => undefined, new AbortController().signal), (e: unknown) => e instanceof BladRdzenia && e.odwolane);
});
