import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BladRdzenia, KlientRdzenia } from '../src/core/klient.ts';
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
