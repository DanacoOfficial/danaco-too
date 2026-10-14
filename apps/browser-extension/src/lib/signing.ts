/** Podpisy żądań i wyzwań rdzenia (ADR-12; format zgodny z services/core auth.py). */
import { randomToken, toBase64, toHex, utf8 } from './bytes.ts';

export const REQUEST_PREFIX = 'DANACO-TOO-V1';
export const WS_PREFIX = 'DANACO-TOO-WS-V1';
export const REGISTER_DEVICE_ID = 'register';

export interface Signer {
  /** Podpis Ed25519 (Base64) nad podanymi bajtami. */
  sign(message: Uint8Array): Promise<string>;
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer>): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

export async function requestText(
  method: string, target: string, body: string, timestamp: number, nonce: string, deviceId: string,
): Promise<string> {
  const bodyHash = await sha256Hex(utf8(body));
  return [REQUEST_PREFIX, method.toUpperCase(), target, bodyHash, String(timestamp), nonce, deviceId].join('\n');
}

export function challengeText(nonce: string, deviceId: string): string {
  return `${WS_PREFIX}\n${nonce}\n${deviceId}`;
}

export async function signedHeaders(
  signer: Signer, method: string, target: string, body: string, deviceId: string,
  now: () => number = () => Math.floor(Date.now() / 1000),
): Promise<Record<string, string>> {
  const timestamp = now();
  const nonce = randomToken(18);
  const text = await requestText(method, target, body, timestamp, nonce, deviceId);
  return {
    'X-Too-Device': deviceId,
    'X-Too-Timestamp': String(timestamp),
    'X-Too-Nonce': nonce,
    'X-Too-Signature': await signer.sign(utf8(text)),
  };
}

export async function signChallenge(signer: Signer, nonce: string, deviceId: string): Promise<string> {
  return signer.sign(utf8(challengeText(nonce, deviceId)));
}

/** Podpisujący kluczem WebCrypto Ed25519 (niewyeksportowywalnym w użyciu). */
export function cryptoKeySigner(key: CryptoKey): Signer {
  return {
    async sign(message) {
      return toBase64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, message as BufferSource)));
    },
  };
}
