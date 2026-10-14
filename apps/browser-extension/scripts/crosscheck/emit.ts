// Emituje podpisane żądanie, wyzwanie i klucz publiczny prawdziwym kodem rozszerzenia (do weryfikacji przez auth.py rdzenia).
import { memoryWrapStore, createDeviceKey, loadSigner } from '../../src/lib/vault.ts';
import { requestText, signChallenge, signedHeaders } from '../../src/lib/signing.ts';

const wrap = memoryWrapStore();
const { publicKey, sealed } = await createDeviceKey(wrap);
const signer = await loadSigner(wrap, sealed);
const body = JSON.stringify({ title: 'Przeglądarka' });
const timestamp = 1760000000;
const headers = await signedHeaders(signer, 'POST', '/api/rozmowy', body, 'dev-cross', () => timestamp);
console.log(JSON.stringify({
  publicKey, body, timestamp, nonce: headers['X-Too-Nonce'], signature: headers['X-Too-Signature'],
  text: await requestText('POST', '/api/rozmowy', body, timestamp, headers['X-Too-Nonce']!, 'dev-cross'),
  challengeNonce: 'NONCE-ABCDEFGHIJKLMNOP',
  challengeSignature: await signChallenge(signer, 'NONCE-ABCDEFGHIJKLMNOP', 'dev-cross'),
}));
