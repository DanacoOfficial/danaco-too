#!/usr/bin/env node
// Generator tokenów wyglądu Danaco Too (Node ESM, bez zależności).
//   node tools/generate-tokens.mjs [--root KATALOG]
// Czyta contracts/design-tokens.json (format W3C DTCG, prefiks wyjścia --too-*) i emituje:
//   packages/typescript/design-tokens/dist/too.css   (zmienne CSS: jasny :root, ciemny [data-theme=dark])
//   packages/kotlin/design-tokens/Theme.kt           (TooColors, TooLight/TooDark, stałe typografii, odstępy, ruch)
// CSS dotyczy klientów komputerowych (Windows, rozszerzenie), więc rozmiary tekstu pochodzą z
// $extensions.too.platform.komputer; Kotlin używa rozmiarów telefonu (sp). --root: katalog wyjściowy (test świeżości).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const korzen = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argumenty = process.argv.slice(2);
const indeksRoot = argumenty.indexOf('--root');
const wyjscie = indeksRoot >= 0 ? resolve(argumenty[indeksRoot + 1]) : korzen;

const tekstZrodla = readFileSync(join(korzen, 'contracts', 'design-tokens.json'), 'utf8');
const hash = createHash('sha256').update(tekstZrodla).digest('hex').slice(0, 16);
const tokeny = JSON.parse(tekstZrodla);

/** Wpisy grupy tokenów bez metadanych DTCG ($type, $description…). */
const wpisy = (grupa) => Object.entries(grupa).filter(([klucz]) => !klucz.startsWith('$'));

const pobierz = (sciezka) => sciezka.split('.').reduce((o, k) => o?.[k], tokeny);

/** Rozwiązuje odwołanie {a.b.c} do wartości liścia ($value). */
function rozwiaz(wartosc) {
  if (typeof wartosc !== 'string') return wartosc;
  const m = /^\{([^}]+)\}$/.exec(wartosc);
  if (!m) return wartosc;
  const wezel = pobierz(m[1]);
  if (!wezel || !('$value' in wezel)) throw new Error(`Nierozwiązane odwołanie tokenu: ${wartosc}`);
  return rozwiaz(wezel.$value);
}

const kamel = (kebab) => kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const wielkie = (kebab) => kebab.replace(/-/g, '_').toUpperCase();
const liczba = (px) => Number.parseFloat(px);

const role = wpisy(tokeny.semantic.color);
const jasny = role.map(([nazwa, t]) => [nazwa, rozwiaz(t.$value)]);
const ciemny = role.map(([nazwa, t]) => [nazwa, rozwiaz(t.$extensions['too.mode'].dark)]);

// --- CSS -----------------------------------------------------------------------
function wygenerujCss() {
  const jasneZmienne = [];
  const ciemneZmienne = [];
  for (const [n, h] of jasny) jasneZmienne.push(`  --too-${n}: ${h};`);
  for (const [n, h] of ciemny) ciemneZmienne.push(`  --too-${n}: ${h};`);

  for (const [n, t] of wpisy(tokeny.shadow)) {
    jasneZmienne.push(`  --too-sh-${n}: ${t.$extensions['too.css']};`);
    ciemneZmienne.push(`  --too-sh-${n}: ${t.$extensions['too.mode'].dark};`);
  }

  const stale = [];
  stale.push(`  --too-font-ui: ${tokeny.font.family.ui.$value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')};`);
  stale.push(`  --too-font-mono: ${tokeny.font.family.mono.$value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')};`);
  for (const [n, t] of wpisy(tokeny.font.weight)) stale.push(`  --too-fw-${n}: ${t.$value};`);
  for (const [n, t] of wpisy(tokeny.text)) {
    const komputer = t.$extensions['too.platform'].komputer.fontSize;
    stale.push(`  --too-fs-${n}: ${komputer};`);
    stale.push(`  --too-lh-${n}: ${t.$value.lineHeight.replace('sp', 'px')};`);
    stale.push(`  --too-fw-text-${n}: ${t.$value.fontWeight};`);
  }
  for (const [n, t] of wpisy(tokeny.space)) stale.push(`  --too-${n}: ${t.$value};`);
  for (const [n, t] of wpisy(tokeny.size)) stale.push(`  --too-size-${n}: ${t.$value};`);
  for (const [n, t] of wpisy(tokeny.radius)) stale.push(`  --too-r-${n}: ${t.$value};`);
  for (const [n, t] of wpisy(tokeny.motion.duration)) stale.push(`  --too-t-${n}: ${t.$value};`);
  for (const [n, t] of wpisy(tokeny.motion.easing)) {
    if (n.startsWith('$')) continue;
    stale.push(`  --too-ease-${n}: cubic-bezier(${t.$value.join(', ')});`);
  }
  for (const [n, t] of wpisy(tokeny.z)) stale.push(`  --too-z-${n}: ${t.$value};`);

  return [
    '/* WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs). */',
    `/* Źródło: contracts/design-tokens.json, hash ${hash}. Prefiks --too-*, jasny :root, ciemny [data-theme=dark]. */`,
    ':root {',
    ...jasneZmienne,
    ...stale,
    '}',
    '',
    '[data-theme=dark] {',
    ...ciemneZmienne,
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '  :root {',
    '    --too-t-natychmiast: 0ms;',
    '    --too-t-krotki: 0ms;',
    '    --too-t-zwykly: 0ms;',
    '    --too-t-dlugi: 0ms;',
    '  }',
    '}',
    '',
  ].join('\n');
}

// --- Kotlin ----------------------------------------------------------------------
const kolor = (hex) => `Color(0xFF${hex.slice(1).toUpperCase()})`;

function wygenerujKotlin() {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs).');
  w.push(`// Źródło: contracts/design-tokens.json, hash ${hash}.`);
  w.push('package pl.danaco.too.designtokens\n');
  w.push('import androidx.compose.ui.graphics.Color');
  w.push('import androidx.compose.ui.unit.Dp');
  w.push('import androidx.compose.ui.unit.dp\n');
  w.push('/** Role kolorów (semantic.color). */');
  w.push('data class TooColors(');
  w.push(role.map(([n]) => `    val ${kamel(n)}: Color`).join(',\n'));
  w.push(')\n');
  w.push('/** Motyw jasny. */');
  w.push('val TooLight = TooColors(');
  w.push(jasny.map(([n, h]) => `    ${kamel(n)} = ${kolor(h)}`).join(',\n'));
  w.push(')\n');
  w.push('/** Motyw ciemny. */');
  w.push('val TooDark = TooColors(');
  w.push(ciemny.map(([n, h]) => `    ${kamel(n)} = ${kolor(h)}`).join(',\n'));
  w.push(')\n');

  w.push('/** Stałe typografii telefonu (odpowiednik Type.kt): rozmiar i wysokość wiersza w sp, waga 100–900. */');
  w.push('object TooText {');
  for (const [n, t] of wpisy(tokeny.text)) {
    w.push(`    const val ${wielkie(n)}_SP: Int = ${liczba(t.$value.fontSize)}`);
    w.push(`    const val ${wielkie(n)}_LINE_SP: Int = ${liczba(t.$value.lineHeight)}`);
    w.push(`    const val ${wielkie(n)}_WEIGHT: Int = ${t.$value.fontWeight}`);
  }
  w.push('    const val FAMILY_UI: String = "' + tokeny.font.family.ui.$value[0] + '"');
  w.push('    const val FAMILY_MONO: String = "' + tokeny.font.family.mono.$value[0] + '"');
  w.push('}\n');

  w.push('/** Odstępy (space). */');
  w.push('object TooSpacing {');
  for (const [n, t] of wpisy(tokeny.space)) w.push(`    val ${kamel(n)}: Dp = ${liczba(t.$value)}.dp`);
  w.push('}\n');

  w.push('/** Rozmiary (size). */');
  w.push('object TooSize {');
  for (const [n, t] of wpisy(tokeny.size)) w.push(`    val ${kamel(n)}: Dp = ${liczba(t.$value)}.dp`);
  w.push('}\n');

  w.push('/** Promienie (radius). */');
  w.push('object TooRadius {');
  for (const [n, t] of wpisy(tokeny.radius)) {
    w.push(n === 'pelny' ? `    val ${kamel(n)}: Dp = 9999.dp` : `    val ${kamel(n)}: Dp = ${liczba(t.$value)}.dp`);
  }
  w.push('}\n');

  w.push('/** Ruch: czasy w ms; przy ograniczonym ruchu aplikacja używa 0. */');
  w.push('object TooMotion {');
  for (const [n, t] of wpisy(tokeny.motion.duration)) w.push(`    const val ${wielkie(n)}_MS: Int = ${liczba(t.$value)}`);
  w.push('}');
  return `${w.join('\n')}\n`;
}

const plikCss = join(wyjscie, 'packages', 'typescript', 'design-tokens', 'dist', 'too.css');
const plikKotlin = join(wyjscie, 'packages', 'kotlin', 'design-tokens', 'Theme.kt');
mkdirSync(dirname(plikCss), { recursive: true });
mkdirSync(dirname(plikKotlin), { recursive: true });
writeFileSync(plikCss, wygenerujCss(), 'utf8');
writeFileSync(plikKotlin, wygenerujKotlin(), 'utf8');
console.log(`generate-tokens.mjs: tokeny (hash ${hash}), zapisano 2 pliki w ${wyjscie}`);
