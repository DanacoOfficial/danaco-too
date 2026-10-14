// Kanał główny WebSocket: wyzwanie Ed25519, wznowienie lastEventId, pomijanie heartbeat, błędy przed gotowością (→ zapas SSE).
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generujPare, tekstWyzwania } from '../src/core/podpis.ts';
import { zBase64 } from '../src/core/kodowanie.ts';
import { adresWs, BladKanaluWs, uruchomKanalWs, type GniazdoWs } from '../src/core/ws.ts';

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
