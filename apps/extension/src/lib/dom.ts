// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Budowa DOM bez innerHTML (lint AMO, brak wstrzyknięć): h('div', { class: 'x' }, 'tekst', dziecko).
type Dziecko = Node | string | number | null | undefined | false;
type Atrybuty = Record<string, string | number | boolean | null | undefined | ((z: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(znacznik: K, atrybuty: Atrybuty = {}, ...dzieci: Dziecko[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(znacznik);
  for (const [nazwa, wartosc] of Object.entries(atrybuty)) {
    if (wartosc === null || wartosc === undefined || wartosc === false) continue;
    if (typeof wartosc === 'function') el.addEventListener(nazwa.replace(/^on/, ''), wartosc as EventListener);
    else if (wartosc === true) el.setAttribute(nazwa, '');
    else el.setAttribute(nazwa, String(wartosc));
  }
  dolacz(el, dzieci);
  return el;
}

export function dolacz(rodzic: Node, dzieci: Dziecko[]): void {
  for (const d of dzieci) {
    if (d === null || d === undefined || d === false) continue;
    rodzic.appendChild(typeof d === 'string' || typeof d === 'number' ? document.createTextNode(String(d)) : d);
  }
}

export function wyczysc(el: Element, ...dzieci: Dziecko[]): void {
  el.replaceChildren();
  dolacz(el, dzieci);
}

const SVG = 'http://www.w3.org/2000/svg';

/** Ikona z zestawu wstawionego do strony (symbol #i-<nazwa>), 20 px albo 16 px. */
export function ikona(nazwa: string, mala = false): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', mala ? 'ik ik--s' : 'ik');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${nazwa}`);
  svg.appendChild(use);
  return svg;
}

export type RodzajPlakietki = 'ok' | 'uwaga' | 'blad' | 'akcent' | 'too' | 'decyzja' | '';

/** Plakietka stanu — zawsze z tekstem, nie samym kolorem. */
export function plakietka(rodzaj: RodzajPlakietki, tekst: string): HTMLSpanElement {
  return h('span', { class: `plakietka${rodzaj ? ` plakietka--${rodzaj}` : ''}` }, tekst);
}

export function komunikat(rodzaj: 'blad' | 'uwaga' | 'info', tytul: string, opis?: string | Node, ...akcje: Node[]): HTMLDivElement {
  const ik = rodzaj === 'blad' ? 'uwaga' : rodzaj === 'uwaga' ? 'uwaga' : 'info';
  return h('div', { class: `komunikat komunikat--${rodzaj}`, role: rodzaj === 'info' ? 'status' : 'alert' },
    ikona(ik), h('div', { class: 'komunikat__tresc' }, h('div', { class: 'komunikat__tytul' }, tytul), opis ? h('div', { class: 'komunikat__opis' }, opis) : null, ...akcje));
}
