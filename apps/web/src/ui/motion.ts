// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ruch interfejsu: przejścia ekranów, pojawianie się wiadomości, kart i powiadomień, sygnał błędu pola.
// Web Animations API zamiast nowych reguł CSS — wygląd (arkusze w src/styles) pozostaje bez zmian.
// Zasady: „cichy, gdy nic się nie dzieje” (brak stałych animacji); prefers-reduced-motion albo ustawienie „Ogranicz ruch”
// → animacje 0 ms (nie są uruchamiane wcale), stan zawsze podany tekstem; brak migotania częstszego niż 3 razy na sekundę.

/** Czasy z tokenów ruchu (ms): natychmiast, krótki (wciśnięcie), zwykły (szuflada, zakładka), długi. */
export const CZAS = { natychmiast: 90, krotki: 140, zwykly: 240, dlugi: 360 } as const;

/** Krzywe z tokenów ruchu; sprężyna wyłącznie dla pojawienia się karty decyzji. */
export const KRZYWA = {
  standard: 'cubic-bezier(.2, .7, .2, 1)',
  wyjscie: 'cubic-bezier(.1, .6, .3, 1)',
  wejscie: 'cubic-bezier(.4, 0, 1, 1)',
  sprezyna: 'cubic-bezier(.34, 1.4, .5, 1)',
} as const;

/** Ruch ograniczony: preferencja systemu albo ustawienie aplikacji (atrybut data-ruch-ograniczony na <html>). */
export function ruchOgraniczony(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-ruch-ograniczony')) return true;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animuj(el: Element | null | undefined, klatki: Keyframe[], opcje: KeyframeAnimationOptions): Animation | null {
  if (!el || ruchOgraniczony() || typeof (el as HTMLElement).animate !== 'function') return null;
  try {
    return (el as HTMLElement).animate(klatki, { fill: 'none', ...opcje });
  } catch {
    return null; // przeglądarka bez Web Animations: interfejs działa bez ruchu
  }
}

/** Wejście ekranu po nawigacji: przenikanie z przesunięciem 8 px, czas zwykły. */
export function wejscieEkranu(el: Element | null | undefined): Animation | null {
  return animuj(el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: CZAS.zwykly, easing: KRZYWA.standard });
}

/** Pojawienie się elementu listy lub wiadomości; `indeks` daje krótkie, ograniczone opóźnienie kolejnych pozycji. */
export function pojawienie(el: Element | null | undefined, indeks = 0): Animation | null {
  return animuj(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
    { duration: CZAS.krotki + 60, delay: Math.min(indeks, 6) * 30, easing: KRZYWA.standard });
}

/** Kolejne pozycje kontenera (np. lista wyników) pojawiają się stopniowo — najwyżej 7 pierwszych, reszta bez ruchu. */
export function pojawienieListy(kontener: Element | null | undefined, selektor = ':scope > *'): void {
  if (!kontener || ruchOgraniczony()) return;
  [...kontener.querySelectorAll(selektor)].slice(0, 7).forEach((el, i) => pojawienie(el, i));
}

/** Karta decyzji: sprężyste pojawienie (jedyne miejsce krzywej sprężyny). */
export function pojawienieKarty(el: Element | null | undefined): Animation | null {
  return animuj(el, [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }],
    { duration: CZAS.dlugi, easing: KRZYWA.sprezyna });
}

/** Powiadomienie (toast): wejście z dołu, wyjście przez przenikanie; `koniec` wywoływane po wyjściu (albo od razu bez ruchu). */
export function wejsciePowiadomienia(el: Element | null | undefined): Animation | null {
  return animuj(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
    { duration: CZAS.zwykly, easing: KRZYWA.wyjscie });
}

export function wyjsciePowiadomienia(el: Element | null | undefined, koniec: () => void): void {
  const a = animuj(el, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(4px)' }], { duration: CZAS.krotki, easing: KRZYWA.wejscie });
  if (!a) { koniec(); return; }
  a.onfinish = koniec;
  a.oncancel = koniec;
}

/** Sygnał błędu pola: krótkie, poziome drgnięcie (2 wychylenia w 240 ms — poniżej progu migotania). */
export function sygnalBledu(el: Element | null | undefined): Animation | null {
  return animuj(el, [
    { transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' },
    { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' },
  ], { duration: CZAS.zwykly, easing: KRZYWA.standard });
}

/** Rozwinięcie bloku (np. komunikat walidacji): wysokość i przenikanie, czas krótki. */
export function rozwiniecie(el: Element | null | undefined): Animation | null {
  return animuj(el, [{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }],
    { duration: CZAS.krotki, easing: KRZYWA.standard });
}
