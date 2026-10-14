// Podmiana modułu apps/web/src/core/podpis.ts w aplikacji Windows (wtyczka `podmiana-modulow-web` w vite.config.ts).
// Klucz Ed25519 nie żyje w WebCrypto webview, tylko w Rust: jest zapisany w Menedżerze poświadczeń Windows i nigdy nie
// trafia do JavaScriptu. Interfejs dostaje nieprzezroczyste uchwyty zamiast CryptoKey, a podpis wykonuje polecenie
// `podpisz_tekst` (Rust przyjmuje wyłącznie teksty protokołu: żądanie, wyzwanie WS, potwierdzenie).
// Pozostałe funkcje (teksty do podpisu, kanoniczny JSON, odcisk) pochodzą bez zmian z klienta webowego.
import { invoke } from '@tauri-apps/api/core';
import { losowyNonce, sha256Hex } from '../../../web/src/core/kodowanie.ts';
import { czasRdzenia } from './czas.ts';
import {
  IDENTYFIKATOR_REJESTRACJI, kanonicznyJson, tekstPotwierdzenia, tekstZadania,
  type MetodaPotwierdzenia, type NaglowkiPodpisu, type ParaKluczy, type Potwierdzenie,
} from '../../../web/src/core/podpis.ts';

export * from '../../../web/src/core/podpis.ts';

/** Uchwyt klucza z Menedżera poświadczeń — w miejscu CryptoKey; nie zawiera materiału klucza. */
function uchwyt(type: 'private' | 'public'): CryptoKey {
  return Object.freeze({ type, extractable: false, algorithm: { name: 'Ed25519' }, usages: type === 'private' ? ['sign'] : ['verify'], magazyn: 'menedzer-poswiadczen' }) as unknown as CryptoKey;
}

export const UCHWYT_PRYWATNY = uchwyt('private');
export const UCHWYT_PUBLICZNY = uchwyt('public');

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
