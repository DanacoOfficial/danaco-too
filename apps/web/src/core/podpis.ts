// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Podpisy żądań i wyzwań wg decyzji „Uwierzytelnienie urządzeń” (Ed25519, WebCrypto). Klucz prywatny jest niewyeksportowywalny.
import { czasRdzenia } from './czas.ts';
import { doBase64, losowyNonce, sha256Hex, naHex } from './kodowanie.ts';

export const PREFIKS_ZADANIA = 'DANACO-TOO-V1';
export const PREFIKS_WS = 'DANACO-TOO-WS-V1';
export const IDENTYFIKATOR_REJESTRACJI = 'register';

export interface ParaKluczy {
  prywatny: CryptoKey;
  publiczny: CryptoKey;
}

export function obslugujeEd25519(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.generateKey === 'function';
}

/** Generuje parę Ed25519; klucz prywatny nie podlega eksportowi (extractable = false). */
export async function generujPare(): Promise<ParaKluczy> {
  const para = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
  return { prywatny: para.privateKey, publiczny: para.publicKey };
}

export async function kluczPublicznyBase64(publiczny: CryptoKey): Promise<string> {
  return doBase64(await crypto.subtle.exportKey('raw', publiczny));
}

/** Krótki odcisk klucza publicznego (16 znaków hex) do porównania na urządzeniu i po stronie rdzenia. */
export async function odcisk(publicznyBase64: string): Promise<string> {
  const surowy = Uint8Array.from(atob(publicznyBase64), (c) => c.charCodeAt(0));
  const skrot = await sha256Hex(surowy);
  return skrot.slice(0, 16).replace(/(.{4})/g, '$1 ').trim();
}

export function tekstZadania(
  metoda: string,
  cel: string,
  skrotCiala: string,
  czas: number,
  nonce: string,
  deviceId: string,
): string {
  return [PREFIKS_ZADANIA, metoda.toUpperCase(), cel, skrotCiala, String(czas), nonce, deviceId].join('\n');
}

export function tekstWyzwania(nonce: string, deviceId: string): string {
  return `${PREFIKS_WS}\n${nonce}\n${deviceId}`;
}

export async function podpisz(prywatny: CryptoKey, tekst: string): Promise<string> {
  const podpis = await crypto.subtle.sign({ name: 'Ed25519' }, prywatny, new TextEncoder().encode(tekst));
  return doBase64(podpis);
}

export interface NaglowkiPodpisu {
  'X-Too-Device'?: string;
  'X-Too-Timestamp': string;
  'X-Too-Nonce': string;
  'X-Too-Signature': string;
}

/** Nagłówki podpisu żądania; przy rejestracji deviceId = „register” i brak nagłówka X-Too-Device. */
export async function naglowkiPodpisu(
  prywatny: CryptoKey,
  metoda: string,
  cel: string,
  cialo: string,
  deviceId: string,
  czas: number = czasRdzenia(),
  nonce: string = losowyNonce(),
): Promise<NaglowkiPodpisu> {
  const skrot = await sha256Hex(cialo);
  const podpis = await podpisz(prywatny, tekstZadania(metoda, cel, skrot, czas, nonce, deviceId));
  const naglowki: NaglowkiPodpisu = {
    'X-Too-Timestamp': String(czas),
    'X-Too-Nonce': nonce,
    'X-Too-Signature': podpis,
  };
  if (deviceId !== IDENTYFIKATOR_REJESTRACJI) naglowki['X-Too-Device'] = deviceId;
  return naglowki;
}

export { naHex };

// --- Potwierdzenie działania krytycznego (docs/architecture/credential-vault.md, rozdział „Potwierdzenie krytyczne (dodanie)”) ---

export const PREFIKS_POTWIERDZENIA = 'DANACO-TOO-CONFIRM-V1';
export type MetodaPotwierdzenia = 'biometric' | 'device_password';

/** Kanoniczny JSON: klucze posortowane, bez spacji, UTF-8 bez ucieczki znaków spoza ASCII (jak rdzeń: sort_keys, ensure_ascii=False). */
export function kanonicznyJson(wartosc: unknown): string {
  if (Array.isArray(wartosc)) return `[${wartosc.map(kanonicznyJson).join(',')}]`;
  if (wartosc !== null && typeof wartosc === 'object') {
    const obiekt = wartosc as Record<string, unknown>;
    const pola = Object.keys(obiekt).filter((k) => obiekt[k] !== undefined).sort();
    return `{${pola.map((k) => `${JSON.stringify(k)}:${kanonicznyJson(obiekt[k])}`).join(',')}}`;
  }
  return JSON.stringify(wartosc) ?? 'null';
}

export function tekstPotwierdzenia(deviceId: string, akcja: string, skrotCiala: string, czas: number): string {
  return [PREFIKS_POTWIERDZENIA, deviceId, akcja, skrotCiala, String(czas)].join('\n');
}

export interface Potwierdzenie {
  method: MetodaPotwierdzenia;
  signedAt: number;
  signature: string;
}

/**
 * Czy platforma potwierdza działania krytyczne weryfikacją użytkownika (Windows Hello, biometria). W czystej przeglądarce
 * nie ma takiej weryfikacji, więc to `false` — klient nie składa wtedy `confirmation` po samym kliknięciu (metoda
 * `device_password` bez sprawdzenia hasła byłaby fałszywym dowodem). Aplikacja Windows podmienia ten moduł i ustawia `true`.
 */
export const POTWIERDZENIE_NATYWNE = false;

/** Składa pole `confirmation`: podpis kluczem urządzenia nad działaniem i skrótem ciała bez tego pola. */
export async function zlozPotwierdzenie(
  prywatny: CryptoKey,
  deviceId: string,
  akcja: string,
  cialoBezPotwierdzenia: Record<string, unknown>,
  metoda: MetodaPotwierdzenia,
  czas: number = czasRdzenia(),
): Promise<Potwierdzenie> {
  const skrot = await sha256Hex(kanonicznyJson(cialoBezPotwierdzenia));
  return { method: metoda, signedAt: czas, signature: await podpisz(prywatny, tekstPotwierdzenia(deviceId, akcja, skrot, czas)) };
}
