// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Tożsamość urządzenia i klient rdzenia — ten sam kod co klient webowy (apps/web/src/core): podpisy Ed25519, trasy /api, kanał /ws.
import { KlientRdzenia } from '../../../web/src/core/client.ts';
import { MagazynIndexedDb, type Magazyn, type Tozsamosc } from '../../../web/src/core/storage.ts';
import { generujPare, kluczPublicznyBase64, obslugujeEd25519 } from '../../../web/src/core/signature.ts';
import { KLUCZ_OCZEKUJACYCH } from './oczekujace.ts';
import { KLUCZ_STARTU_GLOSU, KLUCZ_ZGODY_GLOSU } from './sygnaly.ts';
import { RDZEN } from './srodowisko.ts';

export { BladRdzenia, KlientRdzenia } from '../../../web/src/core/client.ts';
export type { Tozsamosc } from '../../../web/src/core/storage.ts';

export function utworzKlienta(rdzen: string = RDZEN): KlientRdzenia {
  return new KlientRdzenia(rdzen);
}

export const magazyn: Magazyn = new MagazynIndexedDb();

export async function wczytajTozsamosc(): Promise<Tozsamosc | null> {
  try {
    const t = await magazyn.wczytaj();
    return t?.deviceId ? t : null;
  } catch {
    return null;
  }
}

export function ustawTozsamosc(klient: KlientRdzenia, t: Tozsamosc): void {
  klient.ustawTozsamosc({ deviceId: t.deviceId!, prywatny: t.klucze.prywatny });
}

/** Logowanie = sparowanie tej przeglądarki kodem jednorazowym (klucz Ed25519 niewyeksportowywalny, w IndexedDB rozszerzenia). */
export async function zaloguj(klient: KlientRdzenia, kod: string, nazwa: string): Promise<Tozsamosc> {
  if (!obslugujeEd25519()) throw new Error('Ta przeglądarka nie obsługuje podpisów Ed25519 (wymagany Chrome 137+ albo Firefox 140+).');
  let t = await magazyn.wczytaj().catch(() => null);
  if (!t) {
    const klucze = await generujPare();
    t = { klucze, kluczPubliczny: await kluczPublicznyBase64(klucze.publiczny), utworzono: new Date().toISOString() };
    await magazyn.zapisz(t);
  }
  const wynik = await klient.zarejestruj(kod.replace(/[\s-]/g, '').toUpperCase(), nazwa, t.kluczPubliczny, t.klucze.prywatny);
  t = { ...t, deviceId: wynik.deviceId, nazwa, poziom: wynik.level };
  await magazyn.zapisz(t);
  ustawTozsamosc(klient, t);
  return t;
}

export async function wyloguj(): Promise<void> {
  await magazyn.usun().catch(() => undefined);
  await chrome.storage.local.remove('too-rozmowa').catch(() => undefined);
  // storage.session: osierocone zlecenie „zapytaj o stronę” i sygnały głosu nie mogą przejść do następnej sesji/logowania.
  await chrome.storage.session.remove([KLUCZ_OCZEKUJACYCH, KLUCZ_STARTU_GLOSU, KLUCZ_ZGODY_GLOSU]).catch(() => undefined);
}

export function proponowanaNazwa(): string {
  const ua = navigator.userAgent;
  const przegladarka = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : 'Przeglądarka';
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `Rozszerzenie · ${przegladarka}${system ? ` · ${system}` : ''}`;
}
