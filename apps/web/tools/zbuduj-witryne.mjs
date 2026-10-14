#!/usr/bin/env node
// Budowa witryny Danaco Too (strona główna, polityka prywatności, SEO) z komponentów witryna/komponenty/<nazwa>/.
// Strony źródłowe (witryna/strony/**/index.html) są punktami montowania: zawierają wyłącznie metadane i wpisy
// <div data-komponent="nazwa"></div>. Budowa wstawia HTML komponentów (treść w HTML — SEO i szybkie pierwsze malowanie),
// skleja arkusze w kolejności motyw → podstawa → układ → komponenty w jeden plik z odciskiem i dołącza moduły JS komponentów.
// Przed zapisem sprawdza reguły standardu interfejsu: klasy z przedrostkiem komponentu, brak kolorów wpisanych wprost
// poza motyw.css, brak !important, brak powtórzonych selektorów.
// Użycie: node tools/zbuduj-witryne.mjs [--cel dist] [--strona-glowna-jako podglad-witryny/index.html]
// Aplikację web buduje wcześniej `vite build` do dist/app/ (base /app/); ten skrypt nie dotyka dist/app/.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KAT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = join(KAT, 'witryna');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const CEL = resolve(KAT, arg('--cel', 'dist'));
const GLOWNA_JAKO = arg('--strona-glowna-jako', 'index.html');
const skrot = (t) => createHash('sha256').update(t).digest('hex').slice(0, 10);
const czytaj = (p) => readFileSync(p, 'utf8');

const bledy = [];
const HEX = /#[0-9a-fA-F]{3,8}\b/;
function sprawdzArkusz(nazwa, css, plik) {
  const bezKom = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (bezKom.includes('!important')) bledy.push(`${plik}: !important`);
  if (plik !== 'motyw.css' && HEX.test(bezKom)) bledy.push(`${plik}: kolor wpisany wprost (${bezKom.match(HEX)[0]})`);
  const prefiks = nazwa ? `${nazwa}` : null;
  for (const m of bezKom.matchAll(/\.([a-zA-Z][\w-]*)/g)) {
    const kl = m[1];
    if (prefiks && kl !== prefiks && !kl.startsWith(prefiks + '-')) bledy.push(`${plik}: klasa .${kl} spoza przedrostka .${prefiks}-`);
    if (!prefiks && plik === 'uklad.css' && !kl.startsWith('uklad-')) bledy.push(`${plik}: klasa .${kl} spoza przedrostka .uklad-`);
  }
}
function selektory(css) {
  const bez = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, '');
  return [...bez.matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'));
}

// Warstwy ogólne
const warstwy = ['motyw.css', 'podstawa.css', 'uklad.css'].map((p) => {
  const css = czytaj(join(W, 'style', p)); sprawdzArkusz(null, css, p); return css;
});

// Strony źródłowe
function strony(kat, wynik = []) {
  for (const e of readdirSync(kat)) {
    const p = join(kat, e);
    if (statSync(p).isDirectory()) strony(p, wynik); else if (e === 'index.html') wynik.push(p);
  }
  return wynik;
}
const listaStron = strony(join(W, 'strony'));
const uzyte = [];
for (const s of listaStron) for (const m of czytaj(s).matchAll(/<div data-komponent="([a-z-]+)"><\/div>/g)) if (!uzyte.includes(m[1])) uzyte.push(m[1]);

const komponenty = new Map();
for (const n of uzyte) {
  const k = join(W, 'komponenty', n);
  if (!existsSync(join(k, 'README.md'))) bledy.push(`komponent ${n}: brak README.md`);
  const html = existsSync(join(k, `${n}.html`)) ? czytaj(join(k, `${n}.html`)) : '';
  const css = existsSync(join(k, `${n}.css`)) ? czytaj(join(k, `${n}.css`)) : '';
  const js = existsSync(join(k, `${n}.js`)) ? czytaj(join(k, `${n}.js`)) : '';
  if (!html && !css && !js) bledy.push(`komponent ${n}: brak plików`);
  if (css) sprawdzArkusz(n, css, `${n}.css`);
  komponenty.set(n, { html, css, js });
}
// Powtórzone selektory między arkuszami (poza @media)
const widziane = new Map();
for (const [plik, css] of [['podstawa.css', warstwy[1]], ['uklad.css', warstwy[2]], ...[...komponenty].map(([n, k]) => [`${n}.css`, k.css])]) {
  for (const s of selektory(css)) { if (widziane.has(s) && widziane.get(s) !== plik) bledy.push(`powtórzony selektor „${s}” (${widziane.get(s)}, ${plik})`); widziane.set(s, plik); }
}
if (bledy.length) { console.error('Naruszenia standardu interfejsu:\n- ' + bledy.join('\n- ')); process.exit(1); }

// Wytwory
const css = [...warstwy, ...[...komponenty.values()].map((k) => k.css)].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n/g, '\n');
const plikCss = `witryna-${skrot(css)}.css`;
mkdirSync(join(CEL, 'witryna'), { recursive: true });
writeFileSync(join(CEL, 'witryna', plikCss), css);
const plikiJs = new Map();
for (const [n, k] of komponenty) if (k.js) { const p = `${n}-${skrot(k.js)}.js`; writeFileSync(join(CEL, 'witryna', p), k.js); plikiJs.set(n, p); }

for (const s of listaStron) {
  let html = czytaj(s);
  html = html.replace('<!-- witryna:style -->', `<link rel="preload" href="/fonty/inter.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="preload" href="/fonty/figtree.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="stylesheet" href="/witryna/${plikCss}">`);
  html = html.replace(/<div data-komponent="([a-z-]+)"><\/div>/g, (_, n) => {
    const k = komponenty.get(n);
    return (k.html ? k.html.trim() : '') + (plikiJs.has(n) ? `\n<script type="module" src="/witryna/${plikiJs.get(n)}"></script>` : '');
  });
  let wzgledna = relative(join(W, 'strony'), s);
  if (wzgledna === 'index.html') wzgledna = GLOWNA_JAKO;
  mkdirSync(dirname(join(CEL, wzgledna)), { recursive: true });
  writeFileSync(join(CEL, wzgledna), html);
  console.log(`strona ${wzgledna} (${html.length} B)`);
}
cpSync(join(W, 'zasoby'), join(CEL, 'witryna'), { recursive: true });
// Pliki publiczne (kroje, logo, ikony, strony /pobierz/) leżą w katalogu głównym witryny — korzystają z nich witryna,
// strony pobierania i aplikacja pod /app/ (odwołania bezwzględne /too-ikony.svg, /fonty/…).
cpSync(join(KAT, 'public'), CEL, { recursive: true });
for (const p of ['robots.txt', 'sitemap.xml']) cpSync(join(W, 'seo', p), join(CEL, p));
console.log(`arkusz ${plikCss} (${css.length} B), moduły: ${[...plikiJs.values()].join(', ') || 'brak'}, komponenty: ${uzyte.length}`);
