// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/signature.ts
// Responsibility:   Implements signature.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Podpisy żądań i wyzwań według decyzji „Uwierzytelnienie urządzeń” (Ed25519, WebCrypto). Klucz prywatny jest niewyeksportowywalny.
import { coreTime } from './time.ts';
import { toBase64, randomNonce, sha256Hex, toHex } from './encoding.ts';

export const REQUEST_PREFIX = 'DANACO-TOO-V1';
export const WS_PREFIX = 'DANACO-TOO-WS-V1';
export const REGISTRATION_IDENTIFIER = 'register';

export interface KeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

export function handlesEd25519(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.generateKey === 'function';
}

/** Generuje parę Ed25519; klucz prywatny nie podlega eksportowi (extractable = false). */
export async function generatePair(): Promise<KeyPair> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
  return { privateKey: pair.privateKey, publicKey: pair.publicKey };
}

export async function publicKeyBase64(publicKey: CryptoKey): Promise<string> {
  return toBase64(await crypto.subtle.exportKey('raw', publicKey));
}

/** To jest krótki odcisk klucza publicznego (16 znaków hex) do porównania na urządzeniu i po stronie rdzenia. */
export async function fingerprint(publicBase64: string): Promise<string> {
  const raw = Uint8Array.from(atob(publicBase64), (c) => c.charCodeAt(0));
  const hash = await sha256Hex(raw);
  return hash.slice(0, 16).replace(/(.{4})/g, '$1 ').trim();
}

export function requestText(
  method: string,
  target: string,
  hashBody: string,
  time: number,
  nonce: string,
  deviceId: string,
): string {
  return [REQUEST_PREFIX, method.toUpperCase(), target, hashBody, String(time), nonce, deviceId].join('\n');
}

export function challengeText(nonce: string, deviceId: string): string {
  return `${WS_PREFIX}\n${nonce}\n${deviceId}`;
}

export async function sign(privateKey: CryptoKey, text: string): Promise<string> {
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, new TextEncoder().encode(text));
  return toBase64(signature);
}

export interface SignatureHeaders {
  'X-Too-Device'?: string;
  'X-Too-Timestamp': string;
  'X-Too-Nonce': string;
  'X-Too-Signature': string;
}

/** Funkcja zwraca nagłówki podpisu żądania; przy rejestracji deviceId = „register” i brakuje nagłówka X-Too-Device. */
export async function signatureHeaders(
  privateKey: CryptoKey,
  method: string,
  target: string,
  body: string,
  deviceId: string,
  time: number = coreTime(),
  nonce: string = randomNonce(),
): Promise<SignatureHeaders> {
  const hash = await sha256Hex(body);
  const signature = await sign(privateKey, requestText(method, target, hash, time, nonce, deviceId));
  const headers: SignatureHeaders = {
    'X-Too-Timestamp': String(time),
    'X-Too-Nonce': nonce,
    'X-Too-Signature': signature,
  };
  if (deviceId !== REGISTRATION_IDENTIFIER) headers['X-Too-Device'] = deviceId;
  return headers;
}

export { toHex };

// Ta sekcja dotyczy tematu: Potwierdzenie działania krytycznego (docs/architecture/credential-store.md, rozdział „Potwierdzenie krytyczne (dodanie)”).

export const CONFIRMATION_PREFIX = 'DANACO-TOO-CONFIRM-V1';
export type ConfirmationMethod = 'biometric' | 'device_password';

/** Funkcja zwraca kanoniczny JSON: klucze posortowane, bez spacji, UTF-8 bez ucieczki znaków spoza ASCII (jak rdzeń: sort_keys, ensure_ascii=False). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const fields = Object.keys(record).filter((k) => record[k] !== undefined).sort();
    return `{${fields.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function confirmationText(deviceId: string, action: string, hashBody: string, time: number): string {
  return [CONFIRMATION_PREFIX, deviceId, action, hashBody, String(time)].join('\n');
}

export interface Confirmation {
  method: ConfirmationMethod;
  signedAt: number;
  signature: string;
}

/**
 * Czy platforma potwierdza działania krytyczne weryfikacją użytkownika (Windows Hello, biometria). W czystej przeglądarce
 * nie ma takiej weryfikacji, więc to `false` — klient nie składa wtedy `confirmation` po samym kliknięciu (metoda
 * `device_password` bez sprawdzenia hasła byłaby fałszywym dowodem). Aplikacja Windows podmienia ten moduł i ustawia `true`.
 */
export const NATIVE_CONFIRMATION = false;

/** Składa pole `confirmation`: podpis kluczem urządzenia nad działaniem i skrótem ciała bez tego pola. */
export async function composeConfirmation(
  privateKey: CryptoKey,
  deviceId: string,
  action: string,
  bodyWithoutConfirmation: Record<string, unknown>,
  method: ConfirmationMethod,
  time: number = coreTime(),
): Promise<Confirmation> {
  const hash = await sha256Hex(canonicalJson(bodyWithoutConfirmation));
  return { method: method, signedAt: time, signature: await sign(privateKey, confirmationText(deviceId, action, hash, time)) };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
