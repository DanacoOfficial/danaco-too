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
