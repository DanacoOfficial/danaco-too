// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/signature.ts
// Responsibility:   Implements signature.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Podmiana modułu apps/web/src/core/signature.ts w aplikacji Windows (wtyczka `web-module-substitution` w vite.config.ts).
// Klucz Ed25519 nie żyje w WebCrypto webview, tylko w Rust: jest zapisany w Menedżerze poświadczeń Windows i nigdy nie
// trafia do JavaScriptu. Interfejs dostaje nieprzezroczyste uchwyty zamiast CryptoKey, a podpis wykonuje polecenie
// `sign_text` (Rust przyjmuje wyłącznie teksty protokołu: żądanie i wyzwanie WS). Potwierdzenia działań krytycznych
// (`confirmation`) składa osobne polecenie `sign_confirmation`: Rust sam liczy skrót ciała, żąda zgody Windows Hello
// i dopiero wtedy podpisuje — interfejs nie podpisze potwierdzenia bez weryfikacji użytkownika.
// Pozostałe funkcje (teksty do podpisu, kanoniczny JSON, odcisk) pochodzą bez zmian z klienta webowego.
import { invoke } from '@tauri-apps/api/core';
import { randomNonce, sha256Hex } from '../../../web/src/core/encoding.ts';
import { coreTime } from './time.ts';
import {
  REGISTRATION_IDENTIFIER, requestText,
  type ConfirmationMethod, type SignatureHeaders, type KeyPair, type Confirmation,
} from '../../../web/src/core/signature.ts';

export * from '../../../web/src/core/signature.ts';

/** Uchwyt klucza z Menedżera poświadczeń — w miejscu CryptoKey; nie zawiera materiału klucza. */
function handle(type: 'private' | 'public'): CryptoKey {
  return Object.freeze({ type, extractable: false, algorithm: { name: 'Ed25519' }, usages: type === 'private' ? ['sign'] : ['verify'], store: 'credential-manager' }) as unknown as CryptoKey;
}

export const PRIVATE_HANDLE = handle('private');
export const PUBLIC_HANDLE = handle('public');

/** Aplikacja Windows potwierdza działania krytyczne weryfikacją użytkownika (Windows Hello) w warstwie natywnej. */
export const NATIVE_CONFIRMATION = true;

export function handlesEd25519(): boolean {
  return true;
}

/** Tworzy (albo wczytuje istniejący) klucz urządzenia w Menedżerze poświadczeń. */
export async function generatePair(): Promise<KeyPair> {
  await invoke<string>('key_create');
  return { privateKey: PRIVATE_HANDLE, publicKey: PUBLIC_HANDLE };
}

export async function publicKeyBase64(_public: CryptoKey): Promise<string> {
  return invoke<string>('key_create');
}

export async function sign(_private: CryptoKey, text: string): Promise<string> {
  return invoke<string>('sign_text', { text });
}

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
  const headers: SignatureHeaders = { 'X-Too-Timestamp': String(time), 'X-Too-Nonce': nonce, 'X-Too-Signature': signature };
  if (deviceId !== REGISTRATION_IDENTIFIER) headers['X-Too-Device'] = deviceId;
  return headers;
}

/**
 * Potwierdzenie działania krytycznego przez Rust (Windows Hello). Sygnatura jak w kliencie webowym, ale deviceId, czas
 * i metodę (`biometric` przy Windows Hello) wyznacza warstwa natywna — argumenty `deviceId`, `method` i `time` są pomijane,
 * żeby interfejs nie mógł wymusić innej metody ani podpisać cudzego identyfikatora.
 */
export async function composeConfirmation(
  _private: CryptoKey,
  _deviceId: string,
  action: string,
  bodyWithoutConfirmation: Record<string, unknown>,
  _method?: ConfirmationMethod,
  _time?: number,
): Promise<Confirmation> {
  return invoke<Confirmation>('sign_confirmation', { action, body: bodyWithoutConfirmation });
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
