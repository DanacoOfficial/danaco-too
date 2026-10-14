import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toBase64, utf8 } from '../../src/lib/bytes.ts';
import { challengeText, requestText, signChallenge, signedHeaders, sha256Hex } from '../../src/lib/signing.ts';
import { createDeviceKey, forgetDevice, loadSigner, memoryState, memoryWrapStore } from '../../src/lib/vault.ts';
import { verifyEd25519 } from './helpers.ts';

test('sha256 pustego ciała zgodny z wartością wzorcową', async () => {
  assert.equal(await sha256Hex(utf8('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('tekst żądania ma układ DANACO-TOO-V1 z auth.py', async () => {
  const text = await requestText('post', '/api/rozmowy', '{}', 1760000000, 'N'.repeat(20), 'dev-1');
  const lines = text.split('\n');
  assert.equal(lines.length, 7);
  assert.deepEqual([lines[0], lines[1], lines[2], lines[4], lines[6]], ['DANACO-TOO-V1', 'POST', '/api/rozmowy', '1760000000', 'dev-1']);
  assert.equal(lines[3], await sha256Hex(utf8('{}')));
});

test('klucz urządzenia: szyfrogram w storage, podpis weryfikuje się kluczem publicznym', async () => {
  const wrap = memoryWrapStore();
  const { publicKey, sealed } = await createDeviceKey(wrap);
  assert.equal(Buffer.from(publicKey, 'base64').length, 32);
  const signer = await loadSigner(wrap, sealed);
  const headers = await signedHeaders(signer, 'GET', '/api/stan', '', 'dev-9', () => 1760000123);
  const text = await requestText('GET', '/api/stan', '', 1760000123, headers['X-Too-Nonce']!, 'dev-9');
  assert.ok(await verifyEd25519(publicKey, text, headers['X-Too-Signature']!));
  assert.match(headers['X-Too-Nonce']!, /^[A-Za-z0-9_-]{16,64}$/);

  const challenge = await signChallenge(signer, 'nonce-abc', 'dev-9');
  assert.ok(await verifyEd25519(publicKey, challengeText('nonce-abc', 'dev-9'), challenge));
  assert.ok(!(await verifyEd25519(publicKey, challengeText('inny', 'dev-9'), challenge)));
});

test('szyfrogram nie zawiera surowego klucza PKCS#8 i nie odszyfruje się innym kluczem opakowującym', async () => {
  const wrap = memoryWrapStore();
  const { sealed } = await createDeviceKey(wrap);
  const raw = Buffer.from(sealed.data, 'base64');
  assert.ok(raw.length > 48, 'PKCS#8 Ed25519 (48 B) + tag GCM');
  assert.ok(!raw.subarray(0, 16).equals(Buffer.from('302e020100300506032b657004220420', 'hex')), 'brak nagłówka PKCS#8 jawnym tekstem');
  const other = memoryWrapStore();
  await createDeviceKey(other); // inny klucz opakowujący
  await assert.rejects(() => loadSigner(other, sealed));
});

test('klucz opakowujący jest niewyeksportowywalny', async () => {
  const wrap = memoryWrapStore();
  await createDeviceKey(wrap);
  const key = (await wrap.get())!;
  assert.equal(key.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey('raw', key));
});

test('forgetDevice usuwa stan i klucz opakowujący', async () => {
  const wrap = memoryWrapStore();
  const state = memoryState();
  await createDeviceKey(wrap);
  await state.set('device', { deviceId: 'x' });
  await forgetDevice(state, wrap);
  assert.equal(await state.get('device'), undefined);
  assert.equal(await wrap.get(), undefined);
  assert.equal(toBase64(new Uint8Array([1])), 'AQ==');
});
