// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kanał główny WebSocket: wyzwanie Ed25519, wznowienie lastEventId, pomijanie heartbeat, błędy przed gotowością (→ zapas SSE).
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generujPare, tekstWyzwania } from '../src/core/signature.ts';
import { zBase64 } from '../src/core/encoding.ts';
import { adresWs, BladKanaluWs, uruchomKanalWs, type GniazdoWs } from '../src/core/ws.ts';
import { bladAutoryzacjiKanalu } from '../src/core/client.ts';

class AtrapaGniazda implements GniazdoWs {
  onopen: ((z: unknown) => void) | null = null;
  onmessage: ((z: { data: unknown }) => void) | null = null;
  onerror: ((z: unknown) => void) | null = null;
  onclose: ((z: { code: number; reason?: string }) => void) | null = null;
  wyslane: Record<string, unknown>[] = [];
  zamkniete: number | null = null;
  send(dane: string): void { this.wyslane.push(JSON.parse(dane) as Record<string, unknown>); }
  close(kod = 1000): void { this.zamkniete = kod; this.onclose?.({ code: kod }); }
  odbierz(typ: string, ladunek: unknown = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type: typ, id: 'x', sessionId: 'system', payload: ladunek, status: 'ok', timestamp: new Date().toISOString() }) });
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

test('adres WebSocket wynika ze schematu strony (https → wss, http → ws)', () => {
  assert.equal(adresWs({ protocol: 'https:', host: 'too.danaco-group.pl' }), 'wss://too.danaco-group.pl/ws');
  assert.equal(adresWs({ protocol: 'http:', host: '127.0.0.1:4599' }), 'ws://127.0.0.1:4599/ws');
});

test('odpowiedź na wyzwanie: podpis nonce+deviceId i lastEventId tylko w pierwszej odpowiedzi', async () => {
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const koperty: Envelope[] = [];
  let gotowe = 0;
  const sterowanie = new AbortController();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'dev-1', prywatny: para.prywatny, ostatnieId: 41, fabryka: () => gniazdo }, (k) => koperty.push(k), sterowanie.signal, () => { gotowe += 1; });
  gniazdo.odbierz('auth.challenge', { nonce: 'NONCE-A', expiresInSeconds: 15 });
  await tick();
  assert.equal(gniazdo.wyslane.length, 1);
  const pierwsza = gniazdo.wyslane[0]!;
  assert.equal(pierwsza['type'], 'auth.response');
  const ladunek = pierwsza['payload'] as Record<string, unknown>;
  assert.equal(ladunek['deviceId'], 'dev-1');
  assert.equal(ladunek['lastEventId'], 41);
  const tekst = new TextEncoder().encode(tekstWyzwania('NONCE-A', 'dev-1'));
  assert.equal(await crypto.subtle.verify({ name: 'Ed25519' }, para.publiczny, zBase64(String(ladunek['signature'])) as BufferSource, tekst), true);

  gniazdo.odbierz('stream.ready', { deviceId: 'dev-1', resumed: true });
  gniazdo.odbierz('system.heartbeat', { time: 'x' });
  gniazdo.odbierz('chat.chunk', { conversationId: 'c', index: 0, text: 'a' });
  gniazdo.odbierz('auth.challenge', { nonce: 'NONCE-B', expiresInSeconds: 15 });
  await tick();
  assert.equal(gotowe, 1);
  assert.deepEqual(koperty.map((k) => k.type), ['stream.ready', 'chat.chunk']); // heartbeat i wyzwanie nie trafiają do aplikacji
  const druga = gniazdo.wyslane[1]!['payload'] as Record<string, unknown>;
  assert.equal('lastEventId' in druga, false);

  sterowanie.abort();
  await praca;
  assert.equal(gniazdo.zamkniete, 1000);
});

test('zamknięcie przed gotowością: BladKanaluWs z przedGotowoscia=true (aplikacja przechodzi na SSE)', async () => {
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, new AbortController().signal);
  gniazdo.onclose?.({ code: 1006 });
  await assert.rejects(praca, (e: unknown) => e instanceof BladKanaluWs && e.przedGotowoscia === true && e.kod === 1006);
});

test('zamknięcie po gotowości: przedGotowoscia=false (ponowne łączenie tym samym kanałem)', async () => {
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, new AbortController().signal);
  gniazdo.odbierz('stream.ready', {});
  gniazdo.onclose?.({ code: 1006 });
  await assert.rejects(praca, (e: unknown) => e instanceof BladKanaluWs && e.przedGotowoscia === false);
});

test('błąd fabryki gniazda (brak WebSocket) jest błędem przed gotowością', async () => {
  const para = await generujPare();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => { throw new Error('brak'); } }, () => undefined, new AbortController().signal);
  await assert.rejects(praca, (e: unknown) => e instanceof BladKanaluWs && e.przedGotowoscia);
});

// --- Ustalenie „Brak watchdogu i limitu gotowości połączenia”: limit na stream.ready i watchdog ciszy (fałszywe zegary) ---

test('brak stream.ready w 15 s: gniazdo zamknięte, BladKanaluWs przed gotowością (ponowienie lub zapas SSE)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, new AbortController().signal);
  const sprawdzenie = assert.rejects(praca, (e: unknown) => e instanceof BladKanaluWs && e.przedGotowoscia === true && e.kod === 0);
  gniazdo.odbierz('auth.challenge', { nonce: 'N', expiresInSeconds: 15 }); // wyzwanie bez dalszego ciągu
  t.mock.timers.tick(14_999);
  assert.equal(gniazdo.zamkniete, null);
  t.mock.timers.tick(1);
  await sprawdzenie;
  assert.equal(gniazdo.zamkniete, 4000);
});

test('stream.ready kasuje limit gotowości; cisza 35 s po gotowości zrywa kanał (przedGotowoscia = false)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, new AbortController().signal);
  const sprawdzenie = assert.rejects(praca, (e: unknown) => e instanceof BladKanaluWs && e.przedGotowoscia === false && e.kod === 0);
  t.mock.timers.tick(5_000);
  gniazdo.odbierz('stream.ready', { deviceId: 'd', resumed: false });
  t.mock.timers.tick(34_999);
  assert.equal(gniazdo.zamkniete, null, 'limit gotowości 15 s nie działa po stream.ready');
  t.mock.timers.tick(1);
  await sprawdzenie;
  assert.equal(gniazdo.zamkniete, 4000);
});

test('każda ramka, także system.heartbeat, odnawia odliczanie ciszy', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const para = await generujPare();
  const gniazdo = new AtrapaGniazda();
  const sterowanie = new AbortController();
  const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, sterowanie.signal);
  gniazdo.odbierz('stream.ready', { deviceId: 'd', resumed: false });
  for (let i = 0; i < 6; i += 1) {
    t.mock.timers.tick(30_000);
    gniazdo.odbierz('system.heartbeat', { time: 'x' });
  }
  assert.equal(gniazdo.zamkniete, null);
  sterowanie.abort();
  await praca;
  assert.equal(gniazdo.zamkniete, 1000);
});

test('4401 po stream.ready to zwykłe rozłączenie (bez wylogowania), 4401 przed gotowością to odmowa podpisu, 4403 odwołanie', async () => {
  const para = await generujPare();
  const otworz = async (kod: number, gotowe: boolean): Promise<BladKanaluWs> => {
    const gniazdo = new AtrapaGniazda();
    const praca = uruchomKanalWs({ adres: 'ws://x/ws', deviceId: 'd', prywatny: para.prywatny, ostatnieId: null, fabryka: () => gniazdo }, () => undefined, new AbortController().signal);
    if (gotowe) gniazdo.odbierz('stream.ready', { deviceId: 'd', resumed: false });
    gniazdo.onclose?.({ code: kod });
    return praca.then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as BladKanaluWs);
  };
  const poGotowosci = await otworz(4401, true);
  assert.equal(poGotowosci.przedGotowoscia, false);
  assert.equal(bladAutoryzacjiKanalu(poGotowosci), null);
  const przedGotowoscia = await otworz(4401, false);
  assert.equal(przedGotowoscia.przedGotowoscia, true);
  assert.equal(bladAutoryzacjiKanalu(przedGotowoscia)?.status, 401);
  const odwolane = await otworz(4403, true);
  assert.equal(bladAutoryzacjiKanalu(odwolane)?.kod, 'E_DEVICE_REVOKED');
});
