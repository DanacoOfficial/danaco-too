#!/usr/bin/env node
// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/generate-tokens.mjs
// Responsibility:   Implements generate-tokens.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Generator tokenów wyglądu Danaco Too (Node ESM, bez zależności).
//   node tools/generate-tokens.mjs [--root KATALOG]
// Czyta contracts/schemas/design-tokens.json (format W3C DTCG, prefiks wyjścia --too-*) i emituje:
//   packages/typescript/design-tokens/dist/too.css   (zmienne CSS: jasny :root, ciemny [data-theme=dark])
//   packages/kotlin/design-tokens/Theme.kt           (TooColors, TooLight/TooDark, stałe typografii, odstępy, ruch)
//   apps/web/src/styles/too.css, apps/windows/src/appearance/tokens.css   (kopie dist/too.css; rozszerzenie bierze tokeny przez
//                                                                      apps/extension/scripts/sync-tokens.mjs z dist/too.css)
// CSS dotyczy klientów komputerowych (Windows, rozszerzenie), więc rozmiary tekstu pochodzą z
// $extensions.too.platform.computer; Kotlin używa rozmiarów telefonu (sp). --root: katalog wyjściowy (test świeżości).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const rootIndex = args.indexOf('--root');
const output = rootIndex >= 0 ? resolve(args[rootIndex + 1]) : root;

const sourceText = readFileSync(join(root, 'contracts', 'schemas', 'design-tokens.json'), 'utf8');
const hash = createHash('sha256').update(sourceText).digest('hex').slice(0, 16);
const tokens = JSON.parse(sourceText);

/** Wpisy grupy tokenów bez metadanych DTCG ($type, $description…). */
const entries = (group) => Object.entries(group).filter(([key]) => !key.startsWith('$'));

const lookup = (path) => path.split('.').reduce((o, k) => o?.[k], tokens);

/** Rozwiązuje odwołanie {a.b.c} do wartości liścia ($value). */
function resolveReference(value) {
  if (typeof value !== 'string') return value;
  const m = /^\{([^}]+)\}$/.exec(value);
  if (!m) return value;
  const node = lookup(m[1]);
  if (!node || !('$value' in node)) throw new Error(`Nierozwiązane odwołanie tokenu: ${value}`);
  return resolveReference(node.$value);
}

const camel = (kebab) => kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const upper = (kebab) => kebab.replace(/-/g, '_').toUpperCase();
const count = (px) => Number.parseFloat(px);

const role = entries(tokens.semantic.color);
const light = role.map(([name, t]) => [name, resolveReference(t.$value)]);
const dark = role.map(([name, t]) => [name, resolveReference(t.$extensions['too.mode'].dark)]);

// --- CSS -----------------------------------------------------------------------
function generateCss() {
  const lightVariables = [];
  const darkVariables = [];
  for (const [n, h] of light) lightVariables.push(`  --too-${n}: ${h};`);
  for (const [n, h] of dark) darkVariables.push(`  --too-${n}: ${h};`);

  for (const [n, t] of entries(tokens.shadow)) {
    lightVariables.push(`  --too-sh-${n}: ${t.$extensions['too.css']};`);
    darkVariables.push(`  --too-sh-${n}: ${t.$extensions['too.mode'].dark};`);
  }

  const constants = [];
  constants.push(`  --too-font-ui: ${tokens.font.family.ui.$value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')};`);
  constants.push(`  --too-font-heading: ${tokens.font.family.heading.$value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')};`);
  constants.push(`  --too-font-mono: ${tokens.font.family.mono.$value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')};`);
  for (const [n, t] of entries(tokens.font.weight)) constants.push(`  --too-fw-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.text)) {
    const computer = t.$extensions['too.platform'].computer.fontSize;
    const family = /\{font\.family\.([a-z]+)\}/.exec(t.$value.fontFamily)[1];
    constants.push(`  --too-fs-${n}: ${computer};`);
    constants.push(`  --too-lh-${n}: ${t.$value.lineHeight.replace('sp', 'px')};`);
    constants.push(`  --too-fw-text-${n}: ${t.$value.fontWeight};`);
    constants.push(`  --too-ff-${n}: var(--too-font-${family});`);
  }
  for (const [n, t] of entries(tokens.space)) constants.push(`  --too-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.size)) constants.push(`  --too-size-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.radius)) constants.push(`  --too-r-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.motion.duration)) constants.push(`  --too-t-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.motion.easing)) {
    if (n.startsWith('$')) continue;
    constants.push(`  --too-ease-${n}: cubic-bezier(${t.$value.join(', ')});`);
  }
  for (const [n, t] of entries(tokens.z)) constants.push(`  --too-z-${n}: ${t.$value};`);
  for (const [n, t] of entries(tokens.effects)) constants.push(`  --too-${n}: ${t.$value};`);
  // Gradienty: wspólne w :root; gradient z too.mode.light ma osobną wartość jasną i ciemną.
  for (const [n, t] of entries(tokens.gradient)) {
    const lightGradient = t.$extensions['too.mode']?.light;
    if (lightGradient) {
      lightVariables.push(`  --too-g-${n}: ${lightGradient};`);
      darkVariables.push(`  --too-g-${n}: ${t.$extensions['too.css']};`);
    } else {
      constants.push(`  --too-g-${n}: ${t.$extensions['too.css']};`);
    }
  }

  return [
    '/* WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs). */',
    `/* Źródło: contracts/schemas/design-tokens.json, hash ${hash}. Prefiks --too-*, jasny :root, ciemny [data-theme=dark]. */`,
    ':root {',
    ...lightVariables,
    ...constants,
    '}',
    '',
    '[data-theme=dark] {',
    ...darkVariables,
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '  :root {',
    ...entries(tokens.motion.duration).map(([n]) => `    --too-t-${n}: 0ms;`),
    '  }',
    '}',
    '',
  ].join('\n');
}

// --- Kotlin ----------------------------------------------------------------------
/** #RRGGBB → Color(0xFFRRGGBB); #RRGGBBAA → Color(0xAARRGGBB). */
const color = (hex) => {
  const h = hex.slice(1).toUpperCase();
  return h.length === 8 ? `Color(0x${h.slice(6)}${h.slice(0, 6)})` : `Color(0xFF${h})`;
};

function generateKotlin() {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (tools/generate-tokens.mjs).');
  w.push(`// Źródło: contracts/schemas/design-tokens.json, hash ${hash}.`);
  w.push('package pl.danaco.too.designtokens\n');
  w.push('import androidx.compose.ui.graphics.Color');
  w.push('import androidx.compose.ui.unit.Dp');
  w.push('import androidx.compose.ui.unit.dp\n');
  w.push('/** Role kolorów (semantic.color). */');
  w.push('data class TooColors(');
  w.push(role.map(([n]) => `    val ${camel(n)}: Color`).join(',\n'));
  w.push(')\n');
  w.push('/** Motyw jasny. */');
  w.push('val TooLight = TooColors(');
  w.push(light.map(([n, h]) => `    ${camel(n)} = ${color(h)}`).join(',\n'));
  w.push(')\n');
  w.push('/** Motyw ciemny. */');
  w.push('val TooDark = TooColors(');
  w.push(dark.map(([n, h]) => `    ${camel(n)} = ${color(h)}`).join(',\n'));
  w.push(')\n');

  w.push('/** Stałe typografii telefonu (odpowiednik Type.kt): rozmiar i wysokość wiersza w sp, waga 100–900. */');
  w.push('object TooText {');
  for (const [n, t] of entries(tokens.text)) {
    w.push(`    const val ${upper(n)}_SP: Int = ${count(t.$value.fontSize)}`);
    w.push(`    const val ${upper(n)}_LINE_SP: Int = ${count(t.$value.lineHeight)}`);
    w.push(`    const val ${upper(n)}_WEIGHT: Int = ${t.$value.fontWeight}`);
  }
  w.push('    const val FAMILY_UI: String = "' + tokens.font.family.ui.$value[0] + '"');
  w.push('    const val FAMILY_HEADING: String = "' + tokens.font.family.heading.$value[0] + '"');
  w.push('    const val FAMILY_MONO: String = "' + tokens.font.family.mono.$value[0] + '"');
  w.push('}\n');

  w.push('/** Gradienty marki: przystanki (położenie 0–1 to kolor) do Brush.linearGradient(*stops). */');
  w.push('object TooGradient {');
  for (const [n, t] of entries(tokens.gradient)) {
    const stops = t.$value.map((p) => `${p.position}f to ${color(p.color)}`).join(', ');
    w.push(`    val ${camel(n)}: List<Pair<Float, Color>> = listOf(${stops})`);
  }
  w.push('}\n');

  w.push('/** Odstępy (space). */');
  w.push('object TooSpacing {');
  for (const [n, t] of entries(tokens.space)) w.push(`    val ${camel(n)}: Dp = ${count(t.$value)}.dp`);
  w.push('}\n');

  w.push('/** Rozmiary (size). */');
  w.push('object TooSize {');
  for (const [n, t] of entries(tokens.size)) w.push(`    val ${camel(n)}: Dp = ${count(t.$value)}.dp`);
  w.push('}\n');

  w.push('/** Promienie (radius). */');
  w.push('object TooRadius {');
  for (const [n, t] of entries(tokens.radius)) {
    w.push(n === 'full' ? `    val ${camel(n)}: Dp = 9999.dp` : `    val ${camel(n)}: Dp = ${count(t.$value)}.dp`);
  }
  w.push('}\n');

  w.push('/** Ruch: czasy w ms; przy ograniczonym ruchu aplikacja używa 0. */');
  w.push('object TooMotion {');
  for (const [n, t] of entries(tokens.motion.duration)) w.push(`    const val ${upper(n)}_MS: Int = ${count(t.$value)}`);
  w.push('}');
  return `${w.join('\n')}\n`;
}

const cssFile = join(output, 'packages', 'typescript', 'design-tokens', 'dist', 'too.css');
const kotlinFile = join(output, 'packages', 'kotlin', 'design-tokens', 'Theme.kt');
mkdirSync(dirname(cssFile), { recursive: true });
mkdirSync(dirname(kotlinFile), { recursive: true });
const css = generateCss();
writeFileSync(cssFile, css, 'utf8');
// Kopie CSS klientów są identyczne z dist/too.css, więc test świeżości obejmuje je pełnym diffem.
const cssCopies = [join('apps', 'web', 'src', 'styles', 'too.css'), join('apps', 'windows', 'src', 'appearance', 'tokens.css')];
for (const copy of cssCopies) {
  const file = join(output, copy);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, css, 'utf8');
}
writeFileSync(kotlinFile, generateKotlin(), 'utf8');
console.log(`generate-tokens.mjs: tokeny (hash ${hash}), zapisano ${2 + cssCopies.length} pliki w ${output}`);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
