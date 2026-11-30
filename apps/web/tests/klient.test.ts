// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BladRdzenia, KlientRdzenia, LicznikOdmowPodpisu, bladAutoryzacjiKanalu, reakcjaNaBlad } from '../src/core/klient.ts';
import { generujPare } from '../src/core/podpis.ts';
import { poprawnaListaWydan, formatRozmiaru } from '../src/ui/ekran-aplikacje.ts';
import { TEKST } from '../src/tekst/pl.ts';

function odpowiedz(status: number, ciało: unknown): Response {
  return new Response(JSON.stringify(ciało), { status, headers: { 'Content-Type': 'application/json' } });
}

test('zdrowie: poprawna odpowiedź', async () => {
  const k = new KlientRdzenia('', async () => odpowiedz(200, { status: 'ok', version: '0.2.0', sha: 'x' }));
  assert.equal((await k.zdrowie()).version, '0.2.0');
});

test('błąd sieci to BladRdzenia E_OFFLINE', async () => {
  const k = new KlientRdzenia('', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(k.zdrowie(), (e: unknown) => e instanceof BladRdzenia && e.offline && e.status === 0);
});

test('błąd rdzenia zachowuje kod i komunikat z kontraktu', async () => {
  const k = new KlientRdzenia('', async () => odpowiedz(403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' }));
  const para = await generujPare();
  await assert.rejects(k.zarejestruj('ZLYKOD0000', 'Test', 'AAAA', para.prywatny), (e: unknown) =>
    e instanceof BladRdzenia && e.kod === 'E_PAIRING_CODE_INVALID' && e.status === 403);
});

test('żądanie bez tożsamości kończy się E_UNAUTHORIZED bez wysyłania', async () => {
  let wywolano = false;
  const k = new KlientRdzenia('', async () => { wywolano = true; return odpowiedz(200, {}); });
  await assert.rejects(k.stan(), (e: unknown) => e instanceof BladRdzenia && e.kod === 'E_UNAUTHORIZED');
  assert.equal(wywolano, false);
});

test('podpisane żądanie niesie nagłówki X-Too-* i treść JSON', async () => {
  const para = await generujPare();
  let naglowki: Record<string, string> = {};
  let ciało = '';
  const k = new KlientRdzenia('', async (_a, o) => { naglowki = o?.headers as Record<string, string>; ciało = String(o?.body ?? ''); return odpowiedz(202, { conversationId: 'r', messageId: 'm', duplicate: false }); });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await k.wyslij('r', 'cześć', 'klient-1');
  assert.equal(naglowki['X-Too-Device'], 'dev-1');
  assert.match(naglowki['X-Too-Nonce']!, /^[A-Za-z0-9_-]{16,64}$/);
  assert.ok(naglowki['X-Too-Signature']);
  assert.deepEqual(JSON.parse(ciało), { text: 'cześć', clientId: 'klient-1' });
});

test('strumień zdarzeń odczytuje koperty z SSE i przekazuje Last-Event-ID', async () => {
  const para = await generujPare();
  let naglowki: Record<string, string> = {};
  const tekst = 'id: 3\nevent: chat.chunk\ndata: {"type":"chat.chunk","id":"1","sessionId":"s","payload":{"index":0,"text":"A","conversationId":"r"},"status":"ok","timestamp":"t","seq":3}\n\n';
  const k = new KlientRdzenia('', async (_a, o) => { naglowki = o?.headers as Record<string, string>; return new Response(tekst, { status: 200 }); });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const odebrane: string[] = [];
  await k.strumien(2, (kop) => odebrane.push(`${kop.type}:${kop.seq}`), new AbortController().signal);
  assert.deepEqual(odebrane, ['chat.chunk:3']);
  assert.equal(naglowki['Last-Event-ID'], '2');
});

test('strumień: przerwanie podczas podpisywania (po wejściu, przed podpięciem słuchacza) nie wysyła żądania', async () => {
  const para = await generujPare();
  let wywolan = 0;
  const k = new KlientRdzenia('', async () => { wywolan += 1; return new Response('', { status: 200 }); });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const ster = new AbortController();
  const p = k.strumien(null, () => {}, ster.signal);
  ster.abort(); // sygnał przerwany w oknie wyścigu: w trakcie await podpisane, zanim podpięto słuchacz „abort”
  await p;
  assert.equal(wywolan, 0, 'żądanie strumienia nie zostało wysłane po przerwaniu');
});

test('lista wydań: filtruje wpisy bez poprawnej nazwy pliku', () => {
  const l = poprawnaListaWydan({ pliki: [
    { nazwa: 'A', wersja: '1', plik: 'a.apk' },
    { nazwa: 'B', wersja: '1', plik: '../etc/passwd' },
    { nazwa: 'C', wersja: '1' },
  ] });
  assert.deepEqual(l.map((p) => p.plik), ['a.apk']);
  assert.throws(() => poprawnaListaWydan({}));
  assert.equal(formatRozmiaru(2_097_152), '2,0 MB');
});

test('błąd rdzenia: komunikat dla użytkownika z pliku tekstów, komunikat serwera w szczegółach', async () => {
  const k = new KlientRdzenia('', async () => odpowiedz(403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' }));
  const para = await generujPare();
  await assert.rejects(k.zarejestruj('ZLYKOD0000', 'Test', 'AAAA', para.prywatny), (e: unknown) =>
    e instanceof BladRdzenia && e.message === TEKST.bledy.kody.E_PAIRING_CODE_INVALID.tytul && e.opis === TEKST.bledy.kody.E_PAIRING_CODE_INVALID.opis
    && e.szczegoly === 'E_PAIRING_CODE_INVALID: Kod rejestracji jest nieprawidłowy lub został już użyty.');
  const konflikt = new KlientRdzenia('', async () => odpowiedz(409, { code: 'E_CONFLICT', message: 'Takie zadanie już czeka w kolejce.', status: 'error' }));
  konflikt.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(konflikt.stan(), (e: unknown) => e instanceof BladRdzenia && e.message === 'Takie zadanie już czeka w kolejce.' && e.szczegoly === 'Kod błędu: E_CONFLICT');
  const nieznany = new KlientRdzenia('', async () => new Response('bramka', { status: 502 }));
  nieznany.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(nieznany.stan(), (e: unknown) => e instanceof BladRdzenia && e.kod === 'HTTP_502' && e.message === TEKST.bledy.domyslny.tytul);
});

// --- ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”: tożsamość znika wyłącznie po odwołaniu urządzenia ---

test('reakcja na błąd: kasowanie tożsamości tylko dla E_DEVICE_REVOKED, 401 to odmowa podpisu', () => {
  assert.equal(reakcjaNaBlad(new BladRdzenia('E_DEVICE_REVOKED', undefined, 403)), 'odwolane');
  assert.equal(reakcjaNaBlad(new BladRdzenia('E_UNAUTHORIZED', undefined, 401)), 'odmowa-podpisu');
  assert.equal(reakcjaNaBlad(new BladRdzenia('HTTP_401', undefined, 401)), 'odmowa-podpisu');
  assert.equal(reakcjaNaBlad(new BladRdzenia('E_FORBIDDEN', undefined, 403)), 'inny', '403 z innym kodem nie jest odwołaniem');
  assert.equal(reakcjaNaBlad(new BladRdzenia('HTTP_403', undefined, 403)), 'inny');
  assert.equal(reakcjaNaBlad(new BladRdzenia('E_OFFLINE', undefined, 0)), 'inny');
  assert.equal(reakcjaNaBlad(new Error('x')), 'inny');
});

test('HTTP: 401 daje błąd odmowy podpisu, 403 E_DEVICE_REVOKED błąd odwołania', async () => {
  const para = await generujPare();
  const k401 = new KlientRdzenia('', async () => odpowiedz(401, { code: 'E_UNAUTHORIZED', message: 'x', status: 'error' }));
  k401.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(k401.stan(), (e: unknown) => reakcjaNaBlad(e) === 'odmowa-podpisu');
  const k403 = new KlientRdzenia('', async () => odpowiedz(403, { code: 'E_DEVICE_REVOKED', message: 'x', status: 'error' }));
  k403.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  await assert.rejects(k403.stan(), (e: unknown) => reakcjaNaBlad(e) === 'odwolane');
});

test('kanał WebSocket: 4403 to odwołanie, 4401 przed gotowością odmowa podpisu, 4401 po gotowości zwykłe rozłączenie', () => {
  assert.equal(reakcjaNaBlad(bladAutoryzacjiKanalu({ kod: 4403, przedGotowoscia: false })), 'odwolane');
  assert.equal(reakcjaNaBlad(bladAutoryzacjiKanalu({ kod: 4403, przedGotowoscia: true })), 'odwolane');
  assert.equal(reakcjaNaBlad(bladAutoryzacjiKanalu({ kod: 4401, przedGotowoscia: true })), 'odmowa-podpisu');
  assert.equal(bladAutoryzacjiKanalu({ kod: 4401, przedGotowoscia: false }), null, 'timeout okresowego wyzwania po uśpieniu nie jest odmową');
  assert.equal(bladAutoryzacjiKanalu({ kod: 1006, przedGotowoscia: true }), null);
});

test('propozycja ponownego parowania dopiero po trzech kolejnych odmowach przy skorygowanym zegarze', () => {
  const licznik = new LicznikOdmowPodpisu();
  assert.equal(licznik.odmowa(false), false);
  assert.equal(licznik.odmowa(false), false);
  assert.equal(licznik.odmowa(false), true, 'trzecia odmowa');
  assert.equal(licznik.odmowa(false), false);
  assert.equal(licznik.odmowa(true), false, 'odmowa wyjaśniona korektą zegara zeruje licznik');
  assert.equal(licznik.odmowa(false), false);
  assert.equal(licznik.odmowa(false), false);
  licznik.reset();
  assert.equal(licznik.odmowa(false), false, 'po osiągnięciu gotowości licznik jest zerowany');
});

// --- ustalenie „Historia ładuje tylko pierwszą stronę”: historia stronami ---

function strona(od: number, ile: number, hasMore: boolean): Response {
  const items = Array.from({ length: ile }, (_, i) => ({ messageId: `m${od + i}`, seq: od + i, role: 'user', text: 't', status: 'complete', createdAt: 't' }));
  return odpowiedz(200, { conversationId: 'r1', items, hasMore });
}

test('historiaPelna pobiera kolejne strony z po = ostatni seq, dopóki hasMore', async () => {
  const para = await generujPare();
  const adresy: string[] = [];
  const k = new KlientRdzenia('', async (a) => {
    adresy.push(a);
    const po = Number(/po=(\d+)/.exec(a)![1]);
    return po === 0 ? strona(1, 200, true) : po === 200 ? strona(201, 200, true) : strona(401, 50, false);
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const wynik = await k.historiaPelna('r1');
  assert.equal(wynik.items.length, 450);
  assert.equal(wynik.items[449]!.seq, 450);
  assert.equal(wynik.hasMore, false);
  assert.deepEqual(adresy.map((a) => /po=(\d+)/.exec(a)![1]), ['0', '200', '400']);
});

test('historiaPelna trzyma koniec rozmowy: co najwyżej `maks` ostatnich wiadomości', async () => {
  const para = await generujPare();
  const k = new KlientRdzenia('', async (a) => {
    const po = Number(/po=(\d+)/.exec(a)![1]);
    return po === 0 ? strona(1, 200, true) : po === 200 ? strona(201, 200, true) : strona(401, 100, false);
  });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const wynik = await k.historiaPelna('r1', 300);
  assert.equal(wynik.items.length, 300);
  assert.equal(wynik.items[0]!.seq, 201);
  assert.equal(wynik.items[299]!.seq, 500);
});

test('historiaPelna nie zapętla się, gdy rdzeń zgłasza hasMore bez postępu seq', async () => {
  const para = await generujPare();
  let wywolania = 0;
  const k = new KlientRdzenia('', async () => { wywolania += 1; return strona(1, 3, true); });
  k.ustawTozsamosc({ deviceId: 'dev-1', prywatny: para.prywatny });
  const wynik = await k.historiaPelna('r1');
  assert.equal(wywolania, 2, 'drugie pobranie z po=3 zwraca te same seq, więc przerywamy');
  assert.equal(wynik.hasMore, true);
});
