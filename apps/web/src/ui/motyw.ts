// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Motyw: ciemny (domyślny, „premium”), jasny albo systemowy; zapis w localStorage. Atrybut data-theme na <html> (tokeny --too-*).
const KLUCZ = 'too-motyw';
const KLUCZ_TEKSTU = 'too-tekst';
const KLUCZ_RUCHU = 'too-ruch';
export type WyborMotywu = 'dark' | 'light' | 'system';
export type Motyw = 'light' | 'dark';

export function wczytajWybor(): WyborMotywu {
  let zapisany: string | null = null;
  try {
    zapisany = localStorage.getItem(KLUCZ);
  } catch {
    /* magazyn niedostępny */
  }
  return zapisany === 'light' || zapisany === 'dark' || zapisany === 'system' ? zapisany : 'dark';
}

function skutecznyMotyw(wybor: WyborMotywu): Motyw {
  if (wybor !== 'system') return wybor;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function wczytajMotyw(): Motyw {
  return skutecznyMotyw(wczytajWybor());
}

export function ustawWybor(wybor: WyborMotywu): Motyw {
  const motyw = skutecznyMotyw(wybor);
  document.documentElement.setAttribute('data-theme', motyw);
  try {
    localStorage.setItem(KLUCZ, wybor);
  } catch {
    /* magazyn niedostępny */
  }
  return motyw;
}

export function ustawMotyw(motyw: Motyw): void {
  ustawWybor(motyw);
}

export function przelaczMotyw(): Motyw {
  return ustawWybor(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
}

export function czyCiemny(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/** Rozmiar tekstu 100–200 % (skala całego interfejsu przez zmienną --app-skala, bo kroje w zestawie są w pikselach). */
export function wczytajRozmiarTekstu(): number {
  try {
    const w = Number(localStorage.getItem(KLUCZ_TEKSTU));
    if (w >= 100 && w <= 200) return w;
  } catch { /* magazyn niedostępny */ }
  return 100;
}

export function ustawRozmiarTekstu(procent: number): void {
  const p = Math.min(200, Math.max(100, Math.round(procent)));
  document.documentElement.style.setProperty('--app-skala', String(p / 100));
  try { localStorage.setItem(KLUCZ_TEKSTU, String(p)); } catch { /* magazyn niedostępny */ }
}

export function wczytajOgraniczRuch(): boolean {
  try { return localStorage.getItem(KLUCZ_RUCHU) === '1'; } catch { return false; }
}

export function ustawOgraniczRuch(wlaczony: boolean): void {
  document.documentElement.toggleAttribute('data-ruch-ograniczony', wlaczony);
  try { localStorage.setItem(KLUCZ_RUCHU, wlaczony ? '1' : '0'); } catch { /* magazyn niedostępny */ }
}

/** Przywraca zapisane ustawienia wyglądu przy starcie. */
export function zastosujWyglad(): void {
  ustawWybor(wczytajWybor());
  ustawRozmiarTekstu(wczytajRozmiarTekstu());
  ustawOgraniczRuch(wczytajOgraniczRuch());
}
