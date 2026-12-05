// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/motion.ts
// Responsibility:   Implements motion.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ruch interfejsu: przejścia ekranów, pojawianie się wiadomości, kart i powiadomień, sygnał błędu pola.
// Web Animations API zamiast nowych reguł CSS — wygląd (arkusze w src/styles) pozostaje bez zmian.
// Zasady: „cichy, gdy nic się nie dzieje” (brak stałych animacji); prefers-reduced-motion albo ustawienie „Ogranicz ruch”
// Wtedy animacje 0 ms (nie są uruchamiane wcale), stan zawsze podany tekstem; brak migotania częstszego niż 3 razy na sekundę.

/** Czasy z tokenów ruchu (ms): natychmiast, krótki (wciśnięcie), zwykły (szuflada, zakładka), długi. */
export const DURATION = { immediately: 90, short: 140, plain: 240, long: 360 } as const;

/** Krzywe pochodzą z tokenów ruchu; sprężyna służy wyłącznie do pojawienia się karty decyzji. */
export const EASING = {
  standard: 'cubic-bezier(.2, .7, .2, 1)',
  output: 'cubic-bezier(.1, .6, .3, 1)',
  input: 'cubic-bezier(.4, 0, 1, 1)',
  spring: 'cubic-bezier(.34, 1.4, .5, 1)',
} as const;

/** Funkcja zwraca, czy ruch jest ograniczony: preferencja systemu albo ustawienie aplikacji (atrybut data-motion-reduced na <html>). */
export function reducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-motion-reduced')) return true;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animate(el: Element | null | undefined, frameList: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (!el || reducedMotion() || typeof (el as HTMLElement).animate !== 'function') return null;
  try {
    return (el as HTMLElement).animate(frameList, { fill: 'none', ...options });
  } catch {
    return null; // Przeglądarka bez Web Animations: interfejs działa bez ruchu.
  }
}

/** Wejście ekranu po nawigacji: przenikanie z przesunięciem 8 px, czas zwykły. */
export function screenEntry(el: Element | null | undefined): Animation | null {
  return animate(el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: DURATION.plain, easing: EASING.standard });
}

/** Pojawienie się elementu listy lub wiadomości; `index` daje krótkie, ograniczone opóźnienie kolejnych pozycji. */
export function appearance(el: Element | null | undefined, index = 0): Animation | null {
  return animate(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
    { duration: DURATION.short + 60, delay: Math.min(index, 6) * 30, easing: EASING.standard });
}

/** Kolejne pozycje kontenera (na przykład lista wyników) pojawiają się stopniowo — najwyżej 7 pierwszych, reszta bez ruchu. */
export function listAppearance(container: Element | null | undefined, selector = ':scope > *'): void {
  if (!container || reducedMotion()) return;
  [...container.querySelectorAll(selector)].slice(0, 7).forEach((el, i) => appearance(el, i));
}

/** Funkcja animuje kartę decyzji: sprężyste pojawienie (jedyne miejsce krzywej sprężyny). */
export function cardAppearance(el: Element | null | undefined): Animation | null {
  return animate(el, [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }],
    { duration: DURATION.long, easing: EASING.spring });
}

/** Funkcja animuje powiadomienie (toast): wejście z dołu, wyjście przez przenikanie; `end` jest wywoływane po wyjściu (albo od razu bez ruchu). */
export function notificationEntry(el: Element | null | undefined): Animation | null {
  return animate(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
    { duration: DURATION.plain, easing: EASING.output });
}

export function notificationExit(el: Element | null | undefined, end: () => void): void {
  const a = animate(el, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(4px)' }], { duration: DURATION.short, easing: EASING.input });
  if (!a) { end(); return; }
  a.onfinish = end;
  a.oncancel = end;
}

/** Funkcja sygnalizuje błąd pola: krótkie, poziome drgnięcie (2 wychylenia w 240 ms — poniżej progu migotania). */
export function signalError(el: Element | null | undefined): Animation | null {
  return animate(el, [
    { transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' },
    { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' },
  ], { duration: DURATION.plain, easing: EASING.standard });
}

/** Funkcja rozwija blok (na przykład komunikat walidacji): wysokość i przenikanie, czas krótki. */
export function expansion(el: Element | null | undefined): Animation | null {
  return animate(el, [{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }],
    { duration: DURATION.short, easing: EASING.standard });
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
