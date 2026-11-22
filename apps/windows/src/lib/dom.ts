// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Minimalny helper do budowania DOM (bez frameworka).
export type Dzieci = (Node | string | null | undefined | false)[];

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  atrybuty: Record<string, string | boolean | undefined> = {},
  ...dzieci: Dzieci
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(atrybuty)) {
    if (v === undefined || v === false) continue;
    e.setAttribute(k, v === true ? '' : v);
  }
  for (const d of dzieci) {
    if (d === null || d === undefined || d === false) continue;
    e.append(typeof d === 'string' ? document.createTextNode(d) : d);
  }
  return e;
}
