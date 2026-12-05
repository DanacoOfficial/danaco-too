// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/scripts/sync-tokens.mjs
// Responsibility:   Implements sync-tokens.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Podmiana tokenów wyglądu rozszerzenia na aktualne: tokeny --too-* z wytworu generatora
// (packages/typescript/design-tokens/dist/too.css; gdy go nie ma w źródle — z apps/web/src/styles/too.css),
// i kroje z klienta webowego (apps/web).
// Wynik: jeden plik src/appearance/tokens.css (tokeny --too-* oraz deklaracje @font-face z arkusza klienta) i kroje z apps/web/public/fonts skopiowane do src/appearance/fonts.
// Arkusz rozszerzenia (extension.css) używa wyłącznie zmiennych --too-*, więc podmiana tego pliku zmienia cały wygląd.
//
//   node scripts/sync-tokens.mjs                          → z drzewa roboczego ../web
//   node scripts/sync-tokens.mjs --source=/ścieżka/apps/web
//   node scripts/sync-tokens.mjs --branch=origin/main   → z gałęzi gita (git show), bez przełączania drzewa
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const branch = option('branch');
const source = resolve(option('source') ?? join(root, '..', 'web'));
const repo = resolve(root, '..', '..');

/** Czyta plik klienta webowego (ścieżka względem apps/web) z drzewa albo z gałęzi; null, gdy go nie ma. */
function read(path, binary = false) {
  if (branch) {
    try {
      return execFileSync('git', ['-C', repo, 'show', `${branch}:apps/web/${path}`], { encoding: binary ? 'buffer' : 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 });
    } catch {
      return null;
    }
  }
  const full = join(source, path);
  return existsSync(full) ? readFileSync(full, binary ? undefined : 'utf8') : null;
}

/** Czyta wytwór generatora tokenów z drzewa albo z gałęzi; null, gdy go nie ma. */
function readDist() {
  const relative = 'packages/typescript/design-tokens/dist/too.css';
  if (branch) {
    try {
      return execFileSync('git', ['-C', repo, 'show', `${branch}:${relative}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 });
    } catch {
      return null;
    }
  }
  const full = join(source, '..', '..', relative);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
}

const tokens = readDist() ?? read('src/styles/too.css');
if (!tokens) throw new Error(`Brak tokenów (dist/too.css ani apps/web/src/styles/too.css) w źródle ${branch ?? source}.`);
const app = read('src/styles/application.css') ?? '';

// @font-face z arkuszy klienta; adresy /fonts/x.woff2 → fonts/x.woff2 (względem src/appearance/tokens.css)
const FONT_FACE = /@font-face\s*\{[^}]*\}/g;
const typefaces = new Map();
for (const declaration of app.match(FONT_FACE) ?? []) {
  const fresh = declaration.replace(/url\(\s*["']?\/fonts\/([^"')]+)["']?\s*\)/g, (_, file) => `url("fonts/${file}")`);
  typefaces.set(fresh, [...fresh.matchAll(/url\("fonts\/([^"]+)"\)/g)].map((m) => m[1]));
}
const withoutTypefaces = (css) => css.replace(FONT_FACE, '').replace(/\n{3,}/g, '\n\n');

const typefaceDirectory = join(root, 'src/appearance/fonts');
mkdirSync(typefaceDirectory, { recursive: true });
const copied = [];
for (const files of typefaces.values()) {
  for (const file of files) {
    const data = read(`public/fonts/${file}`, true);
    if (!data) throw new Error(`Arkusz odwołuje się do kroju, którego nie ma: public/fonts/${file}`);
    writeFileSync(join(typefaceDirectory, file), data);
    copied.push(file);
  }
}

const hash = createHash('sha256').update(tokens).digest('hex').slice(0, 16);
const header = `/* PLIK PODMIENIALNY — generuje scripts/sync-tokens.mjs, nie edytuj ręcznie.
   Źródło (${branch ? `gałąź ${branch}` : 'drzewo robocze'}): packages/typescript/design-tokens/dist/too.css; skrót ${hash}.
   Kroje: ${copied.length ? copied.join(', ') : 'brak'}. Arkusz rozszerzenia czyta wyłącznie zmienne --too-*. */\n\n`;
const result = header + [...typefaces.keys()].join('\n') + '\n\n' + withoutTypefaces(tokens).trim() + '\n';
writeFileSync(join(root, 'src/appearance/tokens.css'), result);

const unused = readdirSync(typefaceDirectory).filter((p) => !copied.includes(p));
console.log(`tokens.css: ${result.length} B, skrót ${hash}; kroje: ${copied.join(', ') || 'brak'}${unused.length ? `; nieużywane w fonts/: ${unused.join(', ')}` : ''}`);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
