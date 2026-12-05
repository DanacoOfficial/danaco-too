// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Walidacja pól i stanów formularzy klienta web. Komunikaty: TEKST.walidacja (eksport do contracts/schemas/text-pl.json).
// Stan błędu korzysta z istniejących klas zestawu (`too-pole--blad`, `too-pole__komunikat`) — bez nowych stylów.
// Zasady: błąd pokazywany po opuszczeniu pola albo po próbie wysłania (nie w trakcie pierwszego wpisywania);
// po poprawieniu błąd znika na bieżąco; pole błędne ma aria-invalid i komunikat w aria-describedby;
// przy wysyłce ognisko trafia na pierwsze błędne pole, a podsumowanie jest ogłaszane (role="alert").
import { liczebnik, t, TEKST } from '../text/pl.ts';
import { rozwiniecie, sygnalBledu } from './motion.ts';

const W = TEKST.walidacja;

export type Regula = (wartosc: string) => string | null;
type Pole = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// --- reguły (czyste funkcje; zwracają komunikat albo null) ---
export const wymagane: Regula = (w) => (w.length === 0 ? W.wymagane : w.trim().length === 0 ? W.tylkoSpacje : null);
export const wymaganyWybor: Regula = (w) => (w ? null : W.wymaganeWybor);

export function dlugosc(min: number, max: number): Regula {
  return (w) => {
    const ile = [...w.trim()].length;
    if (ile === 0) return null;
    if (ile < min) return t(W.zaKrotkie, { liczba: liczebnik(min, W.znaki) });
    if (ile > max) return t(W.zaDlugie, { liczba: liczebnik(max, W.znaki), ile });
    return null;
  };
}

export function liczbaZZakresu(min: number, max: number, komunikat?: string): Regula {
  return (w) => {
    const s = w.trim();
    if (!s) return null;
    if (!/^\d+$/.test(s)) return komunikat ?? W.liczba;
    const n = Number(s);
    return n >= min && n <= max ? null : (komunikat ?? t(W.zakres, { min, max }));
  };
}

export const port: Regula = liczbaZZakresu(1, 65535, W.port);

const WZORZEC_HOSTA = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const WZORZEC_IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const WZORZEC_IPV6 = /^[0-9a-f:]+$/i;
export const host: Regula = (w) => {
  const s = w.trim();
  if (!s) return null;
  if (WZORZEC_IPV4.test(s) || (s.includes(':') && WZORZEC_IPV6.test(s))) return null;
  return /^\d+(\.\d+)*$/.test(s) || !WZORZEC_HOSTA.test(s) ? W.host : null;
};

export const nazwaKonta: Regula = (w) => (!w.trim() || /^[\p{L}\p{N}._@+-]+$/u.test(w.trim()) ? null : W.nazwaKonta);
export const aliasSsh: Regula = (w) => (!w.trim() || /^[A-Za-z0-9._-]+$/.test(w.trim()) ? null : W.aliasSsh);
export const kluczPrywatny: Regula = (w) =>
  !w.trim() || /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]+-----END [A-Z0-9 ]*PRIVATE KEY-----/.test(w.trim()) ? null : W.kluczPrywatny;
export function haslo(min: number): Regula {
  return (w) => (!w || w.length >= min ? null : t(W.haslo, { liczba: liczebnik(min, W.znaki) }));
}

/** Kod parowania: 10 znaków A–Z i 0–9 po usunięciu spacji i myślników (wielkość liter bez znaczenia). */
export function czystyKodParowania(w: string): string {
  return w.replace(/[\s-]/g, '').toUpperCase();
}
export const kodParowania: Regula = (w) => {
  const k = czystyKodParowania(w);
  if (!k) return null;
  if (!/^[A-Z0-9]+$/.test(k)) return W.kodParowaniaZnaki;
  return k.length === 10 ? null : W.kodParowania;
};

/** Pierwszy komunikat spośród reguł (kolejność ma znaczenie: najpierw „wymagane”). */
export function sprawdz(wartosc: string, reguly: readonly Regula[]): string | null {
  for (const r of reguly) {
    const k = r(wartosc);
    if (k) return k;
  }
  return null;
}

// --- stan pola w DOM ---
/** Klasy pola: domyślnie zestaw klienta web; rozszerzenie przeglądarki ma własne (`pole`, `pole__opis`, `pole--blad`). */
export interface KlasyPola { pole: string; komunikat: string; blad: string }
export const KLASY_WEB: KlasyPola = { pole: 'too-pole', komunikat: 'too-pole__komunikat', blad: 'too-pole--blad' };
let klasy: KlasyPola = KLASY_WEB;
/** Ustawia klasy pól dla całego klienta (wywołanie raz przy starcie, np. w rozszerzeniu). */
export function ustawKlasyPola(k: KlasyPola): void { klasy = k; }

interface StanPola { opisPierwotny: string | null; dotkniete: boolean }
const stany = new WeakMap<Pole, StanPola>();

/** Stan pola tworzony przy pierwszym kontakcie: zapamiętuje opis pierwotny (podpowiedź pod polem), zanim zastąpi go błąd. */
function stanPola(pole: Pole): StanPola {
  let stan = stany.get(pole);
  if (!stan) {
    const el = pole.closest(`.${klasy.pole}`)?.querySelector<HTMLElement>(`:scope > .${klasy.komunikat}`);
    stan = { opisPierwotny: el && !el.hidden && el.textContent ? el.textContent : null, dotkniete: false };
    stany.set(pole, stan);
  }
  return stan;
}

function komunikatPola(pole: Pole): HTMLElement | null {
  const blok = pole.closest(`.${klasy.pole}`);
  if (!blok) return null;
  let el = blok.querySelector<HTMLElement>(`:scope > .${klasy.komunikat}`);
  if (!el) {
    el = document.createElement('span');
    el.className = klasy.komunikat;
    el.id = `${pole.id || 'pole'}-walidacja`;
    el.hidden = true;
    blok.append(el);
  }
  if (!el.id) el.id = `${pole.id || 'pole'}-opis`;
  const opisy = new Set((pole.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
  opisy.add(el.id);
  pole.setAttribute('aria-describedby', [...opisy].join(' '));
  return el;
}

/** Ustawia albo zdejmuje stan błędu pola (`null` = poprawne). Przywraca opis pierwotny pola po poprawieniu. */
export function ustawBlad(pole: Pole, komunikat: string | null, opcje: { sygnal?: boolean } = {}): void {
  const blok = pole.closest(`.${klasy.pole}`);
  const stan = stanPola(pole);
  const el = komunikatPola(pole);
  const byl = blok?.classList.contains(klasy.blad) ?? false;
  blok?.classList.toggle(klasy.blad, komunikat !== null);
  if (komunikat) pole.setAttribute('aria-invalid', 'true');
  else pole.removeAttribute('aria-invalid');
  if (!el) return;
  if (komunikat) {
    el.hidden = false;
    if (el.textContent !== komunikat) {
      el.textContent = komunikat;
      if (!byl) rozwiniecie(el);
    }
    if (opcje.sygnal) sygnalBledu(pole);
  } else if (stan.opisPierwotny !== null) {
    el.textContent = stan.opisPierwotny;
    el.hidden = false;
  } else {
    el.textContent = '';
    el.hidden = true;
  }
}

export type MapaRegul = Record<string, readonly Regula[]>;

export interface Walidator {
  /** Sprawdza wszystkie pola; przy błędach ustawia stany, ognisko na pierwszym i podsumowanie. Zwraca `true`, gdy poprawne. */
  sprawdzWszystko(): boolean;
  /** Sprawdza jedno pole (np. po zmianie zależnej). */
  sprawdzPole(id: string): boolean;
  /** Czyści stany błędów (np. po anulowaniu formularza). */
  wyczysc(): void;
  odlacz(): void;
}

/**
 * Podłącza walidację do formularza: `mapa` — identyfikator pola → reguły. Pola nieobecne albo ukryte (`hidden` u przodka)
 * są pomijane. `podsumowanie` — element z role="alert" na komunikat zbiorczy (opcjonalnie).
 */
export function podlaczWalidacje(formularz: HTMLElement, mapa: MapaRegul | (() => MapaRegul), podsumowanie?: HTMLElement | null): Walidator {
  const reguly = (): MapaRegul => (typeof mapa === 'function' ? mapa() : mapa);
  const pole = (id: string): Pole | null => formularz.querySelector<Pole>(`#${CSS.escape(id)}`);
  const widoczne = (p: Pole): boolean => !p.closest('[hidden]') && !p.disabled;

  function sprawdzPole(id: string, sygnal = false): boolean {
    const p = pole(id);
    const r = reguly()[id];
    if (!p || !r || !widoczne(p)) return true;
    const k = sprawdz(p.value, r);
    ustawBlad(p, k, { sygnal });
    return k === null;
  }

  const poWyjsciu = (z: Event): void => {
    const p = z.target as Pole;
    if (!p.id || !(p.id in reguly())) return;
    stanPola(p).dotkniete = true;
    if (p.value !== '') sprawdzPole(p.id);
  };
  const przyWpisywaniu = (z: Event): void => {
    const p = z.target as Pole;
    if (!p.id || !(p.id in reguly())) return;
    // po pierwszym błędzie pole sprawdza się na bieżąco, żeby komunikat zniknął zaraz po poprawieniu
    if (p.getAttribute('aria-invalid') === 'true' || stany.get(p)?.dotkniete) sprawdzPole(p.id);
  };
  formularz.addEventListener('focusout', poWyjsciu);
  formularz.addEventListener('input', przyWpisywaniu);
  formularz.addEventListener('change', przyWpisywaniu);

  return {
    sprawdzWszystko(): boolean {
      const bledne = Object.keys(reguly()).filter((id) => !sprawdzPole(id, true));
      if (podsumowanie) {
        podsumowanie.innerHTML = '';
        if (bledne.length) {
          const o = bledne.length === 1 ? W.podsumowanieJedno : W.podsumowanie;
          const div = document.createElement('div');
          div.className = 'too-komunikat too-komunikat--blad';
          const tytul = document.createElement('div');
          tytul.className = 'too-komunikat__tytul';
          tytul.textContent = o.tytul;
          const opis = document.createElement('div');
          opis.className = 'too-komunikat__opis';
          opis.textContent = o.opis;
          const tresc = document.createElement('div');
          tresc.append(tytul, opis);
          div.append(tresc);
          podsumowanie.append(div);
          rozwiniecie(div);
        }
      }
      if (bledne.length) pole(bledne[0]!)?.focus();
      return bledne.length === 0;
    },
    sprawdzPole: (id: string) => sprawdzPole(id),
    wyczysc(): void {
      for (const id of Object.keys(reguly())) {
        const p = pole(id);
        if (p) { ustawBlad(p, null); stany.delete(p); }
      }
      if (podsumowanie) podsumowanie.innerHTML = '';
    },
    odlacz(): void {
      formularz.removeEventListener('focusout', poWyjsciu);
      formularz.removeEventListener('input', przyWpisywaniu);
      formularz.removeEventListener('change', przyWpisywaniu);
    },
  };
}
