// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Podmiana tokenów wyglądu rozszerzenia na aktualne: tokeny --too-* z wytworu generatora
// (packages/typescript/design-tokens/dist/too.css; gdy go nie ma w źródle — z apps/web/src/styles/too.css),
// i kroje z klienta webowego (apps/web).
// Wynik: jeden plik src/appearance/tokens.css (tokeny --too-* oraz deklaracje @font-face z arkusza klienta) i kroje z apps/web/public/fonts skopiowane do src/appearance/fonts.
// Arkusz rozszerzenia (extension.css) używa wyłącznie zmiennych --too-*, więc podmiana tego pliku zmienia cały wygląd.
//
//   node scripts/sync-tokens.mjs                          → z drzewa roboczego ../web
//   node scripts/sync-tokens.mjs --zrodlo=/ścieżka/apps/web
//   node scripts/sync-tokens.mjs --galaz=origin/web-client-3   → z gałęzi gita (git show), bez przełączania drzewa
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const galaz = option('galaz');
const zrodlo = resolve(option('zrodlo') ?? join(root, '..', 'web'));
const repo = resolve(root, '..', '..');

/** Czyta plik klienta webowego (ścieżka względem apps/web) z drzewa albo z gałęzi; null, gdy go nie ma. */
function czytaj(sciezka, binarny = false) {
  if (galaz) {
    try {
      return execFileSync('git', ['-C', repo, 'show', `${galaz}:apps/web/${sciezka}`], { encoding: binarny ? 'buffer' : 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 });
    } catch {
      return null;
    }
  }
  const pelna = join(zrodlo, sciezka);
  return existsSync(pelna) ? readFileSync(pelna, binarny ? undefined : 'utf8') : null;
}

/** Czyta wytwór generatora tokenów z drzewa albo z gałęzi; null, gdy go nie ma. */
function czytajDist() {
  const wzgledna = 'packages/typescript/design-tokens/dist/too.css';
  if (galaz) {
    try {
      return execFileSync('git', ['-C', repo, 'show', `${galaz}:${wzgledna}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 });
    } catch {
      return null;
    }
  }
  const pelna = join(zrodlo, '..', '..', wzgledna);
  return existsSync(pelna) ? readFileSync(pelna, 'utf8') : null;
}

const tokeny = czytajDist() ?? czytaj('src/styles/too.css');
if (!tokeny) throw new Error(`Brak tokenów (dist/too.css ani apps/web/src/styles/too.css) w źródle ${galaz ?? zrodlo}.`);
const aplikacja = czytaj('src/styles/application.css') ?? '';

// @font-face z arkuszy klienta; adresy /fonts/x.woff2 → fonts/x.woff2 (względem src/appearance/tokens.css)
const FONT_FACE = /@font-face\s*\{[^}]*\}/g;
const kroje = new Map();
for (const deklaracja of aplikacja.match(FONT_FACE) ?? []) {
  const nowa = deklaracja.replace(/url\(\s*["']?\/fonts\/([^"')]+)["']?\s*\)/g, (_, plik) => `url("fonts/${plik}")`);
  kroje.set(nowa, [...nowa.matchAll(/url\("fonts\/([^"]+)"\)/g)].map((m) => m[1]));
}
const bezKrojow = (css) => css.replace(FONT_FACE, '').replace(/\n{3,}/g, '\n\n');

const katalogKrojow = join(root, 'src/appearance/fonts');
mkdirSync(katalogKrojow, { recursive: true });
const skopiowane = [];
for (const pliki of kroje.values()) {
  for (const plik of pliki) {
    const dane = czytaj(`public/fonts/${plik}`, true);
    if (!dane) throw new Error(`Arkusz odwołuje się do kroju, którego nie ma: public/fonts/${plik}`);
    writeFileSync(join(katalogKrojow, plik), dane);
    skopiowane.push(plik);
  }
}

const skrot = createHash('sha256').update(tokeny).digest('hex').slice(0, 16);
const naglowek = `/* PLIK PODMIENIALNY — generuje scripts/sync-tokens.mjs, nie edytuj ręcznie.
   Źródło (${galaz ? `gałąź ${galaz}` : 'drzewo robocze'}): packages/typescript/design-tokens/dist/too.css; skrót ${skrot}.
   Kroje: ${skopiowane.length ? skopiowane.join(', ') : 'brak'}. Arkusz rozszerzenia czyta wyłącznie zmienne --too-*. */\n\n`;
const wynik = naglowek + [...kroje.keys()].join('\n') + '\n\n' + bezKrojow(tokeny).trim() + '\n';
writeFileSync(join(root, 'src/appearance/tokens.css'), wynik);

const nieuzywane = readdirSync(katalogKrojow).filter((p) => !skopiowane.includes(p));
console.log(`tokens.css: ${wynik.length} B, skrót ${skrot}; kroje: ${skopiowane.join(', ') || 'brak'}${nieuzywane.length ? `; nieużywane w fonts/: ${nieuzywane.join(', ')}` : ''}`);
