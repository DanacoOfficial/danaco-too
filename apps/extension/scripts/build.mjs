// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/scripts/build.mjs
// Responsibility:   Implements build.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Budowa rozszerzenia dla dwóch celów: esbuild (iife, bez eval) + manifest + statyczne zasoby + paczki ZIP.
//   node scripts/build.mjs                                   → dist/chromium, dist/firefox (rdzeń produkcyjny)
//   node scripts/build.mjs --pack                           → + out/danaco-too-{chromium,firefox}-<wersja>.zip
//   node scripts/build.mjs --e2e --core=http://127.0.0.1:N  → dist-e2e/{chromium,firefox} (atrapa rdzenia, tylko testy)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, PRODUCTION_CORE } from './manifest.mjs';
import { PACKAGE_LIMIT_B } from './config.mjs';
import { zipDirectory } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const e2e = flag('e2e');
const core = option('core', PRODUCTION_CORE).replace(/\/$/, '');
if (!e2e && core !== PRODUCTION_CORE) throw new Error('Inny adres rdzenia dozwolony wyłącznie w kompilacji --e2e.');
const base = join(root, e2e ? 'dist-e2e' : 'dist');

const icons = readFileSync(join(root, 'src/appearance/icons.svg'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace('<svg xmlns="http://www.w3.org/2000/svg">', '<svg xmlns="http://www.w3.org/2000/svg" class="icon-set" aria-hidden="true" focusable="false">')
  .trim();

rmSync(base, { recursive: true, force: true });
for (const target of ['chromium', 'firefox']) {
  const output = join(base, target);
  mkdirSync(output, { recursive: true });
  await build({
    entryPoints: { background: join(root, 'src/background.ts'), panel: join(root, 'src/panel.ts'), popup: join(root, 'src/popup.ts'), consent: join(root, 'src/consent.ts'), content: join(root, 'src/content.ts') },
    outdir: output,
    bundle: true,
    format: 'iife',
    target: target === 'firefox' ? 'firefox128' : 'chrome137',
    platform: 'browser',
    minify: !e2e,
    sourcemap: false,
    legalComments: 'none',
    tsconfig: join(root, 'tsconfig.json'),
    define: { __CORE__: JSON.stringify(core), __E2E__: String(e2e), __TARGET__: JSON.stringify(target) },
    logLevel: 'warning',
  });
  // zestaw ikon wstawiony do stron (bez zewnętrznego <use href>, który CSP mogłaby zablokować)
  for (const page of ['panel.html', 'popup.html', 'consent.html']) {
    const html = readFileSync(join(root, 'src', page), 'utf8').replace('<!--ICONS-->', icons);
    writeFileSync(join(output, page), html);
  }
  mkdirSync(join(output, 'appearance'), { recursive: true });
  for (const file of ['tokens.css', 'extension.css', 'symbol.svg']) cpSync(join(root, 'src/appearance', file), join(output, 'appearance', file));
  cpSync(join(root, 'src/appearance/fonts'), join(output, 'appearance/fonts'), { recursive: true });
  // Ikony manifestu pochodzą z zastosowanego znaku marki w design/brand/icons (too-icon-<rozmiar>.png).
  mkdirSync(join(output, 'icons'), { recursive: true });
  for (const size of [16, 32, 48, 128]) cpSync(join(root, '../../design/brand/icons', `too-icon-${size}.png`), join(output, 'icons', `icon-${size}.png`));
  writeFileSync(join(output, 'manifest.json'), JSON.stringify(buildManifest(target, { version: pkg.version, core, e2e }), null, 2) + '\n');

  if (flag('pack') && !e2e) {
    const packageDirectory = join(root, 'out');
    mkdirSync(packageDirectory, { recursive: true });
    const bundle = join(packageDirectory, `danaco-too-${target}-${pkg.version}.zip`);
    const size = zipDirectory(output, bundle);
    console.log(`paczka: ${bundle} (${(size / 1024).toFixed(1)} KB)`);
    if (size > PACKAGE_LIMIT_B) throw new Error(`Paczka ${target} przekracza 500 KB.`);
  }
  console.log(`zbudowano ${output}`);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
