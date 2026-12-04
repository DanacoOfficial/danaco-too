// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Podmiana modułu apps/web/src/core/signature.ts w aplikacji Windows (wtyczka `podmiana-modulow-web` w vite.config.ts).
// Klucz Ed25519 nie żyje w WebCrypto webview, tylko w Rust: jest zapisany w Menedżerze poświadczeń Windows i nigdy nie
// trafia do JavaScriptu. Interfejs dostaje nieprzezroczyste uchwyty zamiast CryptoKey, a podpis wykonuje polecenie
// `podpisz_tekst` (Rust przyjmuje wyłącznie teksty protokołu: żądanie i wyzwanie WS). Potwierdzenia działań krytycznych
// (`confirmation`) składa osobne polecenie `podpisz_potwierdzenie`: Rust sam liczy skrót ciała, żąda zgody Windows Hello
// i dopiero wtedy podpisuje — interfejs nie podpisze potwierdzenia bez weryfikacji użytkownika.
// Pozostałe funkcje (teksty do podpisu, kanoniczny JSON, odcisk) pochodzą bez zmian z klienta webowego.
import { invoke } from '@tauri-apps/api/core';
import { losowyNonce, sha256Hex } from '../../../web/src/core/encoding.ts';
import { czasRdzenia } from './time.ts';
import {
  IDENTYFIKATOR_REJESTRACJI, tekstZadania,
  type MetodaPotwierdzenia, type NaglowkiPodpisu, type ParaKluczy, type Potwierdzenie,
} from '../../../web/src/core/signature.ts';

export * from '../../../web/src/core/signature.ts';

/** Uchwyt klucza z Menedżera poświadczeń — w miejscu CryptoKey; nie zawiera materiału klucza. */
function uchwyt(type: 'private' | 'public'): CryptoKey {
  return Object.freeze({ type, extractable: false, algorithm: { name: 'Ed25519' }, usages: type === 'private' ? ['sign'] : ['verify'], magazyn: 'menedzer-poswiadczen' }) as unknown as CryptoKey;
}

export const UCHWYT_PRYWATNY = uchwyt('private');
export const UCHWYT_PUBLICZNY = uchwyt('public');

/** Aplikacja Windows potwierdza działania krytyczne weryfikacją użytkownika (Windows Hello) w warstwie natywnej. */
export const POTWIERDZENIE_NATYWNE = true;

export function obslugujeEd25519(): boolean {
  return true;
}

/** Tworzy (albo wczytuje istniejący) klucz urządzenia w Menedżerze poświadczeń. */
export async function generujPare(): Promise<ParaKluczy> {
  await invoke<string>('klucz_utworz');
  return { prywatny: UCHWYT_PRYWATNY, publiczny: UCHWYT_PUBLICZNY };
}

export async function kluczPublicznyBase64(_publiczny: CryptoKey): Promise<string> {
  return invoke<string>('klucz_utworz');
}

export async function podpisz(_prywatny: CryptoKey, tekst: string): Promise<string> {
  return invoke<string>('podpisz_tekst', { tekst });
}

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
  const naglowki: NaglowkiPodpisu = { 'X-Too-Timestamp': String(czas), 'X-Too-Nonce': nonce, 'X-Too-Signature': podpis };
  if (deviceId !== IDENTYFIKATOR_REJESTRACJI) naglowki['X-Too-Device'] = deviceId;
  return naglowki;
}

/**
 * Potwierdzenie działania krytycznego przez Rust (Windows Hello). Sygnatura jak w kliencie webowym, ale deviceId, czas
 * i metodę (`biometric` przy Windows Hello) wyznacza warstwa natywna — argumenty `deviceId`, `metoda` i `czas` są pomijane,
 * żeby interfejs nie mógł wymusić innej metody ani podpisać cudzego identyfikatora.
 */
export async function zlozPotwierdzenie(
  _prywatny: CryptoKey,
  _deviceId: string,
  akcja: string,
  cialoBezPotwierdzenia: Record<string, unknown>,
  _metoda?: MetodaPotwierdzenia,
  _czas?: number,
): Promise<Potwierdzenie> {
  return invoke<Potwierdzenie>('podpisz_potwierdzenie', { akcja, cialo: cialoBezPotwierdzenia });
}
