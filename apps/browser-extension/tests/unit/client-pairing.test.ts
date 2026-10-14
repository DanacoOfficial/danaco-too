import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CoreClient, wsUrl } from '../../src/lib/core-client.ts';
import { corePaths, mockCorePaths } from '../../src/lib/paths.ts';
import { isValidPairingCode, normalizePairingCode, pairDevice, PairingError } from '../../src/lib/pairing.ts';
import { challengeText } from '../../src/lib/signing.ts';
import { createDeviceKey, loadSigner, memoryState, memoryWrapStore } from '../../src/lib/vault.ts';
import { FakeWebSocket, tick, verifyEd25519 } from './helpers.ts';

async function makeClient(extra: Partial<ConstructorParameters<typeof CoreClient>[0]> = {}) {
  FakeWebSocket.instances = [];
  const wrap = memoryWrapStore();
  const { publicKey, sealed } = await createDeviceKey(wrap);
  const signer = await loadSigner(wrap, sealed);
  const client = new CoreClient({
    origin: 'https://too.example', deviceId: 'dev-1', signer, paths: corePaths,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket, challengeGraceMs: 30, reconnectDelaysMs: [5], ...extra,
  });
  return { client, publicKey };
}

test('adres WebSocket: https→wss, http→ws', () => {
  assert.equal(wsUrl('https://too.example', '/ws'), 'wss://too.example/ws');
  assert.equal(wsUrl('http://127.0.0.1:18491', '/v1/ws'), 'ws://127.0.0.1:18491/v1/ws');
});

test('WS: wyzwanie → auth.response z poprawnym podpisem → stream.ready → rozmowa', async () => {
  const { client, publicKey } = await makeClient();
  const states: string[] = [];
  const chunks: string[] = [];
  client.on('state', (s) => states.push(s));
  client.on('chunk', (c) => chunks.push(c.text));
  let ended = '';
  client.on('end', (e) => { ended = e.reason; });
  client.connect();
  await tick();
  const ws = FakeWebSocket.instances[0]!;
  assert.equal(ws.url, 'wss://too.example/ws');
  ws.serverSend({ type: 'auth.challenge', id: '1', sessionId: 'system', payload: { nonce: 'NONCE-XYZ' }, status: 'ok', timestamp: '' });
  await tick(20);
  const reply = JSON.parse(ws.sent[0]!);
  assert.equal(reply.type, 'auth.response');
  assert.equal(reply.payload.deviceId, 'dev-1');
  assert.ok(await verifyEd25519(publicKey, challengeText('NONCE-XYZ', 'dev-1'), reply.payload.signature));
  assert.throws(() => client.sendChat('c1', 'za wcześnie'));
  ws.serverSend({ type: 'stream.ready', id: '2', sessionId: 'system', payload: {}, status: 'ok', timestamp: '', seq: 7 });
  assert.equal(client.state, 'ready');
  const id = client.sendChat('c1', 'Cześć');
  const sent = JSON.parse(ws.sent[1]!);
  assert.deepEqual([sent.type, sent.id, sent.payload], ['chat.message', id, { conversationId: 'c1', text: 'Cześć' }]);
  ws.serverSend({ type: 'chat.chunk', id: '3', sessionId: 'c1', payload: { conversationId: 'c1', index: 0, text: 'Dzień ' }, status: 'ok', timestamp: '' });
  ws.serverSend({ type: 'chat.end', id: '4', sessionId: 'c1', payload: { conversationId: 'c1', reason: 'complete', chunks: 1 }, status: 'ok', timestamp: '' });
  assert.deepEqual([chunks, ended], [['Dzień '], 'complete']);
  assert.ok(states.includes('connecting') && states.includes('ready'));
  client.close();
});

test('WS: brak wyzwania (atrapa rdzenia) → gotowość po krótkim oczekiwaniu', async () => {
  const { client } = await makeClient();
  client.connect();
  await tick(80);
  assert.equal(client.state, 'ready');
  client.close();
});

test('WS: zamknięcie 4403 = urządzenie odwołane (bez ponawiania), inne = ponowienie', async () => {
  const { client } = await makeClient();
  client.connect();
  await tick();
  FakeWebSocket.instances[0]!.serverClose(4403);
  assert.equal(client.state, 'revoked');
  client.close();
  const second = await makeClient();
  second.client.connect();
  await tick();
  FakeWebSocket.instances[0]!.serverClose(1006);
  assert.equal(second.client.state, 'reconnecting');
  await tick(30);
  assert.equal(FakeWebSocket.instances.length, 2);
  second.client.close();
});

test('parowanie: kod, podpis dowodu posiadania i zapis rekordu urządzenia', async () => {
  assert.equal(normalizePairingCode(' abcd-efgh jk '), 'ABCDEFGHJK');
  assert.ok(isValidPairingCode('abcd-efghjk'));
  assert.ok(!isValidPairingCode('ABCDEFGH01'), 'cyfry 0 i 1 poza alfabetem kodu');
  const state = memoryState();
  const wrap = memoryWrapStore();
  let captured: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    captured = { url, init };
    return new Response(JSON.stringify({ deviceId: 'dev-77', level: 'browser', contractVersion: '0.2.0' }), { status: 201 });
  }) as unknown as typeof fetch;
  const record = await pairDevice('https://too.example', 'abcd-efghjk', 'Chrome w pracy', { state, wrapStore: wrap, fetchImpl });
  assert.equal(record.deviceId, 'dev-77');
  assert.equal(captured?.url, 'https://too.example/api/urzadzenia/rejestracja');
  const body = JSON.parse(String(captured?.init.body));
  assert.deepEqual([body.pairingCode, body.deviceType, body.deviceName], ['ABCDEFGHJK', 'browser', 'Chrome w pracy']);
  const h = captured?.init.headers as Record<string, string>;
  assert.equal(h['X-Too-Device'], 'register');
  const { requestText } = await import('../../src/lib/signing.ts');
  const text = await requestText('POST', corePaths.register, String(captured?.init.body), Number(h['X-Too-Timestamp']), h['X-Too-Nonce']!, 'register');
  assert.ok(await verifyEd25519(body.publicKey, text, h['X-Too-Signature']!));
  assert.deepEqual(await state.get('device'), record);
});

test('parowanie: błąd rdzenia (koperta błędu) i zły kod', async () => {
  const state = memoryState();
  const wrap = memoryWrapStore();
  const fetchImpl = (async () => new Response(JSON.stringify({
    type: 'error', status: 'error', payload: { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy.' },
  }), { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(
    () => pairDevice('https://too.example', 'ABCDEFGHJK', 'x', { state, wrapStore: wrap, fetchImpl, paths: mockCorePaths }),
    (e: unknown) => e instanceof PairingError && e.code === 'E_PAIRING_CODE_INVALID',
  );
  await assert.rejects(() => pairDevice('https://too.example', 'krótki', 'x', { state, wrapStore: wrap, fetchImpl }), PairingError);
  assert.equal(await state.get('device'), undefined);
});
