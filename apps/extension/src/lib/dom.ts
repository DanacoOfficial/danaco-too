// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/dom.ts
// Responsibility:   Implements dom.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Budowa DOM bez innerHTML (lint AMO, brak wstrzyknięć): h('div', { class: 'x' }, 'text', dziecko).
type Child = Node | string | number | null | undefined | false;
type Attributes = Record<string, string | number | boolean | null | undefined | ((z: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(marker: K, attributes: Attributes = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(marker);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(name.replace(/^on/, ''), value as EventListener);
    else if (value === true) el.setAttribute(name, '');
    else el.setAttribute(name, String(value));
  }
  join(el, children);
  return el;
}

export function join(parentNode: Node, children: Child[]): void {
  for (const d of children) {
    if (d === null || d === undefined || d === false) continue;
    parentNode.appendChild(typeof d === 'string' || typeof d === 'number' ? document.createTextNode(String(d)) : d);
  }
}

export function clear(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  join(el, children);
}

const SVG = 'http://www.w3.org/2000/svg';

/** Funkcja zwraca ikonę z zestawu wstawionego do strony (symbol #i-<nazwa>), 20 px albo 16 px. */
export function icon(name: string, small = false): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', small ? 'ik ik--s' : 'ik');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

export type BadgeKind = 'ok' | 'warning' | 'error' | 'accent' | 'too' | 'decision' | '';

/** Funkcja zwraca plakietkę stanu, zawsze z tekstem, a nie samym kolorem. */
export function badge(kind: BadgeKind, text: string): HTMLSpanElement {
  return h('span', { class: `plakietka${kind ? ` plakietka--${kind}` : ''}` }, text);
}

export function message(kind: 'error' | 'warning' | 'info', title: string, description?: string | Node, ...actions: Node[]): HTMLDivElement {
  const ik = kind === 'error' ? 'warning' : kind === 'warning' ? 'warning' : 'info';
  return h('div', { class: `komunikat komunikat--${kind}`, role: kind === 'info' ? 'status' : 'alert' },
    icon(ik), h('div', { class: 'message__content' }, h('div', { class: 'message__title' }, title), description ? h('div', { class: 'message__description' }, description) : null, ...actions));
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
