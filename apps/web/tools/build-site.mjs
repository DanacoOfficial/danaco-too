#!/usr/bin/env node
// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tools/build-site.mjs
// Responsibility:   Implements build-site.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Budowa witryny Danaco Too (strona główna, polityka prywatności, SEO) z komponentów site/components/<nazwa>/.
// Strony źródłowe (site/pages/**/index.html) są punktami montowania: zawierają wyłącznie metadane i wpisy
// <div data-component="name"></div>. Budowa wstawia HTML komponentów (treść w HTML — SEO i szybkie pierwsze malowanie),
// skleja arkusze w kolejności motyw → podstawa → układ → komponenty w jeden plik z odciskiem i dołącza moduły JS komponentów.
// Przed zapisem sprawdza reguły standardu interfejsu: klasy z przedrostkiem komponentu, brak kolorów wpisanych wprost
// poza theme.css, brak !important, brak powtórzonych selektorów.
// Użycie: node tools/build-site.mjs [--target dist] [--main-page-as podglad-witryny/index.html]
// Aplikację web buduje wcześniej `vite build` do dist/app/ (base /app/); ten skrypt nie dotyka dist/app/.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = join(DIR, 'site');
// Katalogi źródłowe mają nazwy angielskie, a publiczne adresy stron pozostają polskie (/pobierz/, /polityka-prywatnosci/).
const ADDRESSES = {
  download: 'pobierz',
  installation: 'instalacja',
  extension: 'rozszerzenie',
  verification: 'weryfikacja',
  'privacy-policy': 'polityka-prywatnosci',
};
const address = (path) => path.split(/[\\/]/).map((s) => ADDRESSES[s] ?? s).join('/');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const TARGET = resolve(DIR, arg('--target', 'dist'));
const MAIN_AS = arg('--main-page-as', 'index.html');
const hash = (t) => createHash('sha256').update(t).digest('hex').slice(0, 10);
const read = (p) => readFileSync(p, 'utf8');

const errors = [];
const HEX = /#[0-9a-fA-F]{3,8}\b/;
function checkStylesheet(name, css, file) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (withoutComments.includes('!important')) errors.push(`${file}: !important`);
  if (file !== 'theme.css' && HEX.test(withoutComments)) errors.push(`${file}: kolor wpisany wprost (${withoutComments.match(HEX)[0]})`);
  const prefix = name ? `${name}` : null;
  for (const m of withoutComments.matchAll(/\.([a-zA-Z][\w-]*)/g)) {
    const kl = m[1];
    if (prefix && kl !== prefix && !kl.startsWith(prefix + '-')) errors.push(`${file}: klasa .${kl} spoza przedrostka .${prefix}-`);
    if (!prefix && file === 'layout.css' && !kl.startsWith('layout-')) errors.push(`${file}: klasa .${kl} spoza przedrostka .layout-`);
  }
}
function selectors(css) {
  const without = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, '');
  return [...without.matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'));
}

// Warstwy ogólne
const layers = ['theme.css', 'base.css', 'layout.css'].map((p) => {
  const css = read(join(W, 'styles', p)); checkStylesheet(null, css, p); return css;
});

// Strony źródłowe
function pages(dir, result = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) pages(p, result); else if (e === 'index.html') result.push(p);
  }
  return result;
}
const pageList = pages(join(W, 'pages'));
const used = [];
for (const s of pageList) for (const m of read(s).matchAll(/<div data-component="([a-z-]+)"><\/div>/g)) if (!used.includes(m[1])) used.push(m[1]);

const components = new Map();
for (const n of used) {
  const k = join(W, 'components', n);
  const html = existsSync(join(k, `${n}.html`)) ? read(join(k, `${n}.html`)) : '';
  const css = existsSync(join(k, `${n}.css`)) ? read(join(k, `${n}.css`)) : '';
  const js = existsSync(join(k, `${n}.js`)) ? read(join(k, `${n}.js`)) : '';
  if (!html && !css && !js) errors.push(`komponent ${n}: brak plików`);
  if (css) checkStylesheet(n, css, `${n}.css`);
  components.set(n, { html, css, js });
}
// Powtórzone selektory między arkuszami (poza @media)
const seen = new Map();
for (const [file, css] of [['base.css', layers[1]], ['layout.css', layers[2]], ...[...components].map(([n, k]) => [`${n}.css`, k.css])]) {
  for (const s of selectors(css)) { if (seen.has(s) && seen.get(s) !== file) errors.push(`powtórzony selektor „${s}” (${seen.get(s)}, ${file})`); seen.set(s, file); }
}
if (errors.length) { console.error('Naruszenia standardu interfejsu:\n- ' + errors.join('\n- ')); process.exit(1); }

// Wytwory
const css = [...layers, ...[...components.values()].map((k) => k.css)].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n/g, '\n');
const cssFile = `site-${hash(css)}.css`;
mkdirSync(join(TARGET, 'site'), { recursive: true });
writeFileSync(join(TARGET, 'site', cssFile), css);
const jsFiles = new Map();
for (const [n, k] of components) if (k.js) { const p = `${n}-${hash(k.js)}.js`; writeFileSync(join(TARGET, 'site', p), k.js); jsFiles.set(n, p); }

for (const s of pageList) {
  let html = read(s);
  html = html.replace('<!-- site:style -->', `<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="preload" href="/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="stylesheet" href="/site/${cssFile}">`);
  html = html.replace(/<div data-component="([a-z-]+)"><\/div>/g, (_, n) => {
    const k = components.get(n);
    return (k.html ? k.html.trim() : '') + (jsFiles.has(n) ? `\n<script type="module" src="/site/${jsFiles.get(n)}"></script>` : '');
  });
  let pagePath = address(relative(join(W, 'pages'), s));
  if (pagePath === 'index.html') pagePath = MAIN_AS;
  mkdirSync(dirname(join(TARGET, pagePath)), { recursive: true });
  writeFileSync(join(TARGET, pagePath), html);
  console.log(`strona ${pagePath} (${html.length} B)`);
}
cpSync(join(W, 'assets'), join(TARGET, 'site'), { recursive: true });
// Pliki publiczne (kroje, logo, ikony, strony /pobierz/) leżą w katalogu głównym witryny — korzystają z nich witryna,
// strony pobierania i aplikacja pod /app/ (odwołania bezwzględne /too-icons.svg, /fonts/…).
// Katalogi z tabeli ADRESY dostają w wyniku polskie nazwy, więc strony pobierania zachowują adresy /pobierz/….
function copyPublic(source, target) {
  mkdirSync(target, { recursive: true });
  for (const e of readdirSync(source)) {
    const p = join(source, e);
    if (statSync(p).isDirectory()) copyPublic(p, join(target, ADDRESSES[e] ?? e));
    else cpSync(p, join(target, e));
  }
}
copyPublic(join(DIR, 'public'), TARGET);
for (const p of ['robots.txt', 'sitemap.xml']) cpSync(join(W, 'seo', p), join(TARGET, p));
console.log(`arkusz ${cssFile} (${css.length} B), moduły: ${[...jsFiles.values()].join(', ') || 'brak'}, komponenty: ${used.length}`);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
